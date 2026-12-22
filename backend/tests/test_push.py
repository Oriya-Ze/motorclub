"""Pushes to the iPhone app: which phones hear, what the lock screen says, and that nothing leaves before the commit."""

import json
import uuid

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.database import get_engine, get_session_factory
from app.deps import get_user_model
from app.main import app
from app.models import Notification, ProfileSettings, PushDevice, User
from app.services import push
from tests.test_user_privacy import _person

TOKEN_A = "a" * 64
TOKEN_B = "b" * 64


@pytest.fixture
async def people():
    """Two members; requests are made as the first unless `as_member` says otherwise."""
    first, second = _person("pusha"), _person("pushb")
    async with get_session_factory()() as db:
        db.add_all([first, second])
        await db.commit()
    current = {"id": first.id}

    async def signed_in():
        async with get_session_factory()() as db:
            return await db.get(User, current["id"])

    app.dependency_overrides[get_user_model] = signed_in
    yield first.id, second.id, current
    app.dependency_overrides.pop(get_user_model, None)
    async with get_session_factory()() as db:
        await db.execute(delete(User).where(User.id.in_([first.id, second.id])))
        await db.commit()
    await get_engine().dispose()
    get_engine.cache_clear()
    get_session_factory.cache_clear()


def _client():
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1")


async def _devices(user_id):
    async with get_session_factory()() as db:
        return set((await db.execute(select(PushDevice.token).where(PushDevice.user_id == user_id))).scalars())


async def test_a_phone_is_registered_moves_with_the_account_and_is_removed(people):
    first, second, current = people
    async with _client() as client:
        assert (await client.put("/users/me/push-devices", json={"token": TOKEN_A.upper()})).status_code == 200
        assert await _devices(first) == {TOKEN_A}
        # Registering again on every start is harmless.
        assert (await client.put("/users/me/push-devices", json={"token": TOKEN_A})).status_code == 200
        assert await _devices(first) == {TOKEN_A}

        # Someone else signs in on the same phone: only they hear on it now.
        current["id"] = second
        assert (await client.put("/users/me/push-devices", json={"token": TOKEN_A})).status_code == 200
        assert await _devices(first) == set()
        assert await _devices(second) == {TOKEN_A}

        # Another account cannot remove it; its own owner can.
        current["id"] = first
        await client.delete(f"/users/me/push-devices/{TOKEN_A}")
        assert await _devices(second) == {TOKEN_A}
        current["id"] = second
        assert (await client.delete(f"/users/me/push-devices/{TOKEN_A}")).status_code == 200
        assert await _devices(second) == set()

        for bad in ("short", "z" * 64, "a" * 201):
            assert (await client.put("/users/me/push-devices", json={"token": bad})).status_code == 422


async def test_a_member_keeps_at_most_ten_phones(people):
    first, _, _ = people
    async with _client() as client:
        for i in range(12):
            assert (await client.put("/users/me/push-devices", json={"token": f"{i:064x}"})).status_code == 200
    kept = await _devices(first)
    assert len(kept) == 10
    assert f"{0:064x}" not in kept and f"{11:064x}" in kept


async def test_the_switches_are_settings(people):
    async with _client() as client:
        body = (await client.get("/users/me/settings")).json()
        assert all(body[k] is True for k in ("push_messages", "push_comments", "push_follows", "push_vehicle_reminders"))
        changed = (await client.patch("/users/me/settings", json={"push_messages": False})).json()
        assert changed["push_messages"] is False and changed["push_comments"] is True


def test_the_lock_screen_names_who_and_what_in_the_members_language():
    actor = User(full_name="דני כהן", username="dani")
    message = Notification(type="message", title="הודעה חדשה מדני", body="הסיסמה שלי היא 1234", link="/messages/x")
    assert push.alert_for(message, actor, "he") == {"body": "הודעה חדשה מדני כהן"}
    assert "1234" not in json.dumps(push.alert_for(message, actor, "en"))
    assert push.alert_for(Notification(type="comment", title="", link="/posts/1"), actor, "en") == {
        "body": "דני כהן commented on your post"
    }
    assert push.alert_for(Notification(type="follow", title=""), User(full_name="", username="dani"), "ar") == {
        "body": "بدأ dani بمتابعتك"
    }
    # Likes reach the notifications page only.
    assert push.alert_for(Notification(type="like", title=""), actor, "he") is None

    reminder = Notification(
        type="vehicle_reminder", title="ignored", body="Mazda 3", link="/vehicles/v?reminder=test&due=2027-01-31"
    )
    assert push.alert_for(reminder, None, "he") == {"body": "הטסט של Mazda 3: תוקף הרישיון עד 31.01.2027"}
    recall = Notification(type="vehicle_reminder", title="", body="Mazda 3", link="/vehicles/v?reminder=recall")
    assert push.alert_for(recall, None, "en") == {"body": "Mazda 3 has an open recall"}

    team = Notification(type="vehicle_removed", title="כרטיס הרכב הוסר", body="צוות האתר הסיר את הכרטיס.")
    assert push.alert_for(team, None, "he") == {"title": "כרטיס הרכב הוסר", "body": "צוות האתר הסיר את הכרטיס."}
    assert push.alert_for(team, None, "en") == {"body": "An update from the MotorClub team"}


