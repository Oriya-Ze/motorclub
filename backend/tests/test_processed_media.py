"""Uploaded videos after processing: stories and vehicle clips play a processed copy, the copies carry no metadata and
keep an upright video's detail, and a video that was deleted leaves the staff review queue."""

import shutil
import subprocess
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, select

from app.database import get_session_factory
from app.deps import get_current_user
from app.main import app
from app.media.keys import generate_storage_key, media_id_from_storage_key
from app.media.video_assets import variant_keys
from app.models import MediaAsset, MediaScan, Post, Story, User, Vehicle
from app.services.media_cleanup import forget_open_scans_of
from tests.test_content_deletion import _add, _client_as, _drop_users, _local_env, _person


def _video(owner: User, purpose: str, status: str = "ready") -> tuple[str, MediaAsset]:
    key = generate_storage_key(user_id=owner.id, purpose=purpose, extension=".mov")
    media_id = media_id_from_storage_key(key)
    ready = status == "ready"
    return key, MediaAsset(
        id=media_id,
        user_id=owner.id,
        purpose=key.split("/")[2],
        original_key=None if ready else key,
        status=status,
        variants=variant_keys(owner.id, media_id) if ready else None,
    )


def _story(owner: User, media_url: str, *, minutes_ago: int, kind: str = "video") -> Story:
    now = datetime.now(UTC)
    return Story(
        id=uuid.uuid4(),
        user_id=owner.id,
        media_url=media_url,
        media_type=kind,
        expires_at=now + timedelta(hours=20),
        created_at=now - timedelta(minutes=minutes_ago),
    )


def _scan(key: str, decision: str = "needs_review") -> MediaScan:
    return MediaScan(storage_key=key, content_hash="", decision=decision, labels=[], model_version="manual", policy_version="video-manual")


async def _scans(prefix: str) -> list[str]:
    async with get_session_factory()() as db:
        rows = await db.execute(select(MediaScan.decision).where(MediaScan.storage_key.like(f"{prefix}%")))
        return sorted(rows.scalars().all())


def _sign_in(user: User):
    app.dependency_overrides[get_current_user] = lambda: user
    return _client_as(user)


@pytest.mark.asyncio
async def test_a_video_story_plays_its_processed_copy(tmp_path, monkeypatch):
    _local_env(tmp_path, monkeypatch)
    owner = _person("story")
    ready_key, ready = _video(owner, "story")
    waiting_key, waiting = _video(owner, "story", "processing")
    await _add(owner, ready, waiting, _story(owner, ready_key, minutes_ago=5), _story(owner, waiting_key, minutes_ago=1))
    try:
        async with _sign_in(owner) as client:
            stories = [s for s in (await client.get("/api/v1/stories")).json() if s["user_id"] == str(owner.id)]
        assert [s["video_media"]["status"] for s in stories] == ["ready", "processing"]
        assert stories[0]["media_url"] == ready.variants["720p"]
        assert stories[0]["video_media"]["poster_key"] == ready.variants["poster"]
        # Until processing ends the uploaded file is still there, and it is what plays.
        assert stories[1]["media_url"] == waiting_key
    finally:
        app.dependency_overrides.clear()
        await _drop_users(owner)


@pytest.mark.asyncio
async def test_every_live_story_is_listed_member_by_member(tmp_path, monkeypatch):
    _local_env(tmp_path, monkeypatch)
    early, late = _person("early"), _person("late")

    def image(owner: User) -> str:
        return generate_storage_key(user_id=owner.id, purpose="story", extension=".webp")

    first, second = (_story(early, image(early), minutes_ago=m, kind="image") for m in (50, 10))
    other = _story(late, image(late), minutes_ago=5, kind="image")
    gone = _story(early, image(early), minutes_ago=3, kind="image")
    gone.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await _add(early, late, first, second, other, gone)
    try:
        async with _sign_in(early) as client:
            ids = [s["id"] for s in (await client.get("/api/v1/stories")).json()]
            mine = {str(s.id) for s in (first, second, other, gone)}
            assert [i for i in ids if i in mine] == [str(other.id), str(first.id), str(second.id)]
            assert (await client.delete(f"/api/v1/stories/{first.id}")).status_code == 200
            ids = [s["id"] for s in (await client.get("/api/v1/stories")).json()]
        assert str(first.id) not in ids and str(second.id) in ids
    finally:
        app.dependency_overrides.clear()
        await _drop_users(early, late)


