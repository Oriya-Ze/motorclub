"""Replies go one level deep, and @username mentions notify the people named, once each."""

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.database import get_engine, get_session_factory
from app.deps import get_current_user, get_user_model
from app.main import app
from app.models import Notification, Post, ProfileSettings, User
from app.services.mentions import extract_mentions
from tests.test_user_privacy import _person


def test_extract_mentions():
    assert extract_mentions("היי @Dani_K, ראית את @moshe.? @dani_k שוב") == ["dani_k", "moshe"]
    assert extract_mentions("mail me at a@bcd.com") == []
    assert extract_mentions("@ab too short, @x") == []


def _as(user: User) -> None:
    app.dependency_overrides[get_user_model] = lambda: user
    app.dependency_overrides[get_current_user] = lambda: user


@pytest.mark.asyncio
async def test_replies_are_one_level_and_mentions_notify_once():
    author, replier, tagged, outsider, private_owner = (
        _person("cauthor"), _person("creplier"), _person("ctagged"), _person("coutsider"), _person("cprivate")
    )
    people = [author, replier, tagged, outsider, private_owner]
    async with get_session_factory()() as db:
        db.add_all(people)
        await db.flush()
        db.add_all([ProfileSettings(user_id=u.id, profile_public=u is not private_owner) for u in people])
        post = Post(user_id=author.id, content="פוסט", moderation_status="published")
        other_post = Post(user_id=author.id, content="פוסט אחר", moderation_status="published")
        private_post = Post(user_id=private_owner.id, content="פרטי", moderation_status="published")
        db.add_all([post, other_post, private_post])
        await db.commit()
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            _as(tagged)
            top = await client.post(f"/api/v1/posts/{post.id}/comments", json={"content": "תגובה ראשית"})
            assert top.status_code == 200 and top.json()["parent_id"] is None
            top_id = top.json()["id"]

            _as(replier)
            reply = await client.post(
                f"/api/v1/posts/{post.id}/comments",
                json={"content": f"@{tagged.username} מסכים, וגם @{author.username.upper()}", "parent_id": top_id},
            )
            assert reply.status_code == 200, reply.text
            assert reply.json()["parent_id"] == top_id
            assert {m["id"] for m in reply.json()["mentions"]} == {str(tagged.id), str(author.id)}
            assert all("email" not in m for m in reply.json()["mentions"])

            # A reply to a reply is refused, and so is a parent from another post.
            deeper = await client.post(
                f"/api/v1/posts/{post.id}/comments", json={"content": "עמוק", "parent_id": reply.json()["id"]}
            )
            assert deeper.status_code == 400 and deeper.json()["detail"] == "reply_to_reply_not_allowed"
            elsewhere = await client.post(
                f"/api/v1/posts/{other_post.id}/comments", json={"content": "לא שייך", "parent_id": top_id}
            )
            assert elsewhere.status_code == 404

            # Someone who cannot open a private profile's post is not told they were mentioned there.
            _as(private_owner)
            hidden = await client.post(
                f"/api/v1/posts/{private_post.id}/comments", json={"content": f"@{outsider.username} תראה"}
            )
            assert hidden.status_code == 200

            listed = (await client.get(f"/api/v1/posts/{post.id}/comments")).json()
            assert [c["parent_id"] for c in listed] == [None, top_id]

            _as(tagged)
            tagged_notes = (await client.get("/api/v1/notifications")).json()
            _as(author)
            author_notes = (await client.get("/api/v1/notifications")).json()

        async with get_session_factory()() as db:
            rows = (await db.execute(select(Notification).where(Notification.actor_id.in_([replier.id, private_owner.id])))).scalars().all()
        by_user = {}
        for n in rows:
            by_user.setdefault(n.user_id, []).append(n.type)
        # The tagged member wrote the parent and was mentioned: one notification, the mention.
        assert by_user[tagged.id] == ["mention"]
        # The post author was mentioned too, so the mention replaces "commented on your post".
        assert by_user[author.id] == ["mention"]
        assert outsider.id not in by_user
        assert replier.id not in by_user

        mention = next(n for n in tagged_notes if n["type"] == "mention")
        assert mention["actor_name"] == replier.full_name
        assert mention["link"].startswith(f"/posts/{post.id}?comment=")
        assert any(n["type"] == "comment" and n["actor_name"] == tagged.full_name for n in author_notes)
    finally:
        app.dependency_overrides.clear()
        async with get_session_factory()() as db:
            await db.execute(delete(User).where(User.id.in_([u.id for u in people])))
            await db.commit()
        await get_engine().dispose()
        get_engine.cache_clear()
        get_session_factory.cache_clear()


@pytest.mark.asyncio
async def test_reply_notifies_the_parent_author():
    author, first, second = _person("rauthor"), _person("rfirst"), _person("rsecond")
    async with get_session_factory()() as db:
        db.add_all([author, first, second])
        await db.flush()
        post = Post(user_id=author.id, content="פוסט", moderation_status="published")
        db.add(post)
        await db.commit()
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            _as(first)
            top = (await client.post(f"/api/v1/posts/{post.id}/comments", json={"content": "שאלה"})).json()
            _as(second)
            await client.post(f"/api/v1/posts/{post.id}/comments", json={"content": "תשובה", "parent_id": top["id"]})
        async with get_session_factory()() as db:
            rows = (await db.execute(select(Notification).where(Notification.actor_id == second.id))).scalars().all()
        assert sorted((n.user_id == first.id, n.type) for n in rows) == [(False, "comment"), (True, "comment_reply")]
    finally:
        app.dependency_overrides.clear()
        async with get_session_factory()() as db:
            await db.execute(delete(User).where(User.id.in_([author.id, first.id, second.id])))
            await db.commit()
        await get_engine().dispose()
        get_engine.cache_clear()
        get_session_factory.cache_clear()
