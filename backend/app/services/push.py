"""Pushes to the iPhone app, sent straight to Apple (APNs), with no other service in between.

A notification that a phone should hear about is noticed when it is written to the database and sent only after the
transaction commits, so a rolled-back request pushes nothing. Sending must not slow the request that caused it: in
Lambda the ids go to an asynchronous invocation of the same function (handler.py, task "push"); elsewhere they are sent
right after the response.

The lock screen says who and what, never what was written: a message push names the sender, not the message.
The notifications page inside the app still lists everything; the member's switches only decide what reaches the phone.
"""

from __future__ import annotations

import asyncio
import contextvars
import json
import logging
import os
import time
import uuid
from datetime import date
from urllib.parse import parse_qs, urlparse

import httpx
from sqlalchemy import delete, event, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app import config as app_config
from app.models import Notification, ProfileSettings, PushDevice, User

logger = logging.getLogger(__name__)

# Which switch in ProfileSettings lets each kind through.
SWITCHES = {
    "message": "push_messages",
    "comment": "push_comments",
    "comment_reply": "push_comments",
    "mention": "push_comments",
    "follow": "push_follows",
    "follow_request": "push_follows",
    "follow_accepted": "push_follows",
    "vehicle_reminder": "push_vehicle_reminders",
}
# What the club's staff decided about the member's own account or content. Rare, so always sent.
FROM_THE_TEAM = {"business_upgrade_approved", "business_upgrade_rejected", "product_review", "moderation", "vehicle_removed"}
# A new report, to the team: the terms promise to act on it within 24 hours. Worded in Hebrew, like the console.
FROM_THE_TEAM |= {"report_new"}
PUSHED = set(SWITCHES) | FROM_THE_TEAM

# The same words as the notifications page (frontend/src/i18n), so the phone and the app agree.
TEXTS = {
    "he": {
        "message": "הודעה חדשה מ{name}",
        "comment": "{name} הגיב/ה לפוסט שלך",
        "comment_reply": "{name} השיב/ה לתגובה שלך",
        "mention": "{name} תייג/ה אותך בתגובה",
        "follow": "{name} התחיל/ה לעקוב אחריך",
        "follow_request": "{name} רוצה לעקוב אחריך",
        "follow_accepted": "{name} אישר/ה את בקשת המעקב",
        "test": "הטסט של {name}: תוקף הרישיון עד {date}",
        "insurance_mandatory": "ביטוח החובה של {name} מתחדש ב־{date}",
        "insurance_comprehensive": "הביטוח של {name} מתחדש ב־{date}",
        "recall": "ל{name} יש ריקול פתוח",
        "team": "עדכון מצוות MotorClub",
    },
    "en": {
        "message": "New message from {name}",
        "comment": "{name} commented on your post",
        "comment_reply": "{name} replied to your comment",
        "mention": "{name} tagged you in a comment",
        "follow": "{name} started following you",
        "follow_request": "{name} wants to follow you",
        "follow_accepted": "{name} accepted your follow request",
        "test": "{name}: vehicle licence (test) valid until {date}",
        "insurance_mandatory": "Compulsory insurance for {name} renews on {date}",
        "insurance_comprehensive": "Insurance for {name} renews on {date}",
        "recall": "{name} has an open recall",
        "team": "An update from the MotorClub team",
    },
    "ar": {
        "message": "رسالة جديدة من {name}",
        "comment": "علّق {name} على منشورك",
        "comment_reply": "{name} ردّ على تعليقك",
        "mention": "{name} أشار إليك في تعليق",
        "follow": "بدأ {name} بمتابعتك",
        "follow_request": "يريد {name} متابعتك",
        "follow_accepted": "قبل {name} طلب متابعتك",
        "test": "فحص {name}: الرخصة سارية حتى {date}",
        "insurance_mandatory": "التأمين الإلزامي لـ{name} يتجدد في {date}",
        "insurance_comprehensive": "تأمين {name} يتجدد في {date}",
        "recall": "لـ{name} استدعاء مفتوح",
        "team": "تحديث من فريق MotorClub",
    },
}

