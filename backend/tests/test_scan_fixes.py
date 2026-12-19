"""Faults found in the site scan of 2026-12-18: private fields in public answers, odd input, phones and paging."""

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete

from app.database import get_engine, get_session_factory
from app.deps import get_current_user, get_user_model
from app.main import app
from app.models import Follower, Post, Product, ProfileSettings, Story, User
from app.services.phone import is_dialable_phone
from tests.test_user_privacy import _person

PRIVATE_FIELDS = ("business_registration_id", "is_admin", "is_moderator", "email")


def _client() -> AsyncClient:
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test")


async def _remove(*users: User) -> None:
    app.dependency_overrides.clear()
    async with get_session_factory()() as db:
        await db.execute(delete(User).where(User.id.in_([user.id for user in users])))
        await db.commit()
    await get_engine().dispose()


@pytest.mark.asyncio
async def test_registration_number_and_roles_stay_private():
    business = _person("garage")
    business.account_type = "business"
    business.business_type = "mechanic"
    business.business_registration_id = "123456782"
    business.is_moderator = True
    async with get_session_factory()() as db:
        db.add(business)
        await db.commit()
    try:
        async with _client() as client:
            bodies = [
                (await client.get(f"/api/v1/users/{business.id}")).json(),
                (await client.get("/api/v1/users/search", params={"q": business.username})).json()[0],
                (await client.get("/api/v1/services", params={"q": business.username})).json()[0],
                (await client.get(f"/api/v1/businesses/{business.id}")).json(),
                (await client.get(f"/api/v1/business/{business.id}")).json(),
            ]
            for body in bodies:
                assert body["id"] == str(business.id)
                for field in PRIVATE_FIELDS:
                    assert field not in body
            # The owner still gets them, for the settings form.
            app.dependency_overrides[get_user_model] = lambda: business
            mine = (await client.get("/api/v1/auth/me")).json()
            assert mine["business_registration_id"] == "123456782"
            assert mine["is_moderator"] is True
    finally:
        await _remove(business)


@pytest.mark.asyncio
async def test_odd_input_is_not_a_server_error():
    try:
        async with _client() as client:
            for path in ("/marketplace", "/explore/search", "/users/search", "/services", "/garage/search"):
                response = await client.get(f"/api/v1{path}", params={"q": "a\x00b"})
                assert response.status_code == 400, path
                assert response.json()["detail"] == "invalid_characters"
            for params in ({"skip": -5}, {"limit": -1}, {"limit": 100000}, {"skip": 10**30}):
                assert (await client.get("/api/v1/posts", params=params)).status_code == 200, params
                assert (await client.get("/api/v1/marketplace", params=params)).status_code == 200, params
    finally:
        await _remove()


@pytest.mark.asyncio
async def test_search_takes_wildcards_as_typed():
    plain, underscored = _person("plain"), _person("under")
    plain.username = f"abxc{uuid.uuid4().hex[:8]}"
    underscored.username = f"ab_c{uuid.uuid4().hex[:8]}"
    async with get_session_factory()() as db:
        db.add_all([plain, underscored])
        await db.commit()
    try:
        async with _client() as client:
            found = (await client.get("/api/v1/users/search", params={"q": "ab_c", "limit": 50})).json()
            ids = {user["id"] for user in found}
            assert str(underscored.id) in ids
            assert str(plain.id) not in ids
            assert (await client.get("/api/v1/users/search", params={"q": "%%"})).json() == []
    finally:
        await _remove(plain, underscored)


def test_dialable_phone():
    for good in ("0501234567", "036789012", "+972501234567", "1700123456"):
        assert is_dialable_phone(good), good
    for bad in ("0000000000", "", "12345", "1234567890123456", "abc"):
        assert not is_dialable_phone(bad), bad


@pytest.mark.asyncio
async def test_business_phone_is_checked_only_when_it_changes():
    business = _person("shop")
    business.account_type = "business"
    business.business_type = "mechanic"
    business.business_phone = "0000000000"
    async with get_session_factory()() as db:
        db.add(business)
        await db.commit()
    from app.database import get_db

    async def owner():
        return current

    async def session():
        yield db_session

    try:
        async with get_session_factory()() as db_session:
            current = await db_session.get(User, business.id)
            app.dependency_overrides[get_user_model] = owner
            app.dependency_overrides[get_db] = session
            async with _client() as client:
                # An old number does not block saving the rest of the form.
                same = await client.patch("/api/v1/users/me", json={"business_phone": "0000000000", "business_address": "חיפה"})
                assert same.status_code == 200
                bad = await client.patch("/api/v1/users/me", json={"business_phone": "1111111111"})
                assert bad.status_code == 400
                assert bad.json()["detail"] == "business_phone_invalid"
                good = await client.patch("/api/v1/users/me", json={"business_phone": "0501234567"})
                assert good.json()["business_phone"] == "0501234567"
    finally:
        await _remove(business)


@pytest.mark.asyncio
async def test_post_count_matches_what_the_viewer_can_list():
    owner, viewer = _person("writer"), _person("reader")
    async with get_session_factory()() as db:
        db.add_all([owner, viewer])
        await db.flush()
        db.add_all([Post(id=uuid.uuid4(), user_id=owner.id, content=f"post {i}") for i in range(23)])
        db.add(Post(id=uuid.uuid4(), user_id=owner.id, content="draft", moderation_status="draft"))
        await db.commit()
    url, counted = "/api/v1/posts", f"/api/v1/users/{owner.id}/posts/count"
    try:
        async with _client() as client:
            app.dependency_overrides[get_current_user] = lambda: viewer
            assert (await client.get(counted)).json() == {"count": 23}
            pages = [
                (await client.get(url, params={"user_id": str(owner.id), "skip": skip, "limit": 10})).json()
                for skip in (0, 10, 20)
            ]
            assert [len(page) for page in pages] == [10, 10, 3]
            assert len({post["id"] for page in pages for post in page}) == 23
            app.dependency_overrides[get_current_user] = lambda: owner
            assert (await client.get(counted)).json() == {"count": 24}
    finally:
        await _remove(owner, viewer)


