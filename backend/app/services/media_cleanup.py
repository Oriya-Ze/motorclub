"""Delete the files behind media a member removed.

Posts, products, vehicles, stories, messages and profiles point at uploaded files. Once the
row that used an upload is gone and nothing else points at the same upload, the original,
its processed copies, and any quarantined copy are deleted, and the CDN forgets them.

Call `unreferenced_media` after the rows are deleted or updated and flushed, commit, then
pass the result to `delete_media_files`. Deleting files after the commit means a failed
delete leaves an orphaned file rather than a row pointing at nothing.
"""

from __future__ import annotations

import logging
from collections.abc import Iterable

from sqlalchemy import any_, delete, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.media.keys import is_private_storage_key, is_video_storage_key, parse_storage_key, private_storage_key, public_storage_key
from app.models import (
    DirectMessage,
    Event,
    GroupMessage,
    MediaAsset,
    MediaScan,
    Post,
    Product,
    Story,
    User,
    Vehicle,
)
from app.services.media_gate import _object_exists, _quarantine_key, delete_media_object, invalidate_public_paths

logger = logging.getLogger(__name__)

_SCALAR_COLUMNS = (
    User.profile_picture_url,
    User.cover_image_url,
    Vehicle.walkaround_url,
    Vehicle.sound_url,
    GroupMessage.image_url,
    GroupMessage.video_url,
    Event.image_url,
    DirectMessage.image_url,
    DirectMessage.video_url,
    Story.media_url,
)
_ARRAY_COLUMNS = (
    User.gallery_urls,
    Vehicle.image_urls,
    Post.image_urls,
    Post.video_urls,
    Product.image_urls,
    Product.pending_image_urls,
)

_VIDEO_VARIANTS = ("1080p.mp4", "720p.mp4", "480p.mp4", "poster.webp", "thumb.webp")
_IMAGE_VARIANTS = ("display.webp", "thumb.webp")


def key_forms(storage_key: str) -> set[str]:
    """The same upload before and after promotion from the private path."""
    return {storage_key, public_storage_key(storage_key), private_storage_key(storage_key)}


def same_upload(left: str, right: str) -> bool:
    return public_storage_key(left) == public_storage_key(right)


def removed_media(before: Iterable[str | None] | None, after: Iterable[str | None] | None) -> list[str]:
    """Uploads in `before` that `after` no longer uses, treating a promoted key as the same upload."""
    kept = {public_storage_key(key) for key in (after or []) if key}
    seen: set[str] = set()
    removed: list[str] = []
    for key in before or []:
        if not key:
            continue
        public = public_storage_key(key)
        if public in kept or public in seen:
            continue
        seen.add(public)
        removed.append(key)
    return removed


async def _is_referenced(db: AsyncSession, storage_key: str) -> bool:
    forms = list(key_forms(storage_key))
    for column in _SCALAR_COLUMNS:
        found = await db.scalar(select(column).where(column.in_(forms)).limit(1))
        if found:
            return True
    for column in _ARRAY_COLUMNS:
        found = await db.scalar(select(column).where(or_(*[column.any(form) for form in forms])).limit(1))
        if found:
            return True
    return False


# Scans still waiting for a person. Decided ones stay as the record of what was decided.
OPEN_DECISIONS = ("needs_review", "pending", "error")


async def forget_open_scans(db: AsyncSession, keys: Iterable[str]) -> None:
    """Take uploads that are gone out of the staff review queue: there is nothing left to look at."""
    forms = {form for key in keys for form in key_forms(key)}
    if forms:
        await db.execute(delete(MediaScan).where(MediaScan.storage_key.in_(forms), MediaScan.decision.in_(OPEN_DECISIONS)))


async def forget_open_scans_of(db: AsyncSession, user_id) -> None:
    """The same for a whole account that is being deleted, including uploads it never published."""
    await db.execute(
        delete(MediaScan).where(MediaScan.storage_key.like(f"users/{user_id}/%"), MediaScan.decision.in_(OPEN_DECISIONS))
    )


def published_video():
    """Condition on MediaScan: some content shows this video. One that was only uploaded has nobody to see it yet."""
    key = MediaScan.storage_key
    return or_(
        *[exists().where(column == key) for column in _SCALAR_COLUMNS],
        *[exists().where(key == any_(column)) for column in _ARRAY_COLUMNS],
    )


async def unreferenced_media(db: AsyncSession, keys: Iterable[str | None]) -> list[str]:
    """Keys from `keys` that no row points at any more. Also drops their media_assets rows and open scans."""
    candidates: list[str] = []
    seen: set[str] = set()
    for key in keys:
        if not key or not key.startswith("users/"):
            continue
        public = public_storage_key(key)
        if public in seen:
            continue
        seen.add(public)
        candidates.append(key)

    await db.flush()
    orphaned: list[str] = []
    for key in candidates:
        if await _is_referenced(db, key):
            continue
        orphaned.append(key)
        try:
            asset = await db.get(MediaAsset, parse_storage_key(key).media_id)
        except Exception:
            asset = None
        if asset is not None:
            await db.delete(asset)
    await forget_open_scans(db, orphaned)
    return orphaned


