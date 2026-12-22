import uuid
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import String, and_, cast, delete, exists, func, not_, or_, select
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import get_current_user, get_optional_user, get_optional_user_model, get_user_model, load_users, user_to_public
from app.services.blocks import TEAM_NOTIFICATIONS, is_blocked, not_blocked
from app.services.visibility import can_view_profile_content, viewable_owner, viewable_owner_ids
from app.media.image_assets import build_image_media_map, public_image_key
from app.media.video_assets import build_video_media_map
from app.models import Comment, Conversation, Group, Notification, Post, Product, Story, User, Vehicle
from app.schemas import NotificationResponse, StoryCreate, StoryResponse
from app.services.post_moderation import publicly_visible
from app.services.vehicle_brands import canonical_make
from app.text_search import escape_like

notifications_router = APIRouter(prefix="/notifications", tags=["notifications"])
stories_router = APIRouter(prefix="/stories", tags=["stories"])
explore_router = APIRouter(prefix="/explore", tags=["explore"])


def _mod_preview(vehicle: Vehicle) -> dict | None:
    stored = vehicle.mod_items if isinstance(vehicle.mod_items, list) else []
    for item in stored:
        if not isinstance(item, dict):
            continue
        name = (item.get("name") or "").strip()
        if not name:
            continue
        return {"name": name[:120], "shop_id": item.get("shop_id"), "shop_name": None}
    text = (vehicle.mods or "").strip()
    if text:
        return {"name": text[:120], "shop_id": None, "shop_name": None}
    return None


def _not_from_blocked(user_id: uuid.UUID):
    """Notifications a blocked member caused stay out of the list and the count. The team's own always show."""
    return or_(
        Notification.actor_id.is_(None),
        Notification.type.in_(TEAM_NOTIFICATIONS),
        not_blocked(Notification.actor_id, user_id),
    )


_UUID = "[0-9a-fA-F-]{36}"
# Where a notification leads, and what has to still exist for it to open: the pattern holds the id as its group.
_TARGETS = (
    ("^/posts/(" + _UUID + ")", Post),
    ("[?&]comment=(" + _UUID + ")", Comment),
    ("^/groups/(" + _UUID + ")", Group),
    ("^/vehicles/(" + _UUID + ")", Vehicle),
    ("^/marketplace[?]product=(" + _UUID + ")", Product),
    ("^/messages/(" + _UUID + ")", Conversation),
)


def _target_exists():
    """A notification whose post, comment, group, vehicle, product or conversation was deleted would open on
    «not found»: the bell leaves it out, and so does the unread count. Whatever deleted it (the member, the team,
    a cascade, a deleted account), nothing has to remember to clean up."""
    gone = [
        and_(
            Notification.link.op("~")(pattern),
            not_(exists().where(model.id == cast(func.substring(Notification.link, pattern), PG_UUID(as_uuid=True)))),
        )
        for pattern, model in _TARGETS
    ]
    return or_(Notification.link.is_(None), not_(or_(*gone)))


async def withdraw_notification(
    db: AsyncSession, user_id: uuid.UUID, actor_id: uuid.UUID, types: tuple[str, ...], link: str | None = None
) -> None:
    """Undoing an action (unlike, unfollow, a cancelled request) takes back the notification it sent, so doing it
    again does not stack a second one, and the bell never says someone follows who no longer does."""
    query = delete(Notification).where(
        Notification.user_id == user_id, Notification.actor_id == actor_id, Notification.type.in_(types)
    )
    if link is not None:
        query = query.where(Notification.link == link)
    await db.execute(query)


