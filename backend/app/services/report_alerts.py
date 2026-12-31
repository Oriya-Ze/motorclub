"""The team hears of every new report at once, in the bell and on the phone, so it can act within the 24 hours the
terms of use promise (App Store rule 1.2). Blocking someone counts as a report on them: Apple asks that a block also
tell the developer."""

from __future__ import annotations

import uuid

from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import ContentReport, Notification, User

STAFF_ALERT = "report_new"
OPEN_STATUSES = ("new", "reviewing")

_WHAT = {
    "post": "פוסט",
    "profile": "פרופיל",
    "product": "מוצר",
    "story": "סטורי",
    "vehicle": "כלי",
    "comment": "תגובה",
    "message": "הודעה פרטית",
    "group_message": "הודעה בקבוצה",
    "topic": "נושא בפורום",
    "reply": "תשובה בפורום",
    "review": "ביקורת",
}


async def alert_staff(db: AsyncSession, report: ContentReport) -> None:
    """One unread alert per team member is enough: the console lists them all. Nothing names the reporter."""
    admin_emails = [e for e in settings.admin_email_list if e]
    staff_filter = [User.is_admin.is_(True), User.is_moderator.is_(True)]
    if admin_emails:
        staff_filter.append(User.email.in_(admin_emails))
    staff_ids = set(
        (
            await db.scalars(
                select(User.id).where(User.is_active.is_(True), User.is_bot.is_(False), or_(*staff_filter))
            )
        ).all()
    )
    staff_ids.discard(report.reporter_id)
    if not staff_ids:
        return
    waiting = set(
        (
            await db.scalars(
                select(Notification.user_id).where(
                    Notification.user_id.in_(staff_ids),
                    Notification.type == STAFF_ALERT,
                    Notification.is_read.is_(False),
                )
            )
        ).all()
    )
    what = _WHAT.get(report.target_type, report.target_type)
    body = f"חסימה של {what}" if report.reason == "blocked" else what
    for staff_id in staff_ids - waiting:
        db.add(
            Notification(
                user_id=staff_id,
                actor_id=None,
                type=STAFF_ALERT,
                title="דיווח חדש לבדיקה",
                body=body,
                link="/admin/reports",
            )
        )


async def report_block(db: AsyncSession, blocker_id: uuid.UUID, blocked_id: uuid.UUID) -> None:
    """A block opens a report on the blocked member's profile, unless the blocker already has one open on it."""
    open_report = await db.scalar(
        select(ContentReport.id).where(
            ContentReport.reporter_id == blocker_id,
            ContentReport.target_type == "profile",
            ContentReport.target_id == blocked_id,
            ContentReport.status.in_(OPEN_STATUSES),
        )
    )
    if open_report:
        return
    report = ContentReport(
        reporter_id=blocker_id, target_type="profile", target_id=blocked_id, reason="blocked", status="new"
    )
    db.add(report)
    await db.flush()
    await alert_staff(db, report)
