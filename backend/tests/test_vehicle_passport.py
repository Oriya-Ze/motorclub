import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

import app.config as app_config
from app.database import get_engine, get_session_factory
from app.deps import get_user_model
from app.main import app
from app.models import Notification, ProfileSettings, User, Vehicle, VehicleReminder
from app.services import plate_lookup, recalls, vehicle_care
from app.services.vehicle_secrets import decrypt_plate, encrypt_plate, sign, verify
from tests.test_user_privacy import _person

PLATE = "73477002"


def _car(license_valid_until=date(2027, 3, 1), last_test_on=date(2026, 3, 2), make="קיה"):
    return plate_lookup.PlateVehicle(
        kind="car", make=make, model="SELTOS", year=2021, trim="EX", color="לבן", engine="2.0L", fuel="בנזין",
        license_valid_until=license_valid_until, last_test_on=last_test_on,
    )


RECALL = recalls.OpenRecall(
    recall_id=12120, recall_type="תקלה סידרתית בטיחותית", category="כריות אוויר",
    description="חשש הנוגע ליחידת הניפוח של כרית האוויר", opened_on=date(2017, 11, 27),
)


def _registry(monkeypatch, car=None, found=None):
    car = car if car is not None else _car()

    async def lookup(plate):
        return car

    async def dates(plate):
        return car.license_valid_until, car.last_test_on

    async def open_recalls(plate):
        return list(found or [])

    monkeypatch.setattr(plate_lookup, "lookup_plate", lookup)
    monkeypatch.setattr(plate_lookup, "registry_dates", dates)
    monkeypatch.setattr(recalls, "open_recalls", open_recalls)


async def _add(*people):
    async with get_session_factory()() as db:
        for person in people:
            db.add(person)
        await db.commit()


async def _remove(*people):
    async with get_session_factory()() as db:
        await db.execute(delete(User).where(User.id.in_([p.id for p in people])))
        await db.commit()
    await get_engine().dispose()
    get_engine.cache_clear()
    get_session_factory.cache_clear()


def _as(user):
    app.dependency_overrides[get_user_model] = lambda: user
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


def test_reminder_stages_and_order():
    assert [vehicle_care.stage_for(d) for d in (-1, 0, 1, 7, 8, 30, 31)] == [None, 0, 7, 7, 30, 30, None]
    today = date(2026, 12, 14)
    vehicle = Vehicle(
        make="קיה", model="SELTOS", license_valid_until=today + timedelta(days=40),
        insurance_mandatory_until=today - timedelta(days=1), insurance_comprehensive_until=today + timedelta(days=10),
    )
    items = vehicle_care.due_items(vehicle, 1, today)
    assert [(i.kind, i.state) for i in items] == [
        ("recall", "now"), ("insurance_mandatory", "now"), ("insurance_comprehensive", "soon"), ("test", "ok"),
    ]


def test_plate_encryption_and_signed_tokens():
    sealed = encrypt_plate(PLATE)
    assert PLATE not in sealed and sealed != encrypt_plate(PLATE)
    assert decrypt_plate(sealed) == PLATE
    assert decrypt_plate(sealed[:-4] + "AAAA") is None and decrypt_plate("garbage") is None
    token = sign("purpose-a", "value")
    assert verify("purpose-a", token) == "value"
    assert verify("purpose-b", token) is None
    assert verify("purpose-a", token.replace("value", "other")) is None
    assert verify("purpose-a", sign("purpose-a", "value", ttl_seconds=-5)) is None


