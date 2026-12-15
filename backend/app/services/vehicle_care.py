"""Vehicle passport, phase 1: the licence (annual test) date and open recalls from the Ministry of Transport,
insurance dates the owner enters, "what's next", and reminders (in-app and a weekly email).

The hourly job (EventBridge → app/handler.py → /internal/vehicles/hourly) refreshes stored plates once a month,
sends the reminders that are due, and sends the weekly emails. Every step is idempotent: a reminder is recorded in
vehicle_reminders before its notification goes out, so a rerun never repeats it.
"""

from __future__ import annotations

import html
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.logging_config import get_logger
from app.models import ProfileSettings, User, Vehicle, VehicleDocument, VehicleRecall, VehicleReminder
from app.services import plate_lookup, recalls
from app.services.vehicle_secrets import decrypt_plate, sign

logger = get_logger(__name__)

ISRAEL = ZoneInfo("Asia/Jerusalem")
# Days before a due date at which a reminder goes out, most urgent first.
STAGES = (0, 7, 30)
DATE_KINDS = ("test", "insurance_mandatory", "insurance_comprehensive")
REFRESH_EVERY = timedelta(days=30)
EMAIL_EVERY = timedelta(days=7)
# Reminders older than this are not put into an email any more (for example, email was off when they went out).
EMAIL_LOOKBACK = timedelta(days=8)
RESOLVED_SHOWN_FOR = timedelta(days=90)
# The job runs inside the Lambda's 30-second limit and returns before it; what is left waits for the next hour.
JOB_BUDGET_SECONDS = 20.0
ACTIVE_HOURS = range(9, 21)
UNSUBSCRIBE_PURPOSE = "vehicle-reminders-off"
DOCUMENT_UPLOAD_GRACE = timedelta(days=1)


def today_in_israel(now: datetime | None = None) -> date:
    return (now or datetime.now(UTC)).astimezone(ISRAEL).date()


def vehicle_label(vehicle: Vehicle) -> str:
    return vehicle.nickname or f"{vehicle.make} {vehicle.model}".strip()


def _date_of(vehicle: Vehicle, kind: str) -> date | None:
    return {
        "test": vehicle.license_valid_until,
        "insurance_mandatory": vehicle.insurance_mandatory_until,
        "insurance_comprehensive": vehicle.insurance_comprehensive_until,
    }[kind]


def stage_for(days_left: int) -> int | None:
    """The reminder stage a due date has reached: 0 on the day, 7 within a week, 30 within a month."""
    if days_left < 0:
        return None
    for stage in STAGES:
        if days_left <= stage:
            return stage
    return None


@dataclass
class DueItem:
    kind: str  # recall, test, insurance_mandatory, insurance_comprehensive
    state: str  # now (open recall or expired), soon (within 30 days), ok
    due_on: date | None
    days_left: int | None


def due_items(vehicle: Vehicle, open_recall_count: int, today: date) -> list[DueItem]:
    """"What's next", most urgent first. Kinds without a date are left out."""
    items: list[DueItem] = []
    if open_recall_count:
        items.append(DueItem("recall", "now", None, None))
    for kind in DATE_KINDS:
        due_on = _date_of(vehicle, kind)
        if not due_on:
            continue
        days = (due_on - today).days
        state = "now" if days < 0 else "soon" if days <= 30 else "ok"
        items.append(DueItem(kind, state, due_on, days))
    order = {"now": 0, "soon": 1, "ok": 2}
    items.sort(key=lambda item: (order[item.state], item.kind != "recall", item.days_left or 0))
    return items


# --- Registry and recalls -------------------------------------------------------------------------------------


async def apply_recalls(db: AsyncSession, vehicle: Vehicle, found: list[recalls.OpenRecall], now: datetime) -> None:
    rows = (await db.execute(select(VehicleRecall).where(VehicleRecall.vehicle_id == vehicle.id))).scalars().all()
    by_id = {row.recall_id: row for row in rows}
    open_ids = {recall.recall_id for recall in found}
    for recall in found:
        row = by_id.get(recall.recall_id)
        if row is None:
            db.add(
                VehicleRecall(
                    vehicle_id=vehicle.id,
                    recall_id=recall.recall_id,
                    recall_type=recall.recall_type,
                    category=recall.category,
                    description=recall.description,
                    opened_on=recall.opened_on,
                )
            )
        else:
            row.resolved_at = None
            row.description = recall.description or row.description
    for row in rows:
        if row.recall_id not in open_ids and row.resolved_at is None:
            row.resolved_at = now