@pytest.mark.asyncio
async def test_vehicle_clips_come_with_their_processed_copies(tmp_path, monkeypatch):
    _local_env(tmp_path, monkeypatch)
    owner = _person("clip")
    walk, walk_asset = _video(owner, "vehicle")
    sound, sound_asset = _video(owner, "vehicle", "processing")
    with_clips = Vehicle(id=uuid.uuid4(), user_id=owner.id, make="Mazda", model="MX-5", walkaround_url=walk, sound_url=sound)
    without = Vehicle(id=uuid.uuid4(), user_id=owner.id, make="Mazda", model="3")
    await _add(owner, walk_asset, sound_asset, with_clips, without)
    try:
        async with _sign_in(owner) as client:
            vehicle = (await client.get(f"/api/v1/garage/{with_clips.id}")).json()
            plain = (await client.get(f"/api/v1/garage/{without.id}")).json()
        clips = {clip["source_key"]: clip for clip in vehicle["video_media"]}
        # The stored keys stay as they are, so saving the edit form sends back the same clips.
        assert (vehicle["walkaround_url"], vehicle["sound_url"]) == (walk, sound)
        assert clips[walk]["url_720p"] == walk_asset.variants["720p"]
        assert clips[sound]["status"] == "processing"
        assert plain["video_media"] is None
    finally:
        app.dependency_overrides.clear()
        await _drop_users(owner)


@pytest.mark.asyncio
async def test_deleted_videos_leave_the_review_queue(tmp_path, monkeypatch):
    _local_env(tmp_path, monkeypatch)
    owner = _person("queue")
    keys = {name: _video(owner, purpose)[0] for name, purpose in (("post", "post"), ("kept", "post"), ("story", "story"), ("clip", "vehicle"))}
    post = Post(id=uuid.uuid4(), user_id=owner.id, content="x", video_urls=[keys["post"]])
    kept = Post(id=uuid.uuid4(), user_id=owner.id, content="y", video_urls=[keys["kept"]])
    story = _story(owner, keys["story"], minutes_ago=1)
    vehicle = Vehicle(id=uuid.uuid4(), user_id=owner.id, make="Mazda", model="3", sound_url=keys["clip"])
    await _add(owner, post, kept, story, vehicle, *(_scan(k) for k in keys.values()), _scan(keys["post"], "approved"))
    try:
        async with _sign_in(owner) as client:
            for path in (f"posts/{post.id}", f"stories/{story.id}", f"garage/{vehicle.id}"):
                assert (await client.delete(f"/api/v1/{path}")).status_code == 200
        # The post that is still up keeps waiting, and a decision that was made stays on record.
        assert await _scans(f"users/{owner.id}/") == ["approved", "needs_review"]
        async with get_session_factory()() as db:
            await forget_open_scans_of(db, owner.id)
            await db.commit()
        assert await _scans(f"users/{owner.id}/") == ["approved"]
    finally:
        app.dependency_overrides.clear()
        async with get_session_factory()() as db:
            await db.execute(delete(MediaScan).where(MediaScan.storage_key.like(f"users/{owner.id}/%")))
            await db.commit()
        await _drop_users(owner)


def test_vehicle_clips_are_processed():
    from lambda_media.handler import _should_process

    user, media = uuid.uuid4(), uuid.uuid4()
    for segment in ("posts", "stories", "vehicles"):
        assert _should_process(f"users/{user}/{segment}/{media}.mov")
    assert not _should_process(f"users/{user}/videos/{media}/720p.mp4")
    assert not _should_process(f"users/{user}/private/vehicle-docs/{media}.mp4")


def test_every_processed_copy_drops_the_files_metadata(tmp_path, monkeypatch):
    from lambda_media import transcode

    commands: list[list[str]] = []
    monkeypatch.setattr(transcode, "_run", commands.append)
    outputs = transcode.transcode_video(tmp_path / "in.mov", tmp_path / "out")
    for name in ("1080p", "720p", "480p"):
        end = commands[0].index(str(outputs[name]))
        assert commands[0][end - 4 : end] == ["-map_metadata", "-1", "-map_chapters", "-1"]


@pytest.mark.skipif(not (shutil.which("ffmpeg") and shutil.which("ffprobe")), reason="ffmpeg is not installed")
@pytest.mark.parametrize("size,expected", [("1080x1920", "720,1280"), ("1920x1080", "1280,720"), ("360x640", "360,640")])
def test_an_upright_video_keeps_its_detail(tmp_path, size, expected):
    from lambda_media.transcode import transcode_video

    source = tmp_path / "in.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"testsrc=s={size}:d=2", "-pix_fmt", "yuv420p", "-metadata", "location=+32+034/", str(source)],
        check=True,
    )
    copy = transcode_video(source, tmp_path / "out")["720p"]
    probe = ["ffprobe", "-v", "error", "-of", "csv=p=0", "-show_entries"]
    shown = subprocess.run([*probe, "stream=width,height", str(copy)], capture_output=True, text=True, check=True).stdout
    assert shown.strip() == expected
    tags = subprocess.run([*probe, "format_tags", str(copy)], capture_output=True, text=True, check=True).stdout
    assert "+32" not in tags