@pytest.mark.asyncio
async def test_shop_pages_do_not_repeat_products_at_one_price():
    seller = _person("seller")
    async with get_session_factory()() as db:
        db.add(seller)
        await db.flush()
        db.add_all(
            [
                Product(business_id=seller.id, name=f"פריט {i}", price=100, category="other", listing_status="published")
                for i in range(12)
            ]
        )
        await db.commit()
    try:
        async with _client() as client:
            seen: list[str] = []
            for skip in (0, 5, 10):
                page = (
                    await client.get(
                        "/api/v1/marketplace",
                        params={"business_id": str(seller.id), "sort": "price_asc", "skip": skip, "limit": 5},
                    )
                ).json()
                assert page["total"] == 12
                seen += [item["id"] for item in page["items"]]
            assert len(seen) == len(set(seen)) == 12
    finally:
        await _remove(seller)


def test_cognito_outage_does_not_end_the_session(monkeypatch):
    from app.auth.cognito import CognitoAuthProvider

    class NotAuthorized(Exception):
        pass

    class UserNotFound(Exception):
        pass

    def provider_failing_with(error: Exception) -> CognitoAuthProvider:
        def initiate_auth(**_kwargs):
            raise error

        client = SimpleNamespace(
            initiate_auth=initiate_auth,
            exceptions=SimpleNamespace(NotAuthorizedException=NotAuthorized, UserNotFoundException=UserNotFound),
        )
        provider = CognitoAuthProvider(db=None)
        monkeypatch.setattr(provider, "_cognito_client", lambda: client)
        return provider

    class Answered(Exception):
        def __init__(self, code: str):
            self.response = {"Error": {"Code": code}}

    cases = (
        (NotAuthorized(), 401),
        (UserNotFound(), 401),
        (Answered("PasswordResetRequiredException"), 401),
        (Answered("InvalidParameterException"), 401),
        (Answered("TooManyRequestsException"), 503),
        (Answered("InternalErrorException"), 503),
        (TimeoutError(), 503),
    )
    for error, status in cases:
        with pytest.raises(HTTPException) as raised:
            provider_failing_with(error)._refresh_via_initiate_auth("refresh", "member")
        assert raised.value.status_code == status


@pytest.mark.asyncio
async def test_private_profile_is_for_approved_followers():
    owner, follower, waiting, stranger, staff = (_person(p) for p in ("private", "follow", "waiting", "stranger", "staff"))
    staff.is_moderator = True
    post = Post(id=uuid.uuid4(), user_id=owner.id, content="only for followers")
    story = Story(
        user_id=owner.id, media_url="users/x/stories/a.jpg", media_type="image",
        expires_at=datetime.now(UTC) + timedelta(hours=1),
    )
    async with get_session_factory()() as db:
        db.add_all([owner, follower, waiting, stranger, staff])
        await db.flush()
        db.add_all(
            [
                ProfileSettings(user_id=owner.id, profile_public=False),
                Follower(follower_id=follower.id, following_id=owner.id, status="accepted"),
                Follower(follower_id=waiting.id, following_id=owner.id, status="pending"),
                post,
                story,
            ]
        )
        await db.commit()

    async def as_seen_by(user: User) -> dict:
        app.dependency_overrides[get_current_user] = lambda: user
        app.dependency_overrides[get_user_model] = lambda: user
        async with _client() as client:
            listed = (await client.get("/api/v1/posts", params={"user_id": str(owner.id)})).json()
            feed = (await client.get("/api/v1/posts", params={"limit": 50})).json()
            stories = (await client.get("/api/v1/stories")).json()
            return {
                "listed": [p["id"] for p in listed] == [str(post.id)],
                "feed": str(post.id) in {p["id"] for p in feed},
                "story": str(owner.id) in {s["user_id"] for s in stories},
                "count": (await client.get(f"/api/v1/users/{owner.id}/posts/count")).json()["count"],
                "open": (await client.get(f"/api/v1/posts/{post.id}")).status_code,
                "comments": (await client.get(f"/api/v1/posts/{post.id}/comments")).status_code,
                "comment": (await client.post(f"/api/v1/posts/{post.id}/comments", json={"content": "hi"})).status_code,
                "like": (await client.post(f"/api/v1/posts/{post.id}/like")).status_code,
                "save": (await client.post(f"/api/v1/posts/{post.id}/save")).status_code,
                "saved": len((await client.get("/api/v1/posts/saved")).json()),
            }

    allowed = {"listed": True, "feed": True, "story": True, "count": 1, "open": 200, "comments": 200,
               "comment": 200, "like": 200, "save": 200, "saved": 1}
    refused = {"listed": False, "feed": False, "story": False, "count": 0, "open": 404, "comments": 404,
               "comment": 404, "like": 404, "save": 404, "saved": 0}
    try:
        assert await as_seen_by(owner) == allowed
        assert await as_seen_by(follower) == allowed
        assert await as_seen_by(waiting) == refused
        assert await as_seen_by(stranger) == refused
        # The team opens a reported post, but it does not enter their own feed.
        seen = await as_seen_by(staff)
        assert (seen["open"], seen["comments"], seen["feed"]) == (200, 200, False)
    finally:
        await _remove(owner, follower, waiting, stranger, staff)
