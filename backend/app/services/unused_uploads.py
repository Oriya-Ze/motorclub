"""Delete uploads that never became content.

A file is stored the moment a member picks it, before anything is published. If nothing uses it two days later it is
deleted, unless it sits in a draft. Drafts live on the member's device, so the app reports the uploads they hold each
time a draft is saved and each time the app opens, and every report keeps them for another 30 days.

EventBridge sends {"motorclub_task": "unused_uploads"} every hour (motorclub-infra → app/handler.py). With
"dry_run": true the run only reports what it would delete.
"""

from __future__ import annotations

import time
import uuid
from collections import defaultdict
from collections.abc import Iterable
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException
from sqlalchemy import String, Text, and_, case, cast, delete, func, select, update
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.ext.asyncio import AsyncSession

from app import config as app_config
from app.database import Base
from app.logging_config import get_logger
from app.media.keys import parse_storage_key, public_storage_key
from app.media.video_assets import VARIANT_720
from app.models import MediaAsset, MediaScan, ModerationAction
from app.services.media_cleanup import OPEN_DECISIONS, delete_media_files

logger = get_logger(__name__)

UNUSED_AFTER = timedelta(days=2)
DRAFT_KEPT_FOR = timedelta(days=30)
# The app has reported drafts since 2026-12-21, and a copy cached on a phone may take a few days to update. An unused
# upload from before this date may be in a draft nobody reported, so it gets the full 30 days from here.
DRAFTS_KNOWN_FROM = datetime(2026, 12, 28, tzinfo=UTC)
# Each upload is looked at for this long after its time is up. Whatever is in use by then is content, and the code
# that deletes content also deletes its files.
CHECKED_FOR = timedelta(days=14)
# The Lambda stops at 30 seconds; what is left waits for the next hour.
JOB_BUDGET_SECONDS = 15.0

# A media id inside a storage key: users/{user}/posts/{id}.mov or users/{user}/videos/{id}/720p.mp4
_ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_ID_IN_KEY = f"({_ID})[./]"
_ID_OF_UPLOAD = f"({_ID})[.][a-z0-9]+$"
# These describe uploads; being listed here does not mean an upload is used.
_ABOUT_UPLOADS = {MediaAsset.__tablename__, MediaScan.__tablename__}


def _uses_s3() -> bool:
    # Only S3 uploads have a media_assets row each; local development stores some files without one.
    return app_config.settings.media_storage_provider == "s3"


def _media_ids(keys: Iterable[str]) -> dict[str, uuid.UUID]:
    ids: dict[str, uuid.UUID] = {}
    for key in keys:
        if not key.startswith("users/"):
            continue
        try:
            ids[key] = parse_storage_key(key).media_id
        except Exception:
            continue
    return ids


async def keep_for_draft(db: AsyncSession, user_id: uuid.UUID, keys: Iterable[str]) -> list[str]:
    """Keep these uploads of the member for another 30 days. Returns the ones that are no longer stored."""
    ids = _media_ids(keys)
    if not ids:
        return []
    kept = (
        await db.execute(
            update(MediaAsset)
            .where(MediaAsset.id.in_(ids.values()), MediaAsset.user_id == user_id)
            # updated_at says when processing last moved, so it stays as it was.
            .values(draft_until=datetime.now(UTC) + DRAFT_KEPT_FOR, updated_at=MediaAsset.updated_at)
            .returning(MediaAsset.id)
            .execution_options(synchronize_session=False)
        )
    ).scalars().all()
    return [key for key, media_id in ids.items() if media_id not in set(kept)] if _uses_s3() else []


async def require_stored(db: AsyncSession, keys: Iterable[str | None], already: Iterable[str | None] = ()) -> None:
    """Refuse to publish an upload that was deleted meanwhile. `already`: what this content has used until now."""
    if not _uses_s3():
        return
    before = {public_storage_key(key) for key in already if key}
    ids = _media_ids(key for key in keys if key and public_storage_key(key) not in before)
    if not ids:
        return
    stored = set((await db.execute(select(MediaAsset.id).where(MediaAsset.id.in_(ids.values())))).scalars().all())
    if set(ids.values()) - stored:
        raise HTTPException(status_code=409, detail="upload_expired")