@pytest.mark.asyncio
async def test_passport_is_the_owners_alone(monkeypatch):
    owner, stranger = _person("passport"), _person("stranger")
    await _add(owner, stranger)
    _registry(monkeypatch, found=[RECALL])
    try:
        async with _as(owner) as client:
            created = await client.post(
                "/api/v1/garage", json={"make": "x", "model": "y", "plate": PLATE, "save_plate": True}
            )
            assert created.status_code == 200, created.text
            vehicle_id = created.json()["id"]
            passport = (await client.get(f"/api/v1/garage/{vehicle_id}/passport")).json()
            assert passport["plate"] == PLATE and passport["license_source"] == "registry"
            assert passport["license_valid_until"] == "2027-03-01" and passport["last_test_on"] == "2026-03-02"
            assert [r["recall_id"] for r in passport["recalls"]] == [12120]
            assert passport["due"][0]["kind"] == "recall" and passport["reminder_emails"] is True

            locked = await client.patch(f"/api/v1/garage/{vehicle_id}/dates", json={"license_valid_until": "2027-01-01"})
            assert locked.json()["detail"] == "license_from_registry"
            dated = await client.patch(
                f"/api/v1/garage/{vehicle_id}/dates", json={"insurance_mandatory_until": "2027-05-01"}
            )
            assert dated.json()["insurance_mandatory_until"] == "2027-05-01"
            far = await client.patch(f"/api/v1/garage/{vehicle_id}/dates", json={"insurance_mandatory_until": "2040-01-01"})
            assert far.status_code == 422

            _registry(monkeypatch, car=_car(make="טויוטה"))
            other = await client.put(f"/api/v1/garage/{vehicle_id}/plate", json={"plate": "1234567", "consent": True})
            assert other.json()["detail"] == "plate_vehicle_mismatch"
            no_consent = await client.put(f"/api/v1/garage/{vehicle_id}/plate", json={"plate": PLATE, "consent": False})
            assert no_consent.json()["detail"] == "plate_consent_required"

        async with get_session_factory()() as db:
            stored = await db.get(Vehicle, uuid.UUID(vehicle_id))
            assert stored.plate_encrypted and PLATE not in stored.plate_encrypted

        async with _as(stranger) as client:
            for path in ("passport", "documents"):
                assert (await client.get(f"/api/v1/garage/{vehicle_id}/{path}")).status_code == 404
            assert (await client.patch(f"/api/v1/garage/{vehicle_id}/dates", json={})).status_code == 404
            public = (await client.get(f"/api/v1/garage/{vehicle_id}")).json()
            assert "plate" not in public and "license_valid_until" not in public

        async with _as(owner) as client:
            cleared = (await client.delete(f"/api/v1/garage/{vehicle_id}/plate")).json()
            assert cleared["has_plate"] is False and cleared["license_valid_until"] is None and cleared["recalls"] == []
            assert cleared["insurance_mandatory_until"] == "2027-05-01"
            manual = await client.patch(f"/api/v1/garage/{vehicle_id}/dates", json={"license_valid_until": "2027-01-01"})
            assert manual.json()["license_source"] == "owner"
    finally:
        app.dependency_overrides.clear()
        await _remove(owner, stranger)


@pytest.mark.asyncio
async def test_reminders_go_out_once_and_email_weekly(monkeypatch):
    owner = _person("remind")
    await _add(owner)
    sent_emails: list[tuple[str, str]] = []

    async def fake_send(to, subject, html, headers=None):
        sent_emails.append((to, html))

    import app.services.email as email_module

    monkeypatch.setattr(email_module, "send_email", fake_send)
    today = vehicle_care.today_in_israel()
    try:
        async with get_session_factory()() as db:
            vehicle = Vehicle(
                user_id=owner.id, make="קיה", model="SELTOS",
                insurance_mandatory_until=today + timedelta(days=5),
                license_valid_until=today + timedelta(days=60),
            )
            db.add(vehicle)
            await db.commit()
            async def mine() -> int:
                return len(
                    (await db.execute(select(VehicleReminder.id).where(VehicleReminder.vehicle_id == vehicle.id))).all()
                )

            await vehicle_care.send_due_reminders(db, today)
            await db.commit()
            assert await mine() == 1
            await vehicle_care.send_due_reminders(db, today)
            await db.commit()
            assert await mine() == 1
            # Five days later it is due today: the last stage goes out.
            await vehicle_care.send_due_reminders(db, today + timedelta(days=5))
            await db.commit()
            assert await mine() == 2
            stages = (
                await db.execute(select(VehicleReminder.stage).where(VehicleReminder.vehicle_id == vehicle.id))
            ).scalars().all()
            assert sorted(stages) == [0, 7]
            notes = (await db.execute(select(Notification).where(Notification.user_id == owner.id))).scalars().all()
            assert len(notes) == 2 and all(n.type == "vehicle_reminder" for n in notes)
            assert notes[0].link.startswith(f"/vehicles/{vehicle.id}?reminder=insurance_mandatory&due=")

            now = datetime.now(UTC)
            import time

            def to_owner() -> list[str]:
                return [body for to, body in sent_emails if to == owner.email]

            await vehicle_care.send_reminder_emails(db, now, time.monotonic() + 10)
            assert len(to_owner()) == 1
            assert "ביטוח החובה" in to_owner()[0] and "unsubscribe/vehicle-reminders?token=" in to_owner()[0]
            # A new reminder within the week waits for the next email.
            vehicle.insurance_comprehensive_until = today + timedelta(days=20)
            await db.commit()
            await vehicle_care.send_due_reminders(db, today)
            await db.commit()
            assert await mine() == 3
            await vehicle_care.send_reminder_emails(db, now, time.monotonic() + 10)
            assert len(to_owner()) == 1
            await vehicle_care.send_reminder_emails(db, now + timedelta(days=7, minutes=1), time.monotonic() + 10)
            assert len(to_owner()) == 2

        token = vehicle_care.unsubscribe_url(owner.id).split("token=")[1]
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            forged = await client.post("/api/v1/reminders/unsubscribe", json={"token": token[:-3] + "abc"})
            assert forged.status_code == 400
            assert (await client.post("/api/v1/reminders/unsubscribe", json={"token": token})).json() == {"unsubscribed": True}
        async with get_session_factory()() as db:
            prefs = await db.scalar(select(ProfileSettings).where(ProfileSettings.user_id == owner.id))
            assert prefs.vehicle_reminder_emails is False
    finally:
        await _remove(owner)