# Apple's answers that mean the token will never work again (the app was deleted, or the token is not ours).
DEAD_TOKEN_REASONS = {"BadDeviceToken", "Unregistered", "DeviceTokenNotForTopic"}
MAX_PER_SEND = 200


def alert_for(n: Notification, actor: User | None, language: str) -> dict | None:
    """The lock-screen text in the member's language, or None if this kind is not pushed."""
    words = TEXTS.get(language) or TEXTS["he"]
    if n.type in FROM_THE_TEAM:
        # The staff's own wording is Hebrew; in other languages only say that there is an update.
        if language == "he" or language not in TEXTS:
            return {"title": n.title, "body": n.body} if n.body else {"body": n.title}
        return {"body": words["team"]}
    if n.type == "vehicle_reminder":
        query = parse_qs(urlparse(n.link or "").query)
        kind = (query.get("reminder") or [""])[0]
        if kind not in words:
            return {"body": n.title}
        due = (query.get("due") or [""])[0]
        try:
            shown = date.fromisoformat(due).strftime("%d.%m.%Y") if due else ""
        except ValueError:
            shown = due
        return {"body": words[kind].format(name=n.body or "", date=shown)}
    if n.type not in SWITCHES:
        return None
    name = (actor.full_name or actor.username) if actor else "MotorClub"
    return {"body": words[n.type].format(name=name)}


# ---------------------------------------------------------------------------------------------------------------------
# Noticing notifications as they are written, and handing them over after the commit.

_pending: contextvars.ContextVar[list[uuid.UUID] | None] = contextvars.ContextVar("push_pending", default=None)


@event.listens_for(Session, "after_flush")
def _noticed(session: Session, _flush_context) -> None:
    ids = [obj.id for obj in session.new if isinstance(obj, Notification) and obj.type in PUSHED]
    if ids:
        session.info.setdefault("push_ids", []).extend(ids)


@event.listens_for(Session, "after_commit")
def _committed(session: Session) -> None:
    ids = session.info.pop("push_ids", None)
    target = _pending.get()
    if ids and target is not None:
        target.extend(ids)


@event.listens_for(Session, "after_rollback")
def _rolled_back(session: Session) -> None:
    session.info.pop("push_ids", None)


def configured() -> bool:
    s = app_config.settings
    return bool(s.apns_secret_arn or (s.apns_key_id and s.apns_team_id and s.apns_private_key))