class _Apple:
    """Stands in for api.push.apple.com and answers each token as told."""

    def __init__(self, answers=None):
        self.answers = answers or {}
        self.requests = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        token = request.url.path.rsplit("/", 1)[-1]
        self.requests.append((token, dict(request.headers), json.loads(request.content)))
        status, reason = self.answers.get(token, (200, ""))
        return httpx.Response(status, json={"reason": reason} if reason else None)


@pytest.fixture
def apple(monkeypatch):
    monkeypatch.setattr(push, "_provider_token", lambda: "provider-token")
    return _Apple()


async def _notify(user_id, actor_id, ntype, link="/posts/1"):
    async with get_session_factory()() as db:
        n = Notification(user_id=user_id, actor_id=actor_id, type=ntype, title="t", body="secret words", link=link)
        db.add(n)
        await db.commit()
        return n.id


async def test_pushes_reach_every_phone_the_switches_allow_and_drop_dead_tokens(people, apple):
    first, second, _ = people
    async with get_session_factory()() as db:
        db.add_all(
            [
                PushDevice(token=TOKEN_A, user_id=first),
                PushDevice(token=TOKEN_B, user_id=first),
                ProfileSettings(user_id=first, push_follows=False, language="en"),
            ]
        )
        await db.commit()
    message = await _notify(first, second, "message", link="/messages/conv-1")
    follow = await _notify(first, second, "follow")
    like = await _notify(first, second, "like")
    apple.answers[TOKEN_B] = (410, "Unregistered")

    client = httpx.AsyncClient(transport=httpx.MockTransport(apple))
    async with get_session_factory()() as db:
        result = await push.send_pushes(db, [message, follow, like], client=client)
    await client.aclose()

    assert result == {"notifications": 3, "sent": 1, "failed": 0, "removed": 1}
    assert {token for token, _, _ in apple.requests} == {TOKEN_A, TOKEN_B}
    _, headers, payload = apple.requests[0]
    assert headers["apns-topic"] == "il.co.motorclub.app" and headers["apns-push-type"] == "alert"
    assert headers["authorization"] == "bearer provider-token"
    assert headers["apns-collapse-id"] == "/messages/conv-1"
    assert payload["link"] == "/messages/conv-1"
    assert payload["aps"]["alert"] == {"body": "New message from pushb member"}
    assert "secret words" not in json.dumps(payload)
    # Apple said the second phone no longer has the app.
    assert await _devices(first) == {TOKEN_A}


async def test_a_committed_notification_is_handed_over_after_the_response(people, monkeypatch):
    first, second, current = people
    handed: list = []

    async def capture(ids):
        handed.append(ids)

    monkeypatch.setattr(push, "configured", lambda: True)
    monkeypatch.setattr(push, "_dispatch", capture)
    current["id"] = second
    async with _client() as client:
        assert (await client.post(f"/users/{first}/follow")).status_code == 200
    async with get_session_factory()() as db:
        follow_id = await db.scalar(select(Notification.id).where(Notification.user_id == first, Notification.type == "follow"))
    assert handed == [[follow_id]]

    # A request that rolls back hands nothing over.
    handed.clear()
    async with get_session_factory()() as db:
        db.add(Notification(user_id=first, actor_id=second, type="follow", title="t"))
        await db.flush()
        await db.rollback()
    async with _client() as client:
        await client.get("/users/me/settings")
    assert handed == []


async def test_without_an_apple_key_nothing_is_dispatched(people, monkeypatch):
    first, second, current = people
    called = []

    async def capture(ids):
        called.append(ids)

    monkeypatch.setattr(push, "_dispatch", capture)
    current["id"] = second
    async with _client() as client:
        assert (await client.post(f"/users/{first}/follow")).status_code == 200
    assert called == []


async def test_the_send_route_answers_only_the_internal_invocation(people):
    async with _client() as client:
        assert (await client.post("/internal/push/send")).status_code == 404


def test_the_lambda_task_carries_the_ids():
    pytest.importorskip("mangum")
    from app import handler

    seen = {}

    def fake(event, _context):
        seen.update(event)
        return {}

    original = handler._asgi
    handler._asgi = fake
    try:
        handler.handler({"motorclub_task": "push", "ids": ["1", "2"]}, None)
    finally:
        handler._asgi = original
    assert seen["rawPath"] == "/api/v1/internal/push/send"
    assert seen["motorclub_internal"] == "push" and seen["motorclub_ids"] == ["1", "2"]