async def _ids_in_use(db: AsyncSession, media_ids: list[uuid.UUID]) -> set[uuid.UUID]:
    """Which uploads are mentioned anywhere in the database. Every text column of every table is searched, so a new
    place that stores media is covered without listing it here."""
    wanted = [str(media_id) for media_id in media_ids]
    used: set[uuid.UUID] = set()
    for table in Base.metadata.sorted_tables:
        if table.name in _ABOUT_UPLOADS:
            continue
        columns = [cast(column, Text) for column in table.columns if isinstance(column.type, (String, ARRAY, JSONB))]
        if not columns:
            continue
        found = select(
            func.regexp_matches(func.concat_ws(" ", *columns), _ID_IN_KEY, "g", type_=ARRAY(Text)).label("id")
        ).select_from(table).subquery()
        rows = await db.execute(select(found.c.id[1]).where(found.c.id[1].in_(wanted)).distinct())
        used.update(uuid.UUID(value) for value in rows.scalars().all())
    return used


async def _scans_of(db: AsyncSession, media_ids: list[uuid.UUID]) -> dict[uuid.UUID, list[MediaScan]]:
    media_id = func.substring(MediaScan.storage_key, _ID_OF_UPLOAD)
    rows = await db.execute(select(media_id, MediaScan).where(media_id.in_([str(value) for value in media_ids])))
    scans: dict[uuid.UUID, list[MediaScan]] = defaultdict(list)
    for value, scan in rows.all():
        scans[uuid.UUID(value)].append(scan)
    return scans


def _is_video(asset: MediaAsset) -> bool:
    return VARIANT_720 in (asset.variants or {}) or (asset.original_key or "").lower().endswith((".mp4", ".mov", ".webm"))


def _key_of(asset: MediaAsset) -> str:
    # Processing clears original_key once it deleted the file itself; the extension then only says which kind it was.
    return asset.original_key or f"users/{asset.user_id}/{asset.purpose}/{asset.id}{'.mp4' if _is_video(asset) else '.webp'}"


async def unused_uploads(db: AsyncSession, now: datetime) -> list[tuple[MediaAsset, list[MediaScan]]]:
    """Uploads whose time is up and that nothing uses, oldest first, each with the scans made of it."""
    time_is_up = func.greatest(
        MediaAsset.created_at + UNUSED_AFTER,
        case(
            (MediaAsset.draft_until.is_not(None), MediaAsset.draft_until),
            (MediaAsset.created_at < DRAFTS_KNOWN_FROM, DRAFTS_KNOWN_FROM + DRAFT_KEPT_FOR),
            else_=MediaAsset.created_at,
        ),
    )
    due = (
        await db.execute(
            select(MediaAsset)
            .where(and_(time_is_up < now, time_is_up > now - CHECKED_FOR))
            .order_by(MediaAsset.created_at)
        )
    ).scalars().all()
    if not due:
        return []
    used = await _ids_in_use(db, [asset.id for asset in due])
    unused = [asset for asset in due if asset.id not in used]
    if not unused:
        return []
    scans = await _scans_of(db, [asset.id for asset in unused])
    scan_ids = [str(scan.id) for rows in scans.values() for scan in rows]
    by_staff = set(
        (
            await db.execute(
                select(ModerationAction.target_id).where(
                    ModerationAction.target_type == "media", ModerationAction.target_id.in_(scan_ids)
                )
            )
        ).scalars().all()
    )

    def _stays(asset: MediaAsset) -> bool:
        for scan in scans[asset.id]:
            # Taken down by the team: the quarantined copy is the record of what was removed.
            if scan.decision == "rejected" and str(scan.id) in by_staff:
                return True
            # A photo the team still has to decide about.
            if not _is_video(asset) and scan.decision in OPEN_DECISIONS:
                return True
        return False

    return [(asset, scans[asset.id]) for asset in unused if not _stays(asset)]


async def clean_unused_uploads(db: AsyncSession, *, dry_run: bool = False) -> dict:
    started = time.monotonic()
    found = await unused_uploads(db, datetime.now(UTC))
    uploads = [
        {"id": str(asset.id), "purpose": asset.purpose, "created_at": asset.created_at.isoformat()} for asset, _ in found
    ]
    if dry_run:
        return {"dry_run": True, "unused": len(found), "uploads": uploads}
    work = [(asset.id, _key_of(asset), [scan.id for scan in scans if scan.decision in OPEN_DECISIONS]) for asset, scans in found]
    deleted = 0
    for media_id, key, open_scans in work:
        if time.monotonic() - started > JOB_BUDGET_SECONDS:
            break
        # The row goes first: from here on, publishing the upload is refused instead of showing a missing file.
        await db.execute(delete(MediaAsset).where(MediaAsset.id == media_id))
        if open_scans:
            await db.execute(delete(MediaScan).where(MediaScan.id.in_(open_scans)))
        await db.commit()
        delete_media_files([key])
        deleted += 1
    if deleted:
        logger.info("Deleted %d unused uploads, %d left for the next run", deleted, len(work) - deleted)
    return {"dry_run": False, "unused": len(found), "deleted": deleted}