def media_objects(storage_key: str) -> list[str]:
    """Every object an upload may have produced: both key forms, processed copies, quarantine."""
    try:
        parsed = parse_storage_key(storage_key)
    except Exception:
        return [storage_key]
    user_id, media_id = parsed.user_id, parsed.media_id
    public = public_storage_key(storage_key)
    objects = [public, private_storage_key(storage_key)]
    if is_video_storage_key(storage_key):
        objects += [f"users/{user_id}/videos/{media_id}/{name}" for name in _VIDEO_VARIANTS]
    else:
        objects += [f"users/{user_id}/images/{media_id}/{name}" for name in _IMAGE_VARIANTS]
    objects += [_quarantine_key(key) for key in list(objects) if not is_private_storage_key(key)]
    return list(dict.fromkeys(objects))


def delete_media_files(keys: Iterable[str]) -> list[str]:
    """Delete every object behind each upload. Returns the public paths it cleared from the CDN."""
    cleared: list[str] = []
    for key in keys:
        for obj in media_objects(key):
            try:
                if not _object_exists(obj):
                    continue
                delete_media_object(obj)
            except Exception:
                logger.exception("Could not delete media object %s", obj)
                continue
            if not is_private_storage_key(obj):
                cleared.append(f"/{obj}")
    if cleared:
        try:
            invalidate_public_paths(cleared)
        except Exception:
            logger.exception("Could not invalidate %d media paths", len(cleared))
    return cleared


async def user_media(db: AsyncSession, user_id) -> tuple[list[str], list]:
    """Every upload key a user's rows point at, and the ids of their processed uploads."""
    prefix = f"users/{user_id}/"
    keys: list[str] = []
    for column in _SCALAR_COLUMNS:
        keys += (await db.execute(select(column).where(column.like(f"{prefix}%")))).scalars().all()
    for column in _ARRAY_COLUMNS:
        rows = (
            await db.execute(select(column).where(func.array_to_string(column, ",").like(f"%{prefix}%")))
        ).scalars().all()
        keys += [key for values in rows for key in (values or []) if key and key.startswith(prefix)]
    assets = (await db.execute(select(MediaAsset.id, MediaAsset.original_key).where(MediaAsset.user_id == user_id))).all()
    # Uploads that were never published are known only from here.
    known = {public_storage_key(key) for key in keys}
    keys += [original for _, original in assets if original and public_storage_key(original) not in known]
    return list(dict.fromkeys(keys)), [media_id for media_id, _ in assets]


def delete_user_media_files(user_id, keys: Iterable[str], media_ids: Iterable) -> list[str]:
    """Delete a deleted account's uploads, including processed copies whose original is already gone."""
    cleared = delete_media_files(keys)
    extra: list[str] = []
    for media_id in media_ids:
        for name in _IMAGE_VARIANTS:
            extra.append(f"users/{user_id}/images/{media_id}/{name}")
        for name in _VIDEO_VARIANTS:
            extra.append(f"users/{user_id}/videos/{media_id}/{name}")
    for obj in extra + [_quarantine_key(key) for key in extra]:
        try:
            if not _object_exists(obj):
                continue
            delete_media_object(obj)
        except Exception:
            logger.exception("Could not delete media object %s", obj)
            continue
        if not is_private_storage_key(obj):
            cleared.append(f"/{obj}")
    if cleared:
        try:
            invalidate_public_paths(cleared)
        except Exception:
            logger.exception("Could not invalidate %d media paths", len(cleared))
    return cleared


async def media_references(db: AsyncSession, storage_key: str) -> list[dict]:
    """Where an upload is used, for the admin queue: [{"type": "post", "id": "..."}, ...]."""
    forms = list(key_forms(storage_key))
    refs: list[dict] = []
    arrays = (
        (Post.id, Post.image_urls, "post"),
        (Post.id, Post.video_urls, "post"),
        (Product.id, Product.image_urls, "product"),
        (Product.id, Product.pending_image_urls, "product"),
        (Vehicle.id, Vehicle.image_urls, "vehicle"),
        (User.id, User.gallery_urls, "profile"),
    )
    scalars = (
        (Story.id, Story.media_url, "story"),
        (User.id, User.profile_picture_url, "profile"),
        (User.id, User.cover_image_url, "profile"),
        (Vehicle.id, Vehicle.walkaround_url, "vehicle"),
        (Vehicle.id, Vehicle.sound_url, "vehicle"),
        (Event.id, Event.image_url, "event"),
        (DirectMessage.conversation_id, DirectMessage.image_url, "message"),
        (DirectMessage.conversation_id, DirectMessage.video_url, "message"),
        (GroupMessage.group_id, GroupMessage.image_url, "group"),
        (GroupMessage.group_id, GroupMessage.video_url, "group"),
    )
    for id_column, column, kind in arrays:
        rows = (await db.execute(select(id_column).where(or_(*[column.any(form) for form in forms])).limit(5))).scalars().all()
        refs += [{"type": kind, "id": str(row)} for row in rows]
    for id_column, column, kind in scalars:
        rows = (await db.execute(select(id_column).where(column.in_(forms)).limit(5))).scalars().all()
        refs += [{"type": kind, "id": str(row)} for row in rows]
    unique: dict[tuple[str, str], dict] = {(ref["type"], ref["id"]): ref for ref in refs}
    return list(unique.values())
