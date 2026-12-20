"""Uploads nobody published: they stay out of the staff queue, go after two days unless a draft holds them, and
anything that is in use anywhere stays."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, update

from app.database import get_session_factory
from app.main import app
from app.media.keys import media_id_from_storage_key, private_storage_key
from app.models import BotItem, MediaAsset, MediaScan, ModerationAction, Post, User, Vehicle
from app.services import unused_uploads as uploads
from app.services.media_gate import _object_exists, write_local_bytes
from tests.test_content_deletion import _add, _client_as, _drop_users, _local_env, _person
from tests.test_processed_media import _scan, _story, _video

# Late enough that drafts are reported by every copy of the app.
NOW = datetime(2027, 3, 1, 12, tzinfo=UTC)


@pytest.fixture
def clock(monkeypatch):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return NOW

    monkeypatch.setattr(uploads, "datetime", Clock)


def _upload(owner: User, *, days: float, purpose: str = "post", **extra) -> tuple[str, MediaAsset]:
    key, asset = _video(owner, purpose)
    asset.created_at = NOW - timedelta(days=days)
    for name, value in extra.items():
        setattr(asset, name, value)
    return key, asset


async def _run(**options) -> dict:
    async with get_session_factory()() as db:
        return await uploads.clean_unused_uploads(db, **options)


async def _stored(*keys: str) -> list[bool]:
    async with get_session_factory()() as db:
        return [await db.get(MediaAsset, media_id_from_storage_key(key)) is not None for key in keys]


async def _age(key: str, when: datetime) -> None:
    async with get_session_factory()() as db:
        await db.execute(update(MediaAsset).where(MediaAsset.id == media_id_from_storage_key(key)).values(created_at=when))
        await db.commit()


@pytest.mark.asyncio
async def test_an_unpublished_video_is_deleted_after_two_days(tmp_path, monkeypatch, clock):
    _local_env(tmp_path, monkeypatch)
    owner = _person("u")
    old, old_asset = _upload(owner, days=2.1)
    fresh, fresh_asset = _upload(owner, days=1.9)
    failed, failed_asset = _upload(owner, days=3, status="failed", variants=None)
    failed_asset.original_key = failed
    await _add(owner, old_asset, fresh_asset, failed_asset, _scan(old), _scan(fresh), _scan(failed))
    files = [*old_asset.variants.values(), private_storage_key(failed)]
    for path in [*files, *fresh_asset.variants.values()]:
        write_local_bytes(path, b"x")
    try:
        plan = await _run(dry_run=True)
        assert plan["unused"] == 2 and {item["id"] for item in plan["uploads"]} == {str(old_asset.id), str(failed_asset.id)}
        assert all(_object_exists(path) for path in files), "a dry run deletes nothing"

        assert (await _run())["deleted"] == 2
        assert await _stored(old, fresh, failed) == [False, True, False]
        assert not any(_object_exists(path) for path in files)
        assert all(_object_exists(path) for path in fresh_asset.variants.values())
        async with get_session_factory()() as db:
            left = (await db.execute(select(MediaScan.storage_key).where(MediaScan.storage_key.like(f"users/{owner.id}/%")))).scalars().all()
        assert left == [fresh]
        assert (await _run()) == {"dry_run": False, "unused": 0, "deleted": 0}
    finally:
        await _drop_users(owner)


@pytest.mark.asyncio
async def test_what_is_in_use_anywhere_stays(tmp_path, monkeypatch, clock):
    _local_env(tmp_path, monkeypatch)
    owner, bot = _person("u"), _person("b", is_bot=True)
    made = {name: _upload(owner, days=5) for name in ("post", "held", "story", "clip", "copy", "bot", "unused")}
    key = {name: value[0] for name, value in made.items()}
    media_id = {name: value[1].id for name, value in made.items()}
    await _add(
        owner,
        bot,
        *[asset for _, asset in made.values()],
        Post(user_id=owner.id, video_urls=[key["post"]], moderation_status="published"),
        # A held post still keeps the private form of its files.
        Post(user_id=owner.id, image_urls=[private_storage_key(key["held"])], moderation_status="rejected"),
        _story(owner, key["story"], minutes_ago=5),
        Vehicle(user_id=owner.id, make="הדגמה", model="א", walkaround_url=key["clip"]),
        # Known only by its processed copy.
        Vehicle(user_id=owner.id, make="הדגמה", model="ב", sound_url=f"users/{owner.id}/videos/{media_id['copy']}/720p.mp4"),
        # A bot's photos wait in its queue until the post goes out.
        BotItem(item_key=f"t-{uuid.uuid4().hex[:8]}", kind="post", position=0, text="x", bot_user_id=bot.id, image_keys={"a.jpg": key["bot"]}),
    )
    try:
        plan = await _run(dry_run=True)
        assert [item["id"] for item in plan["uploads"]] == [str(media_id["unused"])]
    finally:
        await _drop_users(owner, bot)


@pytest.mark.asyncio
async def test_a_draft_keeps_its_uploads_and_hears_which_are_gone(tmp_path, monkeypatch, clock):
    _local_env(tmp_path, monkeypatch)
    owner, other = _person("u"), _person("o")
    mine, mine_asset = _upload(owner, days=5)
    theirs, theirs_asset = _upload(other, days=5)
    gone = f"users/{owner.id}/posts/{uuid.uuid4()}.mov"
    await _add(owner, other, mine_asset, theirs_asset)
    try:
        monkeypatch.setattr(uploads, "_uses_s3", lambda: True)
        async with _client_as(owner) as client:
            answer = await client.put("/api/v1/media/drafts", json={"keys": [mine, theirs, gone, "http://x/y.jpg"]})
            assert answer.status_code == 200
            # Another member's upload is neither kept nor told apart from one that does not exist.
            assert answer.json() == {"missing": [theirs, gone]}
        assert [item["id"] for item in (await _run(dry_run=True))["uploads"]] == [str(theirs_asset.id)]

        async with get_session_factory()() as db:
            asset = await db.get(MediaAsset, mine_asset.id)
            assert asset.draft_until == NOW + timedelta(days=30)
            asset.draft_until = NOW - timedelta(hours=1)
            await db.commit()
        assert (await _run())["deleted"] == 2
        async with _client_as(owner) as client:
            assert (await client.put("/api/v1/media/drafts", json={"keys": [mine]})).json() == {"missing": [mine]}
    finally:
        await _drop_users(owner, other)


@pytest.mark.asyncio
async def test_uploads_from_before_drafts_were_reported_wait_longer(tmp_path, monkeypatch, clock):
    _local_env(tmp_path, monkeypatch)
    owner = _person("u")
    key, asset = _upload(owner, days=60)
    asset.created_at = uploads.DRAFTS_KNOWN_FROM - timedelta(days=40)
    await _add(owner, asset)

    async def due(now: datetime) -> int:
        async with get_session_factory()() as db:
            return len([row for row, _ in await uploads.unused_uploads(db, now) if row.id == asset.id])

    try:
        assert await due(uploads.DRAFTS_KNOWN_FROM + timedelta(days=29)) == 0
        assert await due(uploads.DRAFTS_KNOWN_FROM + timedelta(days=31)) == 1
        await _age(key, uploads.DRAFTS_KNOWN_FROM + timedelta(days=1))
        assert await due(uploads.DRAFTS_KNOWN_FROM + timedelta(days=4)) == 1
    finally:
        await _drop_users(owner)


@pytest.mark.asyncio
async def test_what_the_team_took_down_or_has_yet_to_decide_stays(tmp_path, monkeypatch, clock):
    _local_env(tmp_path, monkeypatch)
    owner, staff = _person("u"), _person("s", is_admin=True)
    taken, taken_asset = _upload(owner, days=5)
    refused, refused_asset = _upload(owner, days=5)
    photo = taken.replace(str(taken_asset.id), str(uuid.uuid4())).replace(".mov", ".jpg")
    photo_asset = MediaAsset(
        id=media_id_from_storage_key(photo), user_id=owner.id, purpose="posts", original_key=photo, status="uploaded",
        created_at=NOW - timedelta(days=5),
    )
    taken_scan = _scan(taken, "rejected")
    await _add(owner, staff, taken_asset, refused_asset, photo_asset, taken_scan, _scan(refused, "rejected"), _scan(photo, "error"))
    await _add(ModerationAction(actor_id=staff.id, action="video_rejected", target_type="media", target_id=str(taken_scan.id), reason="x"))
    try:
        # Refused by the automatic scan and never published: nothing to keep.
        assert [item["id"] for item in (await _run(dry_run=True))["uploads"]] == [str(refused_asset.id)]
    finally:
        await _drop_users(owner, staff)


@pytest.mark.asyncio
async def test_a_deleted_upload_cannot_be_published(tmp_path, monkeypatch):
    _local_env(tmp_path, monkeypatch)
    owner = _person("u")
    key, asset = _video(owner, "post")
    gone = f"users/{owner.id}/posts/{uuid.uuid4()}.mov"
    post = Post(user_id=owner.id, content="ישן", video_urls=[gone], moderation_status="published")
    await _add(owner, asset, post)
    try:
        monkeypatch.setattr(uploads, "_uses_s3", lambda: True)
        async with _client_as(owner) as client:
            refused = await client.post("/api/v1/posts", json={"content": "x", "video_urls": [key, gone]})
            assert (refused.status_code, refused.json()["detail"]) == (409, "upload_expired")
            assert (await client.post("/api/v1/posts", json={"content": "x", "video_urls": [key]})).status_code == 200
            # A post from before uploads were recorded can still be edited.
            assert (await client.put(f"/api/v1/posts/{post.id}/publication", json={"content": "y", "video_urls": [gone]})).status_code == 200
            product = {"name": "חלק", "price": 10, "category": "spareParts", "image_urls": [gone.replace(".mov", ".jpg")]}
            assert (await client.post("/api/v1/marketplace", json=product)).status_code == 409
    finally:
        await _drop_users(owner)


@pytest.mark.asyncio
async def test_the_staff_queue_shows_a_video_only_once_it_is_published(tmp_path, monkeypatch):
    _local_env(tmp_path, monkeypatch)
    owner, staff = _person("u"), _person("s", is_admin=True)
    key, asset = _video(owner, "post")
    await _add(owner, staff, asset, _scan(key))

    async def queue(client) -> tuple[bool, int]:
        rows = (await client.get("/api/v1/admin/media-scans?kind=video")).json()
        return any(row["storage_key"] == key for row in rows), (await client.get("/api/v1/admin/overview")).json()["videos_to_review"]

    try:
        async with _client_as(staff) as client:
            listed, before = await queue(client)
            assert not listed
            await _add(Post(user_id=owner.id, video_urls=[key], moderation_status="published"))
            assert await queue(client) == (True, before + 1)
    finally:
        await _drop_users(owner, staff)


@pytest.mark.asyncio
async def test_deleting_an_account_takes_its_unpublished_originals():
    from app.services.media_cleanup import user_media

    owner = _person("u")
    key, asset = _video(owner, "post", status="failed")
    await _add(owner, asset)
    try:
        async with get_session_factory()() as db:
            keys, media_ids = await user_media(db, owner.id)
        assert keys == [key] and media_ids == [asset.id]
    finally:
        await _drop_users(owner)


@pytest.mark.asyncio
async def test_a_request_from_outside_does_not_reach_the_cleanup():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        assert (await client.post("/api/v1/internal/media/unused")).status_code == 404


def test_the_schedule_reaches_the_cleanup():
    pytest.importorskip("mangum")
    from app import handler as lambda_handler

    path = lambda_handler.INTERNAL_TASKS["unused_uploads"]
    seen: list[dict] = []
    original, lambda_handler._asgi = lambda_handler._asgi, lambda event, context: seen.append(event)
    try:
        lambda_handler.handler({"motorclub_task": "unused_uploads"}, None)
        lambda_handler.handler({"motorclub_task": "unused_uploads", "dry_run": True}, None)
    finally:
        lambda_handler._asgi = original
    assert [(event["rawPath"], event["rawQueryString"], event["motorclub_internal"]) for event in seen] == [
        (path, "", "unused_uploads"),
        (path, "dry_run=true", "unused_uploads"),
    ]
