"""Phones that receive pushes (app/services/push.py)."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import get_user_model
from app.models import PushDevice, User
from app.schemas import PushDeviceRequest
from app.services import push

router = APIRouter(prefix="/users/me/push-devices", tags=["push"])
internal_router = APIRouter(prefix="/internal", include_in_schema=False)

INTERNAL_TASK = "push"
# More phones than anyone uses; the oldest goes first.
MAX_DEVICES = 10


@router.put("")
async def register_device(body: PushDeviceRequest, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    """The app calls this when the member allows notifications, and on every start, since Apple may change the token."""
    token = body.token.lower()
    device = await db.get(PushDevice, token)
    if device is None:
        db.add(PushDevice(token=token, user_id=user.id, platform=body.platform))
    else:
        # The same phone, now signed in to this account: the previous account no longer hears on it.
        device.user_id = user.id
        device.seen_at = datetime.now(UTC)
    await db.flush()
    count = await db.scalar(select(func.count()).select_from(PushDevice).where(PushDevice.user_id == user.id))
    if count and count > MAX_DEVICES:
        oldest = (
            await db.execute(
                select(PushDevice.token)
                .where(PushDevice.user_id == user.id)
                .order_by(PushDevice.seen_at)
                .limit(count - MAX_DEVICES)
            )
        ).scalars().all()
        await db.execute(delete(PushDevice).where(PushDevice.token.in_(oldest)))
    await db.commit()
    return {"registered": True}


@router.delete("/{token}")
async def remove_device(token: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    """Signing out of the app: this phone stops hearing about the account."""
    await db.execute(delete(PushDevice).where(PushDevice.token == token.lower(), PushDevice.user_id == user.id))
    await db.commit()
    return {"removed": True}


@internal_router.post("/push/send")
async def send(request: Request, db: AsyncSession = Depends(get_db)):
    """Only the asynchronous invocation from PushAfterResponse reaches this (see app/handler.py)."""
    event = request.scope.get("aws.event") or {}
    if not isinstance(event, dict) or event.get("motorclub_internal") != INTERNAL_TASK:
        raise HTTPException(status_code=404, detail="Not Found")
    ids = []
    for raw in event.get("motorclub_ids") or []:
        try:
            ids.append(uuid.UUID(str(raw)))
        except ValueError:
            continue
    return await push.send_pushes(db, ids)
