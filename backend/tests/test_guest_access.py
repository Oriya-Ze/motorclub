"""Visitors who are not signed in can look around, read only: public posts, profiles, the shop and the directory.
Anything that writes, and anything personal, still needs an account."""

import uuid
from datetime import UTC, datetime

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete

from app.database import get_engine, get_session_factory
from app.main import app
from app.models import Comment, Post, Product, ProfileSettings, User
from tests.test_user_privacy import _person


@pytest.mark.asyncio
async def test_guest_reads_public_content_only_and_cannot_act():
    public_owner, private_owner = _person("guestpub"), _person("guestpriv")
    marker = f"GUESTTEST{uuid.uuid4().hex[:6]}"
    async with get_session_factory()() as db:
        db.add_all([public_owner, private_owner])
        await db.flush()
        db.add_all([
            ProfileSettings(user_id=public_owner.id, profile_public=True),
            ProfileSettings(user_id=private_owner.id, profile_public=False),
        ])
        public_post = Post(user_id=public_owner.id, content=f"ציבורי {marker}")
        private_post = Post(user_id=private_owner.id, content=f"פרטי {marker}")
        hidden_post = Post(user_id=public_owner.id, content=f"מוסתר {marker}", hidden_at=datetime.now(UTC))
        db.add_all([public_post, private_post, hidden_post])
        await db.flush()
        db.add(Comment(post_id=public_post.id, user_id=public_owner.id, content="תגובה"))
        draft = Product(
            business_id=public_owner.id, name="טיוטה", price=10, category="parts",
            listing_status="draft", moderation_status="pending",
        )
        db.add(draft)
        await db.commit()
    app.dependency_overrides.clear()
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as guest:
            feed = await guest.get("/api/v1/posts", params={"limit": 100})
            assert feed.status_code == 200
            ids = {p["id"] for p in feed.json()}
            assert str(public_post.id) in ids
            assert str(private_post.id) not in ids
            assert str(hidden_post.id) not in ids
            assert all(not p["is_liked"] for p in feed.json())

            assert (await guest.get(f"/api/v1/posts/{public_post.id}")).status_code == 200
            assert (await guest.get(f"/api/v1/posts/{private_post.id}")).status_code == 404
            assert (await guest.get(f"/api/v1/posts/{hidden_post.id}")).status_code == 404
            comments = await guest.get(f"/api/v1/posts/{public_post.id}/comments")
            assert comments.status_code == 200 and len(comments.json()) == 1
            assert (await guest.get(f"/api/v1/posts/{private_post.id}/comments")).status_code == 404

            search = (await guest.get("/api/v1/explore/search", params={"q": marker})).json()
            found = {p["id"] for p in search["posts"]}
            assert str(public_post.id) in found and str(private_post.id) not in found

            profile = await guest.get(f"/api/v1/users/{public_owner.id}")
            assert profile.status_code == 200 and "email" not in profile.json()
            assert (await guest.get(f"/api/v1/users/{public_owner.id}/followers/count")).status_code == 200
            assert (await guest.get(f"/api/v1/users/{public_owner.id}/followers")).status_code == 200
            assert (await guest.get(f"/api/v1/users/{private_owner.id}/followers")).status_code == 403

            for path in (
                "/api/v1/marketplace",
                "/api/v1/services",
                "/api/v1/businesses",
                "/api/v1/events",
                "/api/v1/forums",
                "/api/v1/explore/hashtags",
                "/api/v1/explore/vehicles",
            ):
                assert (await guest.get(path)).status_code == 200, path
            assert (await guest.get(f"/api/v1/marketplace/{draft.id}")).status_code == 404

            # Read only: liking, commenting, following, messaging and personal pages need an account.
            assert (await guest.post(f"/api/v1/posts/{public_post.id}/like")).status_code == 401
            assert (await guest.post(f"/api/v1/posts/{public_post.id}/save")).status_code == 401
            assert (
                await guest.post(f"/api/v1/posts/{public_post.id}/comments", json={"content": "היי"})
            ).status_code == 401
            assert (await guest.post(f"/api/v1/users/{public_owner.id}/follow")).status_code == 401
            assert (await guest.post("/api/v1/posts", json={"content": "פוסט"})).status_code == 401
            for path in ("/api/v1/notifications", "/api/v1/messages/conversations", "/api/v1/garage/my", "/api/v1/posts/saved"):
                assert (await guest.get(path)).status_code == 401, path
    finally:
        async with get_session_factory()() as db:
            await db.execute(delete(Product).where(Product.business_id == public_owner.id))
            await db.execute(delete(User).where(User.id.in_([public_owner.id, private_owner.id])))
            await db.commit()
        await get_engine().dispose()
        get_engine.cache_clear()
        get_session_factory.cache_clear()
