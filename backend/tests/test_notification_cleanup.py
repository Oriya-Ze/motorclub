"""The bell shows only what still happened and still exists: undoing a like or a follow takes its notification
back (doing it again leaves one, not two), and a notification about something deleted is neither listed nor counted."""

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, func, select

from app.database import get_engine, get_session_factory
from app.deps import get_current_user, get_user_model
from app.main import app
from app.models import Group, Notification, Post, ProfileSettings, User
from tests.test_user_privacy import _person


async def _count(owner_id, ntype):
    async with get_session_factory()() as db:
        return await db.scalar(
            select(func.count()).select_from(Notification).where(Notification.user_id == owner_id, Notification.type == ntype)
        )


@pytest.mark.asyncio
async def test_undo_takes_the_notification_back_and_deleted_targets_leave_the_bell():
    owner, fan = _person("bellowner"), _person("bellfan")
    async with get_session_factory()() as db:
        db.add_all([owner, fan])
        await db.flush()
        db.add_all([ProfileSettings(user_id=u.id, profile_public=True) for u in (owner, fan)])
        post, doomed = Post(user_id=owner.id, content="נשאר"), Post(user_id=owner.id, content="יימחק")
        group = Group(name="קבוצה שתימחק", creator_id=owner.id)
        db.add_all([post, doomed, group])
        await db.commit()
    try:
        app.dependency_overrides[get_user_model] = lambda: fan
        app.dependency_overrides[get_current_user] = lambda: fan
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # like, unlike, like: one notification
            await client.post(f"/api/v1/posts/{post.id}/like")
            await client.post(f"/api/v1/posts/{post.id}/like")
            assert await _count(owner.id, "like") == 0
            await client.post(f"/api/v1/posts/{post.id}/like")
            assert await _count(owner.id, "like") == 1
            # follow, unfollow, follow: one notification
            await client.post(f"/api/v1/users/{owner.id}/follow")
            await client.post(f"/api/v1/users/{owner.id}/follow")
            assert await _count(owner.id, "follow") == 0
            await client.post(f"/api/v1/users/{owner.id}/follow")
            assert await _count(owner.id, "follow") == 1
            # a like on a post that is then deleted, and a group that is then deleted
            await client.post(f"/api/v1/posts/{doomed.id}/like")

        async with get_session_factory()() as db:
            db.add(Notification(user_id=owner.id, actor_id=fan.id, type="group_join_approved", title="x", link=f"/groups/{group.id}"))
            db.add(Notification(user_id=owner.id, actor_id=fan.id, type="comment", title="x", link=f"/posts/{post.id}?comment={fan.id}"))
            await db.commit()
            await db.execute(delete(Post).where(Post.id == doomed.id))
            await db.execute(delete(Group).where(Group.id == group.id))
            await db.commit()

        app.dependency_overrides[get_user_model] = lambda: owner
        app.dependency_overrides[get_current_user] = lambda: owner
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            shown = (await client.get("/api/v1/notifications")).json()
            links = sorted(n["link"] for n in shown)
            assert links == sorted([f"/posts/{post.id}", f"/profile/{fan.id}"]), links
            assert (await client.get("/api/v1/notifications/unread-count")).json()["count"] == 2
    finally:
        app.dependency_overrides.clear()
        async with get_session_factory()() as db:
            await db.execute(delete(User).where(User.id.in_([owner.id, fan.id])))
            await db.commit()
        await get_engine().dispose()
        get_engine.cache_clear()
        get_session_factory.cache_clear()
