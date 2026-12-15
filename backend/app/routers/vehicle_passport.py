"""Vehicle passport, phase 1 (app/services/vehicle_care.py): the owner's stored plate, test and insurance dates,
open recalls, private documents, and the reminder email opt-out. Everything here is the owner's alone: anyone
else gets 404, as if the vehicle had no passport."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import get_user_model
from app.logging_config import get_logger
from app.models import ProfileSettings, User, Vehicle, VehicleDocument, VehicleRecall
from app.services import plate_lookup, recalls, vehicle_care
from app.services import vehicle_documents as docs
from app.services.vehicle_brands import canonical_make
from app.services.vehicle_secrets import VehicleKeyUnavailable, decrypt_plate, encrypt_plate, verify

logger = get_logger(__name__)

router = APIRouter(prefix="/garage", tags=["vehicle-passport"])
reminders_router = APIRouter(prefix="/reminders", tags=["vehicle-passport"])
internal_router = APIRouter(prefix="/internal", include_in_schema=False)

INTERNAL_TASK = "vehicle_hourly"


class RecallOut(BaseModel):
    recall_id: int
    recall_type: str | None
    category: str | None
    description: str | None
    opened_on: date | None
    resolved_at: datetime | None


class DueOut(BaseModel):
    kind: str
    state: str
    due_on: date | None
    days_left: int | None


class PassportResponse(BaseModel):
    has_plate: bool
    plate: str | None
    registry_checked_at: datetime | None
    license_valid_until: date | None
    license_source: str | None
    last_test_on: date | None
    insurance_mandatory_until: date | None
    insurance_comprehensive_until: date | None
    recalls: list[RecallOut]
    due: list[DueOut]
    reminder_emails: bool


class PlateBody(BaseModel):
    plate: str = Field(min_length=5, max_length=20)
    consent: bool


class DatesBody(BaseModel):
    license_valid_until: date | None = None
    insurance_mandatory_until: date | None = None
    insurance_comprehensive_until: date | None = None


class DocumentOut(BaseModel):
    id: uuid.UUID
    kind: str
    title: str | None
    content_type: str
    size_bytes: int
    created_at: datetime


class DocumentCreate(BaseModel):
    kind: str
    title: str | None = Field(default=None, max_length=120)
    content_type: str
    size_bytes: int
    filename: str | None = Field(default=None, max_length=200)


class DocumentUpload(BaseModel):
    document: DocumentOut
    upload_url: str
    headers: dict[str, str]


class UnsubscribeBody(BaseModel):
    token: str = Field(max_length=300)


async def _own_vehicle(db: AsyncSession, vehicle_id: uuid.UUID, user: User) -> Vehicle:
    vehicle = await db.get(Vehicle, vehicle_id)
    if not vehicle or vehicle.user_id != user.id:
        raise HTTPException(status_code=404, detail="Vehicle not found")
    return vehicle


async def _reminder_emails(db: AsyncSession, user_id: uuid.UUID) -> bool:
    prefs = await db.scalar(select(ProfileSettings).where(ProfileSettings.user_id == user_id))
    return True if prefs is None else bool(prefs.vehicle_reminder_emails)


async def _passport(db: AsyncSession, vehicle: Vehicle) -> PassportResponse:
    now = datetime.now(UTC)
    shown = await vehicle_care.recalls_to_show(db, vehicle.id, now)
    open_count = sum(1 for recall in shown if recall.resolved_at is None)
    try:
        plate = decrypt_plate(vehicle.plate_encrypted)
    except VehicleKeyUnavailable:
        plate = None
    due = vehicle_care.due_items(vehicle, open_count, vehicle_care.today_in_israel(now))
    return PassportResponse(
        has_plate=vehicle.plate_encrypted is not None,
        plate=plate,
        registry_checked_at=vehicle.registry_checked_at,
        license_valid_until=vehicle.license_valid_until,
        license_source=vehicle.license_source,
        last_test_on=vehicle.last_test_on,
        insurance_mandatory_until=vehicle.insurance_mandatory_until,
        insurance_comprehensive_until=vehicle.insurance_comprehensive_until,
        recalls=[RecallOut.model_validate(recall, from_attributes=True) for recall in shown],
        due=[DueOut(**item.__dict__) for item in due],
        reminder_emails=await _reminder_emails(db, vehicle.user_id),
    )


async def store_plate(db: AsyncSession, vehicle: Vehicle, plate: str, found: plate_lookup.PlateVehicle) -> None:
    """Keep the plate (encrypted) and fill in what the registry knows. Recalls are best effort: if that list does
    not answer now, the hourly job checks it, since registry_checked_at stays empty."""
    vehicle.plate_encrypted = encrypt_plate(plate)
    vehicle_care.apply_registry_dates(vehicle, found.license_valid_until, found.last_test_on)
    try:
        open_now = await recalls.open_recalls(plate)
    except recalls.RecallLookupUnavailable:
        vehicle.registry_checked_at = None
        return
    await vehicle_care.apply_recalls(db, vehicle, open_now, datetime.now(UTC))
    vehicle.registry_checked_at = datetime.now(UTC)


@router.get("/{vehicle_id}/passport", response_model=PassportResponse)
async def get_passport(vehicle_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    return await _passport(db, await _own_vehicle(db, vehicle_id, user))


@router.put("/{vehicle_id}/plate", response_model=PassportResponse)
async def set_plate(
    vehicle_id: uuid.UUID,
    body: PlateBody,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    from app.rate_limit import enforce_rate_limit

    vehicle = await _own_vehicle(db, vehicle_id, user)
    if not body.consent:
        raise HTTPException(status_code=400, detail="plate_consent_required")
    number = plate_lookup.normalize_plate(body.plate)
    if not number:
        raise HTTPException(status_code=400, detail="plate_invalid")
    await enforce_rate_limit(request, "vehicle:plate", identifier=str(user.id), limit=30, window_seconds=3600)
    try:
        found = await plate_lookup.lookup_plate(number)
    except plate_lookup.PlateLookupUnavailable as exc:
        raise HTTPException(status_code=503, detail="plate_lookup_unavailable") from exc
    if not found or not found.make:
        raise HTTPException(status_code=404, detail="plate_not_found")
    # The plate must belong to this kind of vehicle, so a passport never shows another car's test or recalls.
    if (canonical_make(found.make) or found.make).lower() != (canonical_make(vehicle.make) or vehicle.make).lower():
        raise HTTPException(status_code=400, detail="plate_vehicle_mismatch")
    try:
        await store_plate(db, vehicle, number, found)
    except VehicleKeyUnavailable as exc:
        raise HTTPException(status_code=503, detail="plate_storage_unavailable") from exc
    await db.commit()
    await db.refresh(vehicle)
    return await _passport(db, vehicle)


@router.delete("/{vehicle_id}/plate", response_model=PassportResponse)
async def remove_plate(vehicle_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    vehicle = await _own_vehicle(db, vehicle_id, user)
    vehicle.plate_encrypted = None
    vehicle.registry_checked_at = None
    if vehicle.license_source == "registry":
        vehicle.license_valid_until = None
        vehicle.license_source = None
    vehicle.last_test_on = None
    for recall in (await db.execute(select(VehicleRecall).where(VehicleRecall.vehicle_id == vehicle.id))).scalars():
        await db.delete(recall)
    await db.commit()
    await db.refresh(vehicle)
    return await _passport(db, vehicle)


def _sane(value: date | None) -> date | None:
    today = vehicle_care.today_in_israel()
    if value is not None and not (today - timedelta(days=5 * 366) <= value <= today + timedelta(days=5 * 366)):
        raise HTTPException(status_code=422, detail="date_out_of_range")
    return value


@router.patch("/{vehicle_id}/dates", response_model=PassportResponse)
async def update_dates(
    vehicle_id: uuid.UUID, body: DatesBody, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)
):
    vehicle = await _own_vehicle(db, vehicle_id, user)
    fields = body.model_fields_set
    if "license_valid_until" in fields:
        if vehicle.license_source == "registry":
            raise HTTPException(status_code=400, detail="license_from_registry")
        vehicle.license_valid_until = _sane(body.license_valid_until)
        vehicle.license_source = "owner" if body.license_valid_until else None
    if "insurance_mandatory_until" in fields:
        vehicle.insurance_mandatory_until = _sane(body.insurance_mandatory_until)
    if "insurance_comprehensive_until" in fields:
        vehicle.insurance_comprehensive_until = _sane(body.insurance_comprehensive_until)
    await db.commit()
    await db.refresh(vehicle)
    return await _passport(db, vehicle)


# --- Documents ------------------------------------------------------------------------------------------------


def _document_out(document: VehicleDocument) -> DocumentOut:
    return DocumentOut.model_validate(document, from_attributes=True)


async def _own_document(db: AsyncSession, vehicle: Vehicle, document_id: uuid.UUID) -> VehicleDocument:
    document = await db.get(VehicleDocument, document_id)
    if not document or document.vehicle_id != vehicle.id:
        raise HTTPException(status_code=404, detail="document_not_found")
    return document


@router.get("/{vehicle_id}/documents", response_model=list[DocumentOut])
async def list_documents(vehicle_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    vehicle = await _own_vehicle(db, vehicle_id, user)
    rows = await db.execute(
        select(VehicleDocument)
        .where(VehicleDocument.vehicle_id == vehicle.id, VehicleDocument.uploaded == True)
        .order_by(VehicleDocument.created_at.desc())
    )
    return [_document_out(row) for row in rows.scalars().all()]


@router.post("/{vehicle_id}/documents", response_model=DocumentUpload)
async def create_document(
    vehicle_id: uuid.UUID, body: DocumentCreate, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)
):
    vehicle = await _own_vehicle(db, vehicle_id, user)
    content_type = body.content_type.split(";", 1)[0].strip().lower()
    if body.kind not in docs.DOCUMENT_KINDS:
        raise HTTPException(status_code=400, detail="document_kind_invalid")
    if content_type not in docs.DOCUMENT_TYPES:
        raise HTTPException(status_code=400, detail="document_type_unsupported")
    if not 0 < body.size_bytes <= docs.MAX_DOCUMENT_BYTES:
        raise HTTPException(status_code=400, detail="document_too_large")
    count = await db.scalar(
        select(func.count()).select_from(VehicleDocument).where(VehicleDocument.vehicle_id == vehicle.id)
    )
    if (count or 0) >= docs.MAX_DOCUMENTS_PER_VEHICLE:
        raise HTTPException(status_code=400, detail="document_limit_reached")
    document_id = uuid.uuid4()
    title = (body.title or "").strip() or None
    document = VehicleDocument(
        id=document_id,
        vehicle_id=vehicle.id,
        user_id=user.id,
        kind=body.kind,
        title=title,
        storage_key=docs.document_key(user.id, document_id, content_type),
        content_type=content_type,
        size_bytes=body.size_bytes,
        created_at=datetime.now(UTC),
    )
    db.add(document)
    await db.commit()
    target = docs.upload_target(document_id, document.storage_key, content_type)
    return DocumentUpload(document=_document_out(document), **target)


@router.post("/{vehicle_id}/documents/{document_id}/complete", response_model=DocumentOut)
async def complete_document(
    vehicle_id: uuid.UUID, document_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)
):
    vehicle = await _own_vehicle(db, vehicle_id, user)
    document = await _own_document(db, vehicle, document_id)
    size = docs.stored_size(document.storage_key)
    if size is None:
        raise HTTPException(status_code=400, detail="document_not_uploaded")
    if size > docs.MAX_DOCUMENT_BYTES:
        docs.delete_document_objects([document.storage_key])
        await db.delete(document)
        await db.commit()
        raise HTTPException(status_code=400, detail="document_too_large")
    document.size_bytes = size
    document.uploaded = True
    await db.commit()
    return _document_out(document)


def _filename(document: VehicleDocument) -> str:
    extension = docs.DOCUMENT_TYPES.get(document.content_type, "")
    return f"{document.title or document.kind}{extension}"


@router.get("/{vehicle_id}/documents/{document_id}/url")
async def document_url(
    vehicle_id: uuid.UUID, document_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)
):
    vehicle = await _own_vehicle(db, vehicle_id, user)
    document = await _own_document(db, vehicle, document_id)
    if not document.uploaded:
        raise HTTPException(status_code=404, detail="document_not_found")
    return {"url": docs.read_url(document.id, document.storage_key, _filename(document), document.content_type)}


@router.delete("/{vehicle_id}/documents/{document_id}")
async def delete_document(
    vehicle_id: uuid.UUID, document_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)
):
    vehicle = await _own_vehicle(db, vehicle_id, user)
    document = await _own_document(db, vehicle, document_id)
    key = document.storage_key
    await db.delete(document)
    await db.commit()
    docs.delete_document_objects([key])
    return {"deleted": True}


def _local_document_only() -> None:
    from app.config import settings

    if docs._uses_s3():
        raise HTTPException(status_code=404, detail="Not Found")
    if not settings.is_local:
        raise HTTPException(status_code=404, detail="Not Found")


@router.put("/documents/{document_id}/local-file")
async def local_upload(
    document_id: uuid.UUID, request: Request, token: str = Query(max_length=300), db: AsyncSession = Depends(get_db)
):
    """Local development only: stands in for the presigned S3 PUT, so the browser flow is the same."""
    _local_document_only()
    if verify(docs.LOCAL_UPLOAD_PURPOSE, token) != str(document_id):
        raise HTTPException(status_code=403, detail="Not allowed")
    document = await db.get(VehicleDocument, document_id)
    if not document:
        raise HTTPException(status_code=404, detail="document_not_found")
    data = await request.body()
    if len(data) > docs.MAX_DOCUMENT_BYTES:
        raise HTTPException(status_code=400, detail="document_too_large")
    docs.write_local(document.storage_key, data)
    return {"ok": True}


@router.get("/documents/{document_id}/local-file")
async def local_read(document_id: uuid.UUID, token: str = Query(max_length=300), db: AsyncSession = Depends(get_db)):
    _local_document_only()
    if verify(docs.LOCAL_READ_PURPOSE, token) != str(document_id):
        raise HTTPException(status_code=403, detail="Not allowed")
    document = await db.get(VehicleDocument, document_id)
    if not document:
        raise HTTPException(status_code=404, detail="document_not_found")
    return Response(docs.read_local(document.storage_key), media_type=document.content_type)


# --- Reminder emails ------------------------------------------------------------------------------------------


@reminders_router.post("/unsubscribe")
async def unsubscribe(body: UnsubscribeBody, db: AsyncSession = Depends(get_db)):
    """The link in the reminder email: turns vehicle reminder emails off without signing in."""
    value = verify(vehicle_care.UNSUBSCRIBE_PURPOSE, body.token)
    try:
        user_id = uuid.UUID(value or "")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="unsubscribe_link_invalid") from exc
    if not await db.get(User, user_id):
        raise HTTPException(status_code=400, detail="unsubscribe_link_invalid")
    prefs = await db.scalar(select(ProfileSettings).where(ProfileSettings.user_id == user_id))
    if prefs is None:
        prefs = ProfileSettings(user_id=user_id)
        db.add(prefs)
    prefs.vehicle_reminder_emails = False
    await db.commit()
    return {"unsubscribed": True}


@internal_router.post("/vehicles/hourly")
async def hourly(request: Request, db: AsyncSession = Depends(get_db)):
    """Only the scheduled Lambda invocation reaches this (see app/handler.py and routers/bots.py)."""
    event = request.scope.get("aws.event") or {}
    if not isinstance(event, dict) or event.get("motorclub_internal") != INTERNAL_TASK:
        raise HTTPException(status_code=404, detail="Not Found")
    return await vehicle_care.run_hourly(db)
