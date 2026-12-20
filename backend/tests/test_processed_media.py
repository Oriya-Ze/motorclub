"""Uploaded videos after processing: stories and vehicle clips play a processed copy, the copies carry no metadata and
keep an upright video's detail, and a video that was deleted leaves the staff review queue."""

import shutil
import subprocess
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.database import get_session_factory
from app.deps import get_current_user
from app.main import app
from app.media.keys import generate_storage_key, media_id_from_storage_key, private_storage_key
from app.media.video_assets import variant_keys
from app.models import MediaAsset, MediaScan, ModerationAction, Post, Story, User, Vehicle
from app.services.media_cleanup import forget_open_scans_of
from app.services.media_gate import _object_exists, write_local_bytes
from tests.conftest import reload_settings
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
    from lambda_media.handler import _parse_key, _should_process

    user, media = uuid.uuid4(), uuid.uuid4()
    for segment in ("posts", "stories", "vehicles"):
        assert _should_process(f"users/{user}/{segment}/{media}.mov")
        # Videos are uploaded to the private path. A private image is still waiting for its scan.
        assert _should_process(f"users/{user}/private/{segment}/{media}.mov")
        assert _parse_key(f"users/{user}/private/{segment}/{media}.mov") == (user, media, segment)
        assert not _should_process(f"users/{user}/private/{segment}/{media}.jpg")
        # A video staff took down is moved aside, and must not be processed back into view.
        assert not _should_process(f"users/{user}/private/removed/{segment}/{media}.mov")
    assert not _should_process(f"users/{user}/videos/{media}/720p.mp4")
    assert not _should_process(f"users/{user}/private/removed/videos/{media}/720p.mp4")
    assert not _should_process(f"users/{user}/private/vehicle-docs/{media}.mp4")


def test_a_run_that_breaks_is_marked_as_failed(monkeypatch):
    from lambda_media import handler

    statuses = []
    monkeypatch.setattr(handler, "ensure_asset_exists", lambda *a: None)
    monkeypatch.setattr(handler, "set_status", lambda media_id, status, **kw: statuses.append(status))

    def broken(*args):
        raise RuntimeError("disk full")

    monkeypatch.setattr(handler, "_process_video", broken)
    with pytest.raises(RuntimeError):
        handler.process_object("bucket", f"users/{uuid.uuid4()}/private/posts/{uuid.uuid4()}.mov")
    assert statuses == ["processing", "failed"]


def test_every_processed_copy_drops_the_files_metadata(tmp_path, monkeypatch):
    from lambda_media import transcode

    commands: list[list[str]] = []

    def run(command: list[str]) -> None:
        commands.append(command)
        if command[-1].endswith(".webp"):
            Path(command[-1]).write_bytes(b"image")

    monkeypatch.setattr(transcode, "_run", run)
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


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg is not installed")
def test_a_video_shorter_than_a_second_gets_a_poster(tmp_path):
    from lambda_media.transcode import transcode_video

    source = tmp_path / "in.mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=640x360:d=0.6", "-pix_fmt", "yuv420p", str(source)], check=True)
    outputs = transcode_video(source, tmp_path / "out")
    assert all(path.stat().st_size for path in outputs.values())


@pytest.mark.asyncio
async def test_a_video_is_uploaded_to_the_private_path(monkeypatch):
    from app.media import s3

    monkeypatch.setenv("MEDIA_STORAGE_PROVIDER", "s3")
    monkeypatch.setenv("S3_MEDIA_BUCKET", "test-bucket")
    monkeypatch.setenv("MEDIA_BASE_URL", "https://media.example.com")
    monkeypatch.setenv("ENVIRONMENT", "local")
    reload_settings()
    client = MagicMock()
    client.generate_presigned_url.return_value = "https://s3.example.com/put"
    with patch("boto3.client", return_value=client):
        request = await s3.S3MediaStorage().create_upload_request(
            user_id=uuid.uuid4(), purpose="post", content_type="video/quicktime", size_bytes=10, original_filename="a.mov"
        )
    signed = client.generate_presigned_url.call_args.kwargs["Params"]["Key"]
    assert "/private/" not in request.storage_key
    assert signed == private_storage_key(request.storage_key) and "/private/posts/" in signed


@pytest.mark.asyncio
async def test_anyone_looking_at_a_video_can_ask_whether_it_is_ready(tmp_path, monkeypatch):
    _local_env(tmp_path, monkeypatch)
    owner = _person("state")
    (ready_key, ready), (waiting_key, waiting), (stuck_key, stuck) = (_video(owner, "post", s) for s in ("ready", "processing", "processing"))
    stuck.updated_at = datetime.now(UTC) - timedelta(hours=2)
    await _add(owner, ready, waiting, stuck)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as guest:

            async def ask(key: str):
                return await guest.get("/api/v1/media/video", params={"key": key})

            assert (await ask(ready_key)).json()["url_720p"] == ready.variants["720p"]
            processing = (await ask(waiting_key)).json()
            assert processing["status"] == "processing" and not processing["url_720p"]
            # Processing that never ended is not "still processing" forever.
            assert (await ask(stuck_key)).json()["status"] == "failed"
            assert (await ask(_video(owner, "post")[0])).status_code == 404
            assert (await ask("not-a-key-at-all")).status_code == 400
    finally:
        await _drop_users(owner)


@pytest.mark.asyncio
async def test_rejecting_a_vehicle_clip_takes_it_off_the_card(tmp_path, monkeypatch):
    _local_env(tmp_path, monkeypatch)
    owner, staff = _person("owner"), _person("staff", is_admin=True)
    (bad, bad_asset), (good, good_asset) = _video(owner, "vehicle"), _video(owner, "vehicle")
    for name in bad_asset.variants.values():
        write_local_bytes(name, b"video")
    vehicle = Vehicle(id=uuid.uuid4(), user_id=owner.id, make="Mazda", model="3", walkaround_url=bad, sound_url=good)
    scan = _scan(bad)
    scan.id = uuid.uuid4()
    await _add(owner, staff, bad_asset, good_asset, vehicle, scan)
    try:
        async with _sign_in(staff) as client:
            answer = await client.post(f"/api/v1/admin/media-scans/{scan.id}", json={"decision": "rejected", "reason": "x"})
            assert answer.status_code == 200, answer.text
            card = (await client.get(f"/api/v1/garage/{vehicle.id}")).json()
        assert card["walkaround_url"] is None and card["sound_url"] == good
        assert not any(_object_exists(name) for name in bad_asset.variants.values())
    finally:
        app.dependency_overrides.clear()
        async with get_session_factory()() as db:
            await db.execute(delete(MediaScan).where(MediaScan.storage_key == bad))
            await db.execute(delete(ModerationAction).where(ModerationAction.actor_id == staff.id))
            await db.commit()
        await _drop_users(owner, staff)
