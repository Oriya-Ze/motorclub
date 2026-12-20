from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import get_user_model, is_staff
from app.media.factory import get_media_storage
from app.media.keys import is_private_storage_key, is_video_storage_key, parse_storage_key
from app.media.validation import validate_purpose
from app.media.video_assets import ensure_uploaded_video_asset, video_media_response
from app.models import MediaAsset, MediaScan, User
from app.schemas_media import MediaUploadRequestCreate, MediaUploadRequestResponse, VideoMediaResponse
from app.services.image_moderation import content_hash, scan_bytes
from app.services.media_gate import presigned_get_url, promote_private_image, read_media_bytes
from app.services.unused_uploads import clean_unused_uploads, keep_for_draft

VIDEO_REVIEW_POLICY = "video-manual"

router = APIRouter(prefix="/media", tags=["media"])
internal_router = APIRouter(prefix="/internal", include_in_schema=False)
INTERNAL_TASK = "unused_uploads"


@router.post("/upload-requests", response_model=MediaUploadRequestResponse)
async def create_upload_request(
    body: MediaUploadRequestCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    purpose = validate_purpose(body.purpose)
    from app import config as app_config

    if body.content_type.split(";", 1)[0].strip().lower().startswith("video/") and not app_config.settings.video_uploads_enabled:
        raise HTTPException(status_code=400, detail="video_uploads_disabled")
    storage = get_media_storage()
    request = await storage.create_upload_request(
        user_id=user.id,
        purpose=purpose,
        content_type=body.content_type,
        size_bytes=body.size_bytes,
        original_filename=body.filename,
    )
    if request.media_type in {"video", "image"} and request.storage_key:
        parsed = parse_storage_key(request.storage_key)
        await ensure_uploaded_video_asset(
            db,
            user_id=user.id,
            storage_key=request.storage_key,
            purpose_segment=parsed.purpose_segment,
        )
        if request.media_type == "video":
            # Video is published right away and reviewed by a person afterwards.
            db.add(
                MediaScan(
                    storage_key=request.storage_key,
                    content_hash="",
                    decision="needs_review",
                    labels=[],
                    model_version="manual",
                    policy_version=VIDEO_REVIEW_POLICY,
                )
            )
        await db.commit()
    return MediaUploadRequestResponse(
        storage_key=request.storage_key,
        media_type=request.media_type,
        purpose=request.purpose,
        upload_method=request.upload_method,
        upload_url=request.upload_url,
        upload_path=request.upload_path,
        required_headers=request.required_headers,
        expires_in=request.expires_in,
    )


class ScanRequest(BaseModel):
    storage_key: str


def _can_read_private(user: User, storage_key: str) -> None:
    if not is_private_storage_key(storage_key):
        raise HTTPException(status_code=400, detail="Not a private media key")
    parsed = parse_storage_key(storage_key)
    if parsed.user_id != user.id and not is_staff(user):
        raise HTTPException(status_code=403, detail="Not allowed")


@router.post("/scans")
async def scan_uploaded_image(
    body: ScanRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    _can_read_private(user, body.storage_key)
    data = read_media_bytes(body.storage_key)
    decision = scan_bytes(data)
    db.add(
        MediaScan(
            storage_key=body.storage_key,
            content_hash=content_hash(data),
            decision=decision.decision,
            labels=decision.labels,
            model_version=decision.model_version,
            aws_request_id=decision.aws_request_id,
            policy_version=decision.policy_version,
            error_message=decision.error_message,
        )
    )
    from app.services.post_moderation import purpose_of

    public_key = None
    if decision.decision == "approved" and purpose_of(body.storage_key) != "posts":
        public_key = promote_private_image(body.storage_key)
    await db.commit()
    return {
        "decision": decision.decision,
        "storage_key": body.storage_key,
        "public_key": public_key,
        "error_message": decision.error_message,
        "aws_request_id": decision.aws_request_id,
        "model_version": decision.model_version,
        "reason_code": decision.reason_code if decision.decision == "rejected" else None,
    }


@router.get("/video", response_model=VideoMediaResponse)
async def video_state(key: str = Query(min_length=8, max_length=500), db: AsyncSession = Depends(get_db)):
    """Whether a video is processed, and its copies once it is. Asked by whoever is looking at it, guests included:
    the key has an unguessable id and comes only with content the viewer may see."""
    asset = await db.get(MediaAsset, parse_storage_key(key).media_id)
    if asset is None or not is_video_storage_key(key):
        raise HTTPException(status_code=404, detail="video_not_found")
    return video_media_response(key, asset)


class DraftUploads(BaseModel):
    keys: list[str] = Field(max_length=60)


@router.put("/drafts")
async def keep_draft_uploads(
    body: DraftUploads,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    """The uploads that drafts on this device hold. `missing` lists those no longer stored, to be chosen again."""
    missing = await keep_for_draft(db, user.id, body.keys)
    await db.commit()
    return {"missing": missing}


@internal_router.post("/media/unused")
async def unused(request: Request, dry_run: bool = False, db: AsyncSession = Depends(get_db)):
    """Only the scheduled Lambda invocation reaches this (see app/handler.py and routers/bots.py)."""
    event = request.scope.get("aws.event") or {}
    if not isinstance(event, dict) or event.get("motorclub_internal") != INTERNAL_TASK:
        raise HTTPException(status_code=404, detail="Not Found")
    return await clean_unused_uploads(db, dry_run=dry_run)


@router.get("/access-url")
async def access_url(
    key: str = Query(min_length=8),
    user: User = Depends(get_user_model),
):
    _can_read_private(user, key)
    return {"url": presigned_get_url(key)}


@router.get("/private-file")
async def private_file(
    key: str = Query(min_length=8),
    user: User = Depends(get_user_model),
):
    _can_read_private(user, key)
    data = read_media_bytes(key)
    media_type = "image/png" if key.lower().endswith(".png") else "image/webp" if key.lower().endswith(".webp") else "image/jpeg"
    return Response(content=data, media_type=media_type)