@notifications_router.get("", response_model=list[NotificationResponse])
async def list_notifications(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    result = await db.execute(
        select(Notification)
        .where(Notification.user_id == user.id, _not_from_blocked(user.id), _target_exists())
        .order_by(Notification.created_at.desc())
        .limit(50)
    )
    rows = result.scalars().all()
    actors = await load_users(db, (n.actor_id for n in rows))
    # The actor's name lets the app word the notification in the reader's language.
    return [
        NotificationResponse.model_validate(n).model_copy(
            update={
                "actor_name": actors[n.actor_id].full_name if n.actor_id in actors else None,
                "actor": user_to_public(actors[n.actor_id]) if n.actor_id in actors else None,
            }
        )
        for n in rows
    ]


@notifications_router.get("/unread-count")
async def unread_count(db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    count = await db.scalar(
        select(func.count()).select_from(Notification).where(
            Notification.user_id == user.id, Notification.is_read == False, _not_from_blocked(user.id), _target_exists()
        )
    )
    return {"count": count or 0}


@notifications_router.post("/read-all")
async def mark_all_read(db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    result = await db.execute(select(Notification).where(Notification.user_id == user.id, Notification.is_read == False))
    for n in result.scalars().all():
        n.is_read = True
    await db.commit()
    return {"ok": True}


@notifications_router.post("/{notification_id}/read")
async def mark_read(
    notification_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    n = await db.get(Notification, notification_id)
    if n and n.user_id == user.id:
        n.is_read = True
        await db.commit()
    return {"ok": True}


async def create_notification(
    db: AsyncSession,
    user_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    ntype: str,
    title: str,
    body: str | None = None,
    link: str | None = None,
) -> None:
    if ntype not in TEAM_NOTIFICATIONS and await is_blocked(db, user_id, actor_id):
        return
    db.add(Notification(user_id=user_id, actor_id=actor_id, type=ntype, title=title, body=body, link=link))


async def _story_responses(db: AsyncSession, rows: list[tuple[Story, User]]) -> list[StoryResponse]:
    """Processing a video deletes the uploaded file, so a video story plays one of its processed copies."""
    videos = await build_video_media_map(db, [story.media_url for story, _ in rows if story.media_type == "video"])
    responses = []
    for story, user in rows:
        video = videos.get(story.media_url)
        playable = (video.url_720p or video.url_1080p or video.url_480p) if video else None
        responses.append(
            StoryResponse(
                id=story.id,
                user_id=story.user_id,
                media_url=playable or story.media_url,
                media_type=story.media_type,
                video_media=video,
                caption=story.caption,
                expires_at=story.expires_at,
                created_at=story.created_at,
                author=user_to_public(user),
            )
        )
    return responses


@stories_router.get("", response_model=list[StoryResponse])
async def list_stories(db: AsyncSession = Depends(get_db), viewer=Depends(get_current_user)):
    """Every live story the viewer may see, one member after another: the member who posted last comes first,
    and each member's stories run from the oldest to the newest, the order they are watched in."""
    now = datetime.now(UTC)
    result = await db.execute(
        select(Story, User)
        .join(User, Story.user_id == User.id)
        .where(Story.expires_at > now, viewable_owner(Story.user_id, viewer.id))
        .order_by(Story.created_at.desc())
    )
    by_member: dict[uuid.UUID, list[tuple[Story, User]]] = {}
    for story, user in result.all():
        by_member.setdefault(user.id, []).append((story, user))
    return await _story_responses(db, [row for rows in by_member.values() for row in reversed(rows)])


@stories_router.delete("/{story_id}")
async def delete_story(
    story_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    """Only the story's owner can remove it. Its file is deleted too."""
    from app.services.media_cleanup import delete_media_files, unreferenced_media

    story = await db.get(Story, story_id)
    if not story or story.user_id != user.id:
        raise HTTPException(status_code=404, detail="Story not found")
    media = [story.media_url]
    await db.delete(story)
    orphaned = await unreferenced_media(db, media)
    await db.commit()
    delete_media_files(orphaned)
    return {"deleted": True}


@stories_router.post("", response_model=StoryResponse)
async def create_story(
    body: StoryCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    story = Story(
        user_id=user.id,
        media_url=body.media_url,
        media_type=body.media_type,
        caption=body.caption,
        expires_at=datetime.now(UTC) + timedelta(hours=24),
    )
    db.add(story)
    await db.commit()
    await db.refresh(story)
    return (await _story_responses(db, [(story, user)]))[0]


@explore_router.get("/posts")
async def explore_posts(db: AsyncSession = Depends(get_db), viewer=Depends(get_current_user)):
    from app.services.post_moderation import not_hidden_by

    result = await db.execute(
        select(Post)
        .where(
            Post.image_urls != None, publicly_visible(), viewable_owner(Post.user_id, viewer.id), not_hidden_by(viewer.id)
        )
        .order_by(Post.created_at.desc())
        .limit(30)
    )
    from app.media.keys import is_private_storage_key

    # A key still on the private path cannot load for anyone browsing, so it never becomes a tile.
    posts = [p for p in result.scalars().all() if p.image_urls and not is_private_storage_key(p.image_urls[0])]
    first_keys = [p.image_urls[0] for p in posts]
    image_media_map = await build_image_media_map(db, list(dict.fromkeys(first_keys)))
    items = []
    user_map = await load_users(db, (p.user_id for p in posts))
    for p in posts:
        author = user_map.get(p.user_id)
        source = p.image_urls[0] if p.image_urls else None
        media = image_media_map.get(source) if source else None
        thumb = (media.thumb_key if media else None) or source
        items.append({
            "id": str(p.id),
            "thumbnail": thumb,
            "content": p.content,
            "author": user_to_public(author) if author else None,
        })
    return items


@explore_router.get("/hashtags")
async def trending_hashtags(db: AsyncSession = Depends(get_db), _=Depends(get_optional_user)):
    result = await db.execute(select(Post.hashtags).where(Post.hashtags != None, publicly_visible()).limit(100))
    counts: dict[str, int] = {}
    for (tags,) in result.all():
        if tags:
            for tag in tags:
                counts[tag] = counts.get(tag, 0) + 1
    sorted_tags = sorted(counts.items(), key=lambda x: x[1], reverse=True)[:20]
    return [{"tag": t, "count": c} for t, c in sorted_tags]


SEARCH_POST_LIMIT = 30
SEARCH_TAG_LIMIT = 12


@explore_router.get("/search")
async def explore_search(
    q: str = Query(min_length=1, max_length=80),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    """Posts (photo, video or text) and hashtags matching q. People, businesses, products and vehicles come from
    their own search endpoints, which already apply their visibility rules."""
    from app.media.keys import is_private_storage_key
    from app.media.video_assets import build_video_media_map
    from app.services.post_moderation import not_hidden_by

    stem = q.strip()
    tag = stem.lstrip("#").strip().lower()
    if not tag:
        return {"posts": [], "hashtags": []}
    text_pattern = f"%{escape_like(stem)}%"
    tag_pattern = f"%{escape_like(tag)}%"
    tags_text = func.array_to_string(Post.hashtags, " ")
    viewer_id = viewer.id if viewer else None
    hidden_filter = [not_hidden_by(viewer_id)] if viewer_id else []

    rows = (
        await db.execute(
            select(Post)
            .where(
                publicly_visible(),
                *hidden_filter,
                or_(Post.content.ilike(text_pattern), cast(tags_text, String).ilike(tag_pattern)),
            )
            .order_by(Post.created_at.desc())
            .limit(SEARCH_POST_LIMIT * 2)
        )
    ).scalars().all()
    user_map = await load_users(db, (p.user_id for p in rows))
    viewable = await viewable_owner_ids(db, user_map, viewer_id)
    posts = [p for p in rows if p.user_id in viewable and p.user_id in user_map][:SEARCH_POST_LIMIT]

    image_keys = [p.image_urls[0] for p in posts if p.image_urls and not is_private_storage_key(p.image_urls[0])]
    video_keys = [p.video_urls[0] for p in posts if not p.image_urls and p.video_urls]
    image_map = await build_image_media_map(db, list(dict.fromkeys(image_keys)))
    video_map = await build_video_media_map(db, list(dict.fromkeys(video_keys))) if video_keys else {}
    items = []
    for p in posts:
        kind, thumb = "text", None
        if p.image_urls:
            source = p.image_urls[0]
            if not is_private_storage_key(source):
                media = image_map.get(source)
                thumb = (media.thumb_key if media else None) or source
            kind = "image"
        elif p.video_urls:
            video = video_map.get(p.video_urls[0])
            thumb = (video.thumb_key or video.poster_key) if video else None
            kind = "video"
        if kind == "image" and not thumb:
            continue  # its photo is still private, so it cannot show as a tile
        items.append({
            "id": str(p.id),
            "kind": kind,
            "thumbnail": thumb,
            "content": (p.content or "")[:200],
            "author": user_to_public(user_map[p.user_id]),
        })

    tag_rows = (
        await db.execute(
            select(Post.user_id, Post.hashtags)
            .where(publicly_visible(), cast(tags_text, String).ilike(tag_pattern))
            .limit(300)
        )
    ).all()
    # Count only posts this viewer could open, so a private profile's tags do not leak through the numbers.
    tag_viewable = await viewable_owner_ids(db, list({owner for owner, _ in tag_rows}), viewer_id)
    counts: dict[str, int] = {}
    for owner, tags in tag_rows:
        if owner not in tag_viewable:
            continue
        for value in tags or []:
            if tag in value.lower():
                counts[value] = counts.get(value, 0) + 1
    ranked = sorted(counts.items(), key=lambda item: (item[0].lower() != tag, -item[1], item[0]))[:SEARCH_TAG_LIMIT]
    return {"posts": items, "hashtags": [{"tag": value, "count": count} for value, count in ranked]}


@explore_router.get("/vehicles")
async def explore_vehicles(
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    result = await db.execute(
        select(Vehicle).where(Vehicle.image_urls != None).order_by(Vehicle.created_at.desc()).limit(40)
    )
    vehicles = result.scalars().all()
    previews: list[dict | None] = [_mod_preview(v) for v in vehicles]
    shop_ids: list[uuid.UUID] = []
    for preview in previews:
        raw = (preview or {}).get("shop_id")
        if not raw:
            continue
        try:
            shop_ids.append(uuid.UUID(str(raw)))
        except ValueError:
            continue
    shops: dict[uuid.UUID, User] = {}
    if shop_ids:
        shop_rows = await db.execute(
            select(User).where(User.id.in_(shop_ids), User.account_type == "business", User.is_active.is_(True))
        )
        shops = {user.id: user for user in shop_rows.scalars().all()}
    for preview in previews:
        if not preview or not preview.get("shop_id"):
            continue
        try:
            shop = shops.get(uuid.UUID(str(preview["shop_id"])))
        except ValueError:
            shop = None
        if shop:
            preview["shop_name"] = shop.full_name
            preview["shop_id"] = str(shop.id)
        else:
            preview["shop_id"] = None

    visible: list[tuple[Vehicle, User, dict | None]] = []
    viewer_id = viewer.id if viewer else None
    user_map = await load_users(db, (v.user_id for v in vehicles))
    viewable = await viewable_owner_ids(db, user_map, viewer_id)
    for v, preview in zip(vehicles, previews, strict=True):
        owner = user_map.get(v.user_id)
        if not owner or owner.id not in viewable:
            continue
        visible.append((v, owner, preview))
        if len(visible) >= 20:
            break
    first_keys = [v.image_urls[0] for v, _, _ in visible if v.image_urls]
    image_media_map = await build_image_media_map(db, list(dict.fromkeys(first_keys)))
    items = []
    for v, owner, preview in visible:
        source = v.image_urls[0] if v.image_urls else None
        media = image_media_map.get(source) if source else None
        items.append({
            "id": str(v.id),
            "make": canonical_make(v.make) or v.make,
            "model": v.model,
            "year": v.year,
            "nickname": v.nickname,
            "description": (v.description or "").strip() or None,
            "thumbnail": public_image_key(media, source),
            "has_mods": bool(preview),
            "mod_preview": preview,
            "registry_verified": bool(v.registry_verified),
            "owner": user_to_public(owner),
        })
    return items