@pytest.mark.asyncio
async def test_open_recall_reminds_monthly_and_fixed_recall_resolves(monkeypatch):
    owner = _person("recall")
    await _add(owner)
    _registry(monkeypatch, found=[RECALL])
    today = vehicle_care.today_in_israel()
    try:
        async with get_session_factory()() as db:
            vehicle = Vehicle(user_id=owner.id, make="קיה", model="SELTOS", plate_encrypted=encrypt_plate(PLATE))
            db.add(vehicle)
            await db.commit()
            assert await vehicle_care.refresh_vehicle(db, vehicle) is True
            await db.commit()
            for _ in range(2):
                await vehicle_care.send_due_reminders(db, today)
                await db.commit()
            kinds = (
                await db.execute(select(VehicleReminder.kind).where(VehicleReminder.vehicle_id == vehicle.id))
            ).scalars().all()
            assert kinds == ["recall"]
            _registry(monkeypatch, found=[])
            await vehicle_care.refresh_vehicle(db, vehicle)
            await db.commit()
            assert (await vehicle_care.open_recall_counts(db, [vehicle.id])) == {}
            shown = await vehicle_care.recalls_to_show(db, vehicle.id, datetime.now(UTC))
            assert len(shown) == 1 and shown[0].resolved_at is not None
    finally:
        await _remove(owner)


@pytest.mark.asyncio
async def test_documents_stay_private(monkeypatch, tmp_path):
    monkeypatch.setattr(app_config.settings, "private_upload_dir", str(tmp_path))
    owner, stranger = _person("docs"), _person("docstranger")
    await _add(owner, stranger)
    try:
        async with get_session_factory()() as db:
            vehicle = Vehicle(user_id=owner.id, make="קיה", model="SELTOS")
            db.add(vehicle)
            await db.commit()
            vehicle_id = vehicle.id
        async with _as(owner) as client:
            bad = await client.post(
                f"/api/v1/garage/{vehicle_id}/documents",
                json={"kind": "license", "content_type": "text/html", "size_bytes": 10},
            )
            assert bad.json()["detail"] == "document_type_unsupported"
            made = (
                await client.post(
                    f"/api/v1/garage/{vehicle_id}/documents",
                    json={"kind": "insurance", "title": "פוליסה", "content_type": "application/pdf", "size_bytes": 8},
                )
            ).json()
            doc_id = made["document"]["id"]
            assert f"users/{owner.id}/private/vehicle-docs/" not in made["upload_url"]
            assert (await client.post(f"/api/v1/garage/{vehicle_id}/documents/{doc_id}/complete")).json()["detail"] == "document_not_uploaded"
            assert (await client.put(made["upload_url"].replace("token=", "token=x"), content=b"%PDF-1.4")).status_code == 403
            assert (await client.put(made["upload_url"], content=b"%PDF-1.4")).status_code == 200
            done = (await client.post(f"/api/v1/garage/{vehicle_id}/documents/{doc_id}/complete")).json()
            assert done["size_bytes"] == 8
            listed = (await client.get(f"/api/v1/garage/{vehicle_id}/documents")).json()
            assert [d["id"] for d in listed] == [doc_id]
            url = (await client.get(f"/api/v1/garage/{vehicle_id}/documents/{doc_id}/url")).json()["url"]
            opened = await client.get(url)
            assert opened.status_code == 200 and opened.content == b"%PDF-1.4"
            assert opened.headers["content-type"] == "application/pdf"
        async with _as(stranger) as client:
            assert (await client.get(f"/api/v1/garage/{vehicle_id}/documents/{doc_id}/url")).status_code == 404
            assert (await client.delete(f"/api/v1/garage/{vehicle_id}/documents/{doc_id}")).status_code == 404
        async with _as(owner) as client:
            async with get_session_factory()() as db:
                await vehicle_care._remind(db, await db.get(Vehicle, vehicle_id), "recall", date.today().replace(day=1), 0)
                await db.commit()
            assert (await client.delete(f"/api/v1/garage/{vehicle_id}")).status_code == 200
        assert not list(tmp_path.rglob("*.pdf"))
        async with get_session_factory()() as db:
            left = await db.scalar(select(Notification.id).where(Notification.user_id == owner.id))
            assert left is None
    finally:
        app.dependency_overrides.clear()
        await _remove(owner, stranger)


@pytest.mark.asyncio
async def test_hourly_job_answers_only_the_schedule():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.post("/api/v1/internal/vehicles/hourly")).status_code == 404