def apply_registry_dates(vehicle: Vehicle, license_valid_until: date | None, last_test_on: date | None) -> None:
    if license_valid_until:
        vehicle.license_valid_until = license_valid_until
        vehicle.license_source = "registry"
    elif vehicle.license_source == "registry":
        # The registry no longer has a date (for example, the vehicle came off the road): do not keep a stale one.
        vehicle.license_valid_until = None
        vehicle.license_source = None
    vehicle.last_test_on = last_test_on or vehicle.last_test_on


async def refresh_vehicle(db: AsyncSession, vehicle: Vehicle, plate: str | None = None) -> bool:
    """Read the test date and open recalls for a stored plate. False when there is no readable plate or the
    registry did not answer; the vehicle keeps what it had and is tried again later."""
    plate = plate or decrypt_plate(vehicle.plate_encrypted)
    if not plate:
        return False
    now = datetime.now(UTC)
    try:
        license_valid_until, last_test_on = await plate_lookup.registry_dates(plate)
        found = await recalls.open_recalls(plate)
    except (plate_lookup.PlateLookupUnavailable, recalls.RecallLookupUnavailable):
        logger.warning("Registry unavailable while refreshing vehicle %s", vehicle.id)
        return False
    apply_registry_dates(vehicle, license_valid_until, last_test_on)
    await apply_recalls(db, vehicle, found, now)
    vehicle.registry_checked_at = now
    return True


