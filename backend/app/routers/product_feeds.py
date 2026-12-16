"""Synced shops: the admin console's controls (system admins only), and the hourly run (see app/services/product_feeds.py)."""

import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import require_admin
from app.models import ModerationAction, ProductFeed, User
from app.services import product_feeds

admin_router = APIRouter(prefix="/admin/feeds", tags=["admin"])
internal_router = APIRouter(prefix="/internal", include_in_schema=False)

INTERNAL_TASK = "feed_sync"


class ConnectBody(BaseModel):
    source: str
    username: str


class EnabledBody(BaseModel):
    enabled: bool


class DisconnectBody(BaseModel):
    confirm: str


def _log(db: AsyncSession, admin: User, action: str, feed_id: uuid.UUID, reason: str | None = None) -> None:
    db.add(ModerationAction(actor_id=admin.id, action=action, target_type="feed", target_id=str(feed_id), reason=reason))


async def _feed(db: AsyncSession, feed_id: uuid.UUID) -> ProductFeed:
    feed = await db.get(ProductFeed, feed_id)
    if feed is None:
        raise HTTPException(status_code=404, detail="feed_not_found")
    return feed


@admin_router.get("")
async def list_feeds(db: AsyncSession = Depends(get_db), _admin: User = Depends(require_admin)):
    feeds = (await db.execute(select(ProductFeed).order_by(ProductFeed.created_at))).scalars().all()
    connected = {feed.source for feed in feeds}
    return {
        "feeds": [await product_feeds.feed_status(db, feed) for feed in feeds],
        "sources": [
            {"key": source.key, "label": source.label}
            for source in product_feeds.SOURCES.values()
            if source.key not in connected
        ],
    }


@admin_router.post("")
async def connect_feed(body: ConnectBody, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)):
    if body.source not in product_feeds.SOURCES:
        raise HTTPException(status_code=400, detail="feed_unknown_source")
    username = body.username.strip().lstrip("@")
    owner = await db.scalar(select(User).where(func.lower(User.username) == username.lower()))
    if owner is None or not owner.is_active or owner.account_type != "business" or owner.is_bot:
        raise HTTPException(status_code=400, detail="feed_business_not_found")
    if await db.scalar(select(ProductFeed.id).where(ProductFeed.source == body.source)):
        raise HTTPException(status_code=409, detail="feed_already_connected")
    # Off until an admin turns it on.
    feed = ProductFeed(id=uuid.uuid4(), source=body.source, business_id=owner.id, enabled=False)
    db.add(feed)
    _log(db, admin, "feed_connect", feed.id, f"{body.source} → @{owner.username}")
    await db.commit()
    return await product_feeds.feed_status(db, feed)


@admin_router.patch("/{feed_id}")
async def set_enabled(
    feed_id: uuid.UUID, body: EnabledBody, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)
):
    feed = await _feed(db, feed_id)
    feed.enabled = body.enabled
    _log(db, admin, "feed_enable" if body.enabled else "feed_pause", feed.id, feed.source)
    await db.commit()
    return await product_feeds.feed_status(db, feed)


@admin_router.post("/{feed_id}/sync")
async def sync_now(feed_id: uuid.UUID, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)):
    feed = await _feed(db, feed_id)
    _log(db, admin, "feed_sync", feed.id, feed.source)
    await db.commit()
    try:
        summary = await product_feeds.run_feed(db, feed_id)
    except product_feeds.Busy as exc:
        raise HTTPException(status_code=409, detail="feed_busy") from exc
    return {"summary": summary, "feed": await product_feeds.feed_status(db, await _feed(db, feed_id))}


@admin_router.delete("/{feed_id}")
async def disconnect_feed(
    feed_id: uuid.UUID, body: DisconnectBody, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)
):
    from app.services.media_cleanup import delete_media_files

    feed = await _feed(db, feed_id)
    owner = await db.get(User, feed.business_id)
    expected = owner.username if owner else feed.source
    if body.confirm.strip().lstrip("@").lower() != expected.lower():
        raise HTTPException(status_code=400, detail="feed_disconnect_confirmation")
    # A run in progress would keep writing products: wait for it to finish.
    if not await product_feeds.acquire_lock(db, feed_id, product_feeds.now_utc()):
        raise HTTPException(status_code=409, detail="feed_busy")
    feed = await _feed(db, feed_id)
    removed = await product_feeds.disconnect(db, feed)
    _log(db, admin, "feed_disconnect", feed_id, f"{feed.source}: {removed['products']} products deleted")
    await db.commit()
    delete_media_files(removed.pop("_media"))
    return removed


@internal_router.post("/feeds/sync")
async def scheduled_sync(request: Request, db: AsyncSession = Depends(get_db)):
    """Only the scheduled Lambda invocation reaches this: handler.py turns an EventBridge event into this request and
    marks the event with a top-level key that an API Gateway request can never carry."""
    event = request.scope.get("aws.event") or {}
    if not isinstance(event, dict) or event.get("motorclub_internal") != INTERNAL_TASK:
        raise HTTPException(status_code=404, detail="Not Found")
    feed_ids = list((await db.execute(select(ProductFeed.id).where(ProductFeed.enabled.is_(True)))).scalars())
    results = {}
    for feed_id in feed_ids:
        try:
            results[str(feed_id)] = await product_feeds.run_feed(db, feed_id)
        except product_feeds.Busy:
            results[str(feed_id)] = {"skipped": "busy"}
    return results
