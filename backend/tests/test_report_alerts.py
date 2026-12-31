"""Every new report reaches the team at once, and so does a block (App Store rule 1.2)."""

import uuid
from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, select

from tests.conftest import reload_settings
from app.database import get_session_factory
from app.models import ContentReport, Notification, Post, User
from tests.test_user_blocks import _as, _drop
from tests.test_user_privacy import _person


async def _alerts(staff: User) -> list[Notification]:
    async with get_session_factory()() as db:
        return list(
            (
                await db.scalars(
                    select(Notification).where(Notification.user_id == staff.id, Notification.type == "report_new")
                )
            ).all()
        )


@pytest.mark.asyncio
async def test_a_block_reports_the_member_and_alerts_the_team(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "local")
    monkeypatch.setenv("AUTH_PROVIDER", "local")
    reload_settings()
    started = datetime.now(UTC)
    member, other, staff = _person("blocker"), _person("blocked"), _person("staff")
    staff.is_moderator = True
    async with get_session_factory()() as db:
        db.add_all([member, other, staff])
        await db.commit()
    try:
        async with _as(member) as c:
            assert (await c.put(f"/users/{other.id}/block")).status_code == 200
            # Blocking again, or after unblocking while the report is still open, opens no second report.
            assert (await c.delete(f"/users/{other.id}/block")).status_code == 200
            assert (await c.put(f"/users/{other.id}/block")).status_code == 200
        async with get_session_factory()() as db:
            reports = (
                await db.scalars(select(ContentReport).where(ContentReport.reporter_id == member.id))
            ).all()
        assert [(r.target_type, r.target_id, r.reason, r.status) for r in reports] == [
            ("profile", other.id, "blocked", "new")
        ]
        alerts = await _alerts(staff)
        assert len(alerts) == 1
        assert alerts[0].link == "/admin/reports" and alerts[0].actor_id is None
        assert member.username not in (alerts[0].body or "") + alerts[0].title
    finally:
        async with get_session_factory()() as db:
            await db.execute(
                delete(Notification).where(Notification.type == "report_new", Notification.created_at >= started)
            )
            await db.commit()
        await _drop([member, other, staff])


@pytest.mark.asyncio
async def test_a_report_alerts_the_team_once_until_read(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "local")
    monkeypatch.setenv("AUTH_PROVIDER", "local")
    reload_settings()
    started = datetime.now(UTC)
    author, reporter, staff = _person("author"), _person("reporter"), _person("staff")
    staff.is_moderator = True
    posts = [Post(id=uuid.uuid4(), user_id=author.id, content=f"post {i}") for i in range(3)]
    async with get_session_factory()() as db:
        db.add_all([author, reporter, staff])
        await db.flush()
        db.add_all(posts)
        await db.commit()
    try:
        async with _as(reporter) as c:
            for post in posts[:2]:
                res = await c.post("/reports", json={"target_type": "post", "target_id": str(post.id), "reason": "spam"})
                assert res.status_code == 200, res.text
        assert len(await _alerts(staff)) == 1  # the second report waits behind the unread alert
        async with get_session_factory()() as db:
            for n in await db.scalars(select(Notification).where(Notification.user_id == staff.id)):
                n.is_read = True
            await db.commit()
        async with _as(reporter) as c:
            res = await c.post("/reports", json={"target_type": "post", "target_id": str(posts[2].id), "reason": "spam"})
            assert res.status_code == 200
        assert len(await _alerts(staff)) == 2
        # The team member who reports gets no alert about their own report.
        async with _as(staff) as c:
            res = await c.post("/reports", json={"target_type": "profile", "target_id": str(author.id), "reason": "spam"})
            assert res.status_code == 200
        assert len([a for a in await _alerts(staff) if not a.is_read]) == 1
    finally:
        async with get_session_factory()() as db:
            await db.execute(
                delete(Notification).where(Notification.type == "report_new", Notification.created_at >= started)
            )
            await db.commit()
        await _drop([author, reporter, staff], extra=posts)