async def open_recall_counts(db: AsyncSession, vehicle_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
    if not vehicle_ids:
        return {}
    rows = await db.execute(
        select(VehicleRecall.vehicle_id, func.count())
        .where(VehicleRecall.vehicle_id.in_(vehicle_ids), VehicleRecall.resolved_at.is_(None))
        .group_by(VehicleRecall.vehicle_id)
    )
    return {vehicle_id: int(count) for vehicle_id, count in rows.all()}


async def recalls_to_show(db: AsyncSession, vehicle_id: uuid.UUID, now: datetime) -> list[VehicleRecall]:
    """Open recalls, and ones fixed in the last three months (shown as "fixed")."""
    rows = await db.execute(
        select(VehicleRecall)
        .where(
            VehicleRecall.vehicle_id == vehicle_id,
            or_(VehicleRecall.resolved_at.is_(None), VehicleRecall.resolved_at > now - RESOLVED_SHOWN_FOR),
        )
        .order_by(VehicleRecall.resolved_at.is_not(None), VehicleRecall.opened_on.desc().nulls_last())
    )
    return list(rows.scalars().all())


# --- Reminders ------------------------------------------------------------------------------------------------


def reminder_link(vehicle_id: uuid.UUID, kind: str, due_on: date | None) -> str:
    link = f"/vehicles/{vehicle_id}?reminder={kind}"
    return f"{link}&due={due_on.isoformat()}" if due_on and kind != "recall" else link


_TITLES = {
    "test": "The annual test for {label} is due by {date}",
    "insurance_mandatory": "Compulsory insurance for {label} renews on {date}",
    "insurance_comprehensive": "Insurance for {label} renews on {date}",
    "recall": "{label} has an open recall",
}


async def _remind(db: AsyncSession, vehicle: Vehicle, kind: str, due_on: date, stage: int) -> bool:
    """Record the reminder and notify the owner, unless this stage (or a more urgent one) already went out."""
    from app.routers.social import create_notification

    already = await db.scalar(
        select(VehicleReminder.id).where(
            VehicleReminder.vehicle_id == vehicle.id,
            VehicleReminder.kind == kind,
            VehicleReminder.due_on == due_on,
            VehicleReminder.stage <= stage,
        )
    )
    if already:
        return False
    db.add(VehicleReminder(vehicle_id=vehicle.id, user_id=vehicle.user_id, kind=kind, due_on=due_on, stage=stage))
    label = vehicle_label(vehicle)
    await create_notification(
        db,
        vehicle.user_id,
        None,
        "vehicle_reminder",
        _TITLES[kind].format(label=label, date=due_on.strftime("%d.%m.%Y")),
        label,
        link=reminder_link(vehicle.id, kind, None if kind == "recall" else due_on),
    )
    return True


async def send_due_reminders(db: AsyncSession, today: date) -> int:
    """In-app reminders for every date within 30 days and every vehicle with an open recall (once a month)."""
    horizon = today + timedelta(days=max(STAGES))
    in_window = [
        and_(column >= today, column <= horizon)
        for column in (
            Vehicle.license_valid_until,
            Vehicle.insurance_mandatory_until,
            Vehicle.insurance_comprehensive_until,
        )
    ]
    with_recall = select(VehicleRecall.vehicle_id).where(VehicleRecall.resolved_at.is_(None))
    rows = await db.execute(
        select(Vehicle)
        .join(User, User.id == Vehicle.user_id)
        .where(User.is_active == True, User.is_bot == False, or_(*in_window, Vehicle.id.in_(with_recall)))
    )
    vehicles = list(rows.scalars().all())
    recall_counts = await open_recall_counts(db, [vehicle.id for vehicle in vehicles])
    sent = 0
    month_start = today.replace(day=1)
    for vehicle in vehicles:
        if recall_counts.get(vehicle.id):
            sent += await _remind(db, vehicle, "recall", month_start, 0)
        for kind in DATE_KINDS:
            due_on = _date_of(vehicle, kind)
            if not due_on:
                continue
            stage = stage_for((due_on - today).days)
            if stage is not None:
                sent += await _remind(db, vehicle, kind, due_on, stage)
    return sent


# --- Weekly email ---------------------------------------------------------------------------------------------

_EMAIL_LINES = {
    "test": "הטסט השנתי של <b>{label}</b>: תוקף רישיון הרכב עד {date}",
    "insurance_mandatory": "ביטוח החובה של <b>{label}</b> מתחדש ב־{date}",
    "insurance_comprehensive": "הביטוח של <b>{label}</b> מתחדש ב־{date}",
    "recall": "ל<b>{label}</b> יש ריקול פתוח. התיקון חינם אצל היבואן",
}


def unsubscribe_url(user_id: uuid.UUID) -> str:
    site = (settings.app_url or "https://www.motorclub.co.il").rstrip("/")
    return f"{site}/unsubscribe/vehicle-reminders?token={sign(UNSUBSCRIBE_PURPOSE, str(user_id))}"


def reminder_email_html(lines: list[tuple[str, str]], user_id: uuid.UUID) -> str:
    site = (settings.app_url or "https://www.motorclub.co.il").rstrip("/")
    items = "".join(
        f'<li style="margin-bottom:10px">{text} · <a href="{site}{link}" style="color:#e11d24">לדרכון</a></li>'
        for text, link in lines
    )
    return f"""
    <div dir="rtl" style="font-family:Heebo,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px">
      <h2 style="color:#111;margin:0 0 12px">תזכורות לרכב</h2>
      <ul style="color:#333;line-height:1.6;padding-inline-start:18px">{items}</ul>
      <p style="color:#666;font-size:13px;margin-top:24px">קיבלת את המייל כי הוספת כלי לדרכון הרכב ב־MotorClub.
      נשלח לכל היותר מייל אחד בשבוע.
      <a href="{unsubscribe_url(user_id)}" style="color:#666">להפסקת התזכורות במייל</a></p>
    </div>
    """


async def send_reminder_emails(db: AsyncSession, now: datetime, deadline: float) -> int:
    from app.services.email import send_email

    pending_users = (
        await db.execute(
            select(VehicleReminder.user_id)
            .where(VehicleReminder.emailed_at.is_(None), VehicleReminder.created_at > now - EMAIL_LOOKBACK)
            .distinct()
        )
    ).scalars().all()
    sent = 0
    for user_id in pending_users:
        if time.monotonic() > deadline:
            break
        user = await db.get(User, user_id)
        prefs = await db.scalar(select(ProfileSettings).where(ProfileSettings.user_id == user_id))
        pending = (
            await db.execute(
                select(VehicleReminder)
                .where(VehicleReminder.user_id == user_id, VehicleReminder.emailed_at.is_(None))
                .order_by(VehicleReminder.created_at)
            )
        ).scalars().all()
        if not user or not user.is_active or not user.email or (prefs is not None and not prefs.vehicle_reminder_emails):
            for reminder in pending:
                reminder.emailed_at = now  # handled: nothing to send for them
            await db.commit()
            continue
        last = await db.scalar(
            select(func.max(VehicleReminder.emailed_at)).where(VehicleReminder.user_id == user_id)
        )
        if last and now - last < EMAIL_EVERY:
            continue
        fresh = [reminder for reminder in pending if reminder.created_at > now - EMAIL_LOOKBACK]
        vehicles = {
            vehicle.id: vehicle
            for vehicle in (
                await db.execute(select(Vehicle).where(Vehicle.id.in_({r.vehicle_id for r in fresh})))
            ).scalars().all()
        }
        lines: list[tuple[str, str]] = []
        seen: set[tuple] = set()
        for reminder in fresh:
            vehicle = vehicles.get(reminder.vehicle_id)
            key = (reminder.vehicle_id, reminder.kind)
            if not vehicle or key in seen:
                continue
            seen.add(key)
            due_on = None if reminder.kind == "recall" else reminder.due_on
            text = _EMAIL_LINES[reminder.kind].format(
                label=html.escape(vehicle_label(vehicle)), date=due_on.strftime("%d.%m.%Y") if due_on else ""
            )
            lines.append((text, reminder_link(vehicle.id, reminder.kind, due_on)))
        if lines:
            try:
                await send_email(
                    user.email,
                    "MotorClub — תזכורות לרכב",
                    reminder_email_html(lines, user_id),
                    headers={"List-Unsubscribe": f"<{unsubscribe_url(user_id)}>"},
                )
            except Exception:
                logger.exception("Vehicle reminder email failed for user %s", user_id)
                continue
            sent += 1
        for reminder in pending:
            reminder.emailed_at = now
        await db.commit()
    return sent


# --- The hourly job -------------------------------------------------------------------------------------------


async def refresh_due_vehicles(db: AsyncSession, now: datetime, deadline: float) -> int:
    """Refresh vehicles whose plate was last checked a month ago or more, oldest first, within the time budget."""
    rows = await db.execute(
        select(Vehicle)
        .where(
            Vehicle.plate_encrypted.is_not(None),
            or_(Vehicle.registry_checked_at.is_(None), Vehicle.registry_checked_at < now - REFRESH_EVERY),
        )
        .order_by(Vehicle.registry_checked_at.asc().nulls_first())
        .limit(50)
    )
    refreshed = 0
    for vehicle in rows.scalars().all():
        if time.monotonic() > deadline:
            break
        if await refresh_vehicle(db, vehicle):
            refreshed += 1
        else:
            # Count the attempt, so an unreadable plate or a vehicle the registry dropped does not block the queue.
            vehicle.registry_checked_at = now - REFRESH_EVERY + timedelta(days=1)
        await db.commit()
    return refreshed


async def remove_unfinished_documents(db: AsyncSession, now: datetime) -> int:
    from app.services.vehicle_documents import delete_document_objects

    rows = (
        await db.execute(
            select(VehicleDocument).where(
                VehicleDocument.uploaded == False, VehicleDocument.created_at < now - DOCUMENT_UPLOAD_GRACE
            )
        )
    ).scalars().all()
    keys = [row.storage_key for row in rows]
    for row in rows:
        await db.delete(row)
    await db.commit()
    delete_document_objects(keys)
    return len(keys)


async def run_hourly(db: AsyncSession, *, force: bool = False) -> dict:
    now = datetime.now(UTC)
    local_hour = now.astimezone(ISRAEL).hour
    if not force and local_hour not in ACTIVE_HOURS:
        return {"skipped": "outside_active_hours", "hour": local_hour}
    deadline = time.monotonic() + JOB_BUDGET_SECONDS
    refreshed = await refresh_due_vehicles(db, now, deadline - 8)
    reminders = await send_due_reminders(db, today_in_israel(now))
    await db.commit()
    emails = await send_reminder_emails(db, now, deadline)
    removed = await remove_unfinished_documents(db, now)
    result = {"refreshed": refreshed, "reminders": reminders, "emails": emails, "unfinished_documents": removed}
    logger.info("Vehicle passport hourly job: %s", result)
    return result
