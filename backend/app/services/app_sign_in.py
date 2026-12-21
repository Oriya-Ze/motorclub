"""Hands a sign-in from the system browser to the iPhone app.

The app signs people in on the website, in the sheet iOS keeps for that, because Google refuses to run inside an app's
own web view and the captcha needs a real site address. The way back is a link, which must not carry the session
itself. So the site trades it for a code that works once, for two minutes, and only together with a secret that never
left the app (PKCE). The tokens wait encrypted under the code, of which only a hash is stored: the database alone
cannot open them.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import uuid
from datetime import UTC, datetime, timedelta

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AppSignInCode

CODE_TTL = timedelta(minutes=2)


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def _key(code: str) -> bytes:
    return hmac.new(code.encode(), b"motorclub-app-sign-in-v1", hashlib.sha256).digest()


def challenge_for(verifier: str) -> str:
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


async def create_code(
    db: AsyncSession, user_id: uuid.UUID, *, challenge: str, access_token: str, refresh_token: str
) -> str:
    code = secrets.token_urlsafe(32)
    nonce = os.urandom(12)
    tokens = json.dumps({"access_token": access_token, "refresh_token": refresh_token}).encode()
    sealed = base64.b64encode(nonce + AESGCM(_key(code)).encrypt(nonce, tokens, None)).decode()
    now = datetime.now(UTC)
    await db.execute(delete(AppSignInCode).where(AppSignInCode.expires_at < now))
    db.add(
        AppSignInCode(
            code_hash=_hash(code), user_id=user_id, challenge=challenge, sealed_tokens=sealed, expires_at=now + CODE_TTL
        )
    )
    await db.commit()
    return code


async def redeem_code(db: AsyncSession, code: str, verifier: str) -> tuple[uuid.UUID, dict] | None:
    """The member and the tokens, or None. Any attempt uses the code up, also one with the wrong secret."""
    row = (
        await db.execute(
            delete(AppSignInCode)
            .where(AppSignInCode.code_hash == _hash(code))
            .returning(
                AppSignInCode.user_id, AppSignInCode.challenge, AppSignInCode.sealed_tokens, AppSignInCode.expires_at
            )
        )
    ).one_or_none()
    await db.commit()
    if row is None or row.expires_at < datetime.now(UTC):
        return None
    if not hmac.compare_digest(row.challenge, challenge_for(verifier)):
        return None
    blob = base64.b64decode(row.sealed_tokens)
    return row.user_id, json.loads(AESGCM(_key(code)).decrypt(blob[:12], blob[12:], None))