class PushAfterResponse:
    """ASGI middleware: whatever notifications a request committed are sent once it has answered."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        ids: list[uuid.UUID] = []
        token = _pending.set(ids)
        try:
            await self.app(scope, receive, send)
        finally:
            _pending.reset(token)
            if ids and configured():
                await _dispatch(list(dict.fromkeys(ids)))


async def _dispatch(ids: list[uuid.UUID]) -> None:
    try:
        function = os.getenv("AWS_LAMBDA_FUNCTION_NAME")
        if function:
            await asyncio.to_thread(_invoke_self, function, [str(i) for i in ids])
        else:
            from app.database import get_session_factory

            async with get_session_factory()() as db:
                await send_pushes(db, ids)
    except Exception:
        # A push that could not go out must never turn a request that succeeded into an error.
        logger.exception("push dispatch failed for %d notifications", len(ids))


def _invoke_self(function: str, ids: list[str]) -> None:
    import boto3

    boto3.client("lambda", region_name=app_config.settings.aws_region).invoke(
        FunctionName=function,
        InvocationType="Event",
        Payload=json.dumps({"motorclub_task": "push", "ids": ids}).encode(),
    )


# ---------------------------------------------------------------------------------------------------------------------
# Apple.

_credentials: dict | None = None
_jwt: tuple[str, float] | None = None


def _load_credentials() -> dict:
    global _credentials
    if _credentials:
        return _credentials
    s = app_config.settings
    if s.apns_secret_arn:
        import boto3

        raw = boto3.client("secretsmanager", region_name=s.aws_region).get_secret_value(SecretId=s.apns_secret_arn)
        found = json.loads(raw["SecretString"])
    else:
        found = {"key_id": s.apns_key_id, "team_id": s.apns_team_id, "private_key": s.apns_private_key}
    if not all(found.get(k) for k in ("key_id", "team_id", "private_key")):
        raise RuntimeError("APNs key is incomplete")
    _credentials = found
    return found


def _provider_token() -> str:
    """Apple accepts one token for up to an hour and refuses new ones more often than every 20 minutes."""
    global _jwt
    now = time.time()
    if _jwt and now - _jwt[1] < 40 * 60:
        return _jwt[0]
    from jose import jwt

    c = _load_credentials()
    token = jwt.encode(
        {"iss": c["team_id"], "iat": int(now)}, c["private_key"], algorithm="ES256", headers={"kid": c["key_id"]}
    )
    _jwt = (token, now)
    return token


async def _post(client: httpx.AsyncClient, token: str, n: Notification, alert: dict) -> tuple[int, str]:
    headers = {
        "authorization": f"bearer {_provider_token()}",
        "apns-topic": app_config.settings.apns_topic,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "apns-expiration": str(int(time.time()) + 3 * 24 * 3600),
    }
    if n.type == "message" and n.link:
        # A newer push about the same conversation replaces the older one on the lock screen.
        headers["apns-collapse-id"] = n.link[:64]
    payload = {"aps": {"alert": alert, "sound": "default", "thread-id": n.type}, "link": n.link or "/notifications"}
    response = await client.post(f"https://{app_config.settings.apns_host}/3/device/{token}", json=payload, headers=headers)
    reason = ""
    if response.status_code != 200:
        try:
            reason = response.json().get("reason", "")
        except ValueError:
            reason = ""
    return response.status_code, reason


def _client() -> httpx.AsyncClient:
    return httpx.AsyncClient(http2=True, timeout=httpx.Timeout(10.0, connect=5.0))


async def send_pushes(db: AsyncSession, ids: list[uuid.UUID], client: httpx.AsyncClient | None = None) -> dict:
    """Sends what each notification's owner lets through to every phone of theirs. Drops tokens Apple says are dead."""
    ids = ids[:MAX_PER_SEND]
    rows = (
        await db.execute(
            select(Notification, ProfileSettings, User)
            .outerjoin(ProfileSettings, ProfileSettings.user_id == Notification.user_id)
            .outerjoin(User, User.id == Notification.actor_id)
            .where(Notification.id.in_(ids))
        )
    ).all()
    outgoing: list[tuple[Notification, dict]] = []
    for n, prefs, actor in rows:
        switch = SWITCHES.get(n.type)
        if switch and prefs is not None and not getattr(prefs, switch):
            continue
        alert = alert_for(n, actor, prefs.language if prefs else "he")
        if alert:
            outgoing.append((n, alert))
    owners = {n.user_id for n, _ in outgoing}
    devices: dict[uuid.UUID, list[str]] = {}
    if owners:
        for d in (await db.execute(select(PushDevice).where(PushDevice.user_id.in_(owners)))).scalars():
            devices.setdefault(d.user_id, []).append(d.token)
    jobs = [(token, n, alert) for n, alert in outgoing for token in devices.get(n.user_id, [])]
    result = {"notifications": len(rows), "sent": 0, "failed": 0, "removed": 0}
    if not jobs:
        return result
    own_client = client is None
    client = client or _client()
    try:
        answers = await asyncio.gather(*(_post(client, token, n, alert) for token, n, alert in jobs), return_exceptions=True)
    finally:
        if own_client:
            await client.aclose()
    dead: set[str] = set()
    for (token, n, _alert), answer in zip(jobs, answers):
        if isinstance(answer, BaseException):
            result["failed"] += 1
            logger.warning("push for %s failed: %s", n.type, type(answer).__name__)
            continue
        status, reason = answer
        if status == 200:
            result["sent"] += 1
        elif status == 410 or reason in DEAD_TOKEN_REASONS:
            dead.add(token)
        else:
            result["failed"] += 1
            logger.warning("push for %s refused by Apple: %s %s", n.type, status, reason)
    if dead:
        await db.execute(delete(PushDevice).where(PushDevice.token.in_(dead)))
        await db.commit()
        result["removed"] = len(dead)
    logger.info("pushes %s", result)
    return result
