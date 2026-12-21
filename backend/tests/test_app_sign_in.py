"""The code that carries a sign-in from the website to the iPhone app: once, briefly, and only to the app that asked."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select, update

from app.database import get_engine, get_session_factory
from app.deps import get_user_model
from app.main import app
from app.models import AppSignInCode, User
from app.services.app_sign_in import challenge_for
from tests.test_user_privacy import _person

VERIFIER = "v" * 43


@pytest.fixture
async def member():
    person = _person("appsign")
    async with get_session_factory()() as db:
        db.add(person)
        await db.commit()
        member_id = person.id

    async def signed_in():
        async with get_session_factory()() as db:
            return await db.get(User, member_id)

    app.dependency_overrides[get_user_model] = signed_in
    yield member_id
    app.dependency_overrides.pop(get_user_model, None)
    async with get_session_factory()() as db:
        await db.execute(delete(User).where(User.id == member_id))
        await db.commit()
    await get_engine().dispose()
    get_engine.cache_clear()
    get_session_factory.cache_clear()


def _client():
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1")


async def _code(client, verifier=VERIFIER):
    response = await client.post(
        "/auth/app/code",
        json={"challenge": challenge_for(verifier), "refresh_token": "refresh-secret"},
        headers={"Authorization": "Bearer access-secret"},
    )
    assert response.status_code == 200, response.text
    return response.json()["code"]


@pytest.mark.asyncio
async def test_code_brings_the_session_to_the_app_once(member):
    async with _client() as client:
        code = await _code(client)
        async with get_session_factory()() as db:
            row = await db.scalar(select(AppSignInCode).where(AppSignInCode.user_id == member))
            stored = f"{row.code_hash} {row.sealed_tokens}"
        assert code not in stored and "secret" not in stored

        first = await client.post("/auth/app/exchange", json={"code": code, "verifier": VERIFIER})
        assert first.status_code == 200
        body = first.json()
        assert (body["access_token"], body["refresh_token"]) == ("access-secret", "refresh-secret")
        assert body["user"]["id"] == str(member)

        again = await client.post("/auth/app/exchange", json={"code": code, "verifier": VERIFIER})
        assert again.status_code == 400 and again.json()["detail"] == "app_sign_in_expired"


@pytest.mark.asyncio
async def test_wrong_secret_is_refused_and_uses_the_code_up(member):
    async with _client() as client:
        code = await _code(client)
        stolen = await client.post("/auth/app/exchange", json={"code": code, "verifier": "x" * 43})
        assert stolen.status_code == 400
        assert (await client.post("/auth/app/exchange", json={"code": code, "verifier": VERIFIER})).status_code == 400


@pytest.mark.asyncio
async def test_expired_code_is_refused_and_later_removed(member):
    async with _client() as client:
        code = await _code(client)
        await _code(client)
        async with get_session_factory()() as db:
            await db.execute(update(AppSignInCode).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
            await db.commit()
        assert (await client.post("/auth/app/exchange", json={"code": code, "verifier": VERIFIER})).status_code == 400
        await _code(client)
        async with get_session_factory()() as db:
            left = (await db.scalars(select(AppSignInCode).where(AppSignInCode.user_id == member))).all()
        assert len(left) == 1


@pytest.mark.asyncio
async def test_a_code_needs_a_session_and_a_proper_challenge(member):
    async with _client() as client:
        bad = await client.post(
            "/auth/app/code", json={"challenge": "short", "refresh_token": "r"}, headers={"Authorization": "Bearer a"}
        )
        assert bad.status_code == 422
        app.dependency_overrides.pop(get_user_model, None)
        none = await client.post("/auth/app/code", json={"challenge": challenge_for(VERIFIER), "refresh_token": "r"})
        assert none.status_code == 401
        unknown = await client.post("/auth/app/exchange", json={"code": str(uuid.uuid4()), "verifier": VERIFIER})
        assert unknown.status_code == 400
