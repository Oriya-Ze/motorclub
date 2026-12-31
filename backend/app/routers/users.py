import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.business_types import check_business_entity, chosen_business_types, is_valid_business_type
from app.database import get_db
from app.deps import get_current_user, get_optional_user, get_optional_user_model, get_user_model, load_users, user_to_private, user_to_public
from app.models import BusinessUpgradeRequest, Follower, Post, ProfileSettings, User
from app.routers.social import create_notification, withdraw_notification
from app.schemas import (
    AccountDeleteRequest,
    BusinessUpgradeRequestCreate,
    BusinessUpgradeRequestResponse,
    FollowRequestResponse,
    FollowStatusResponse,
    ProfileUpdate,
    SettingsResponse,
    SettingsUpdate,
    UserPrivate,
    UserPublic,
)
from app.services.blocks import block_member, block_side, blocked_members, is_blocked, not_blocked, unblock_member
from app.services.report_alerts import report_block
from app.services.business_upgrade import get_latest_request, submit_business_upgrade_request
from app.services.phone import require_dialable_phone
from app.services.visibility import can_view_profile_content, viewable_owner
from app.text_search import escape_like

FOLLOW_ACCEPTED = "accepted"
FOLLOW_PENDING = "pending"


def _display_name(user: User) -> str:
    name = (user.full_name or user.username or "").strip()
    return name or "Someone"


def _follow_payload(row: Follower | None) -> dict[str, object]:
    if not row:
        return {"following": False, "status": "none"}
    return {"following": row.status == FOLLOW_ACCEPTED, "status": row.status}


async def _profile_is_public(db: AsyncSession, user_id: uuid.UUID) -> bool:
    settings = await db.scalar(select(ProfileSettings).where(ProfileSettings.user_id == user_id))
    if settings is None:
        return True
    return settings.profile_public

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/search", response_model=list[UserPublic])
async def search_users(
    q: str = Query(min_length=1, max_length=100),
    limit: int = Query(default=20, ge=1, le=50),
    account_type: str | None = Query(default=None, max_length=20),
    db: AsyncSession = Depends(get_db),
    viewer=Depends(get_optional_user),
):
    stem = escape_like(q.strip())
    pattern = f"%{stem}%"
    prefix = f"{stem}%"
    query = select(User).where(
        User.is_active.is_(True),
        or_(User.username.ilike(pattern), User.full_name.ilike(pattern)),
        not_blocked(User.id, viewer.id if viewer else None),
    )
    if account_type:
        query = query.where(User.account_type == account_type)
    result = await db.execute(
        query.order_by(
            case(
                (User.full_name.ilike(prefix), 0),
                (User.username.ilike(prefix), 1),
                else_=2,
            ),
            User.full_name,
        ).limit(limit)
    )
    return [user_to_public(u) for u in result.scalars().all()]


@router.get("/{user_id}", response_model=UserPublic)
async def get_user(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    from app.deps import is_staff

    user = await db.get(User, user_id)
    side = await block_side(db, viewer.id if viewer else None, user_id)
    # Someone the member blocked is told only that there is no such profile. The team still opens it for a report.
    if not user or (side == "theirs" and not is_staff(viewer)):
        raise HTTPException(status_code=404, detail="User not found")
    public = await _profile_is_public(db, user_id)
    return user_to_public(user).model_copy(update={"profile_public": public, "blocked_by_me": side == "mine"})


@router.get("/me/blocks", response_model=list[UserPublic])
async def list_blocks(db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    return [user_to_public(member) for member in await blocked_members(db, user.id)]


@router.put("/{user_id}/block")
async def block_user(user_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    if user_id == user.id:
        raise HTTPException(status_code=400, detail="Cannot block yourself")
    if not await db.get(User, user_id):
        raise HTTPException(status_code=404, detail="User not found")
    await block_member(db, user.id, user_id)
    # Apple's rule 1.2: a block also tells the team, which sees it with the reports.
    await report_block(db, user.id, user_id)
    await db.commit()
    return {"blocked": True}


@router.delete("/{user_id}/block")
async def unblock_user(user_id: uuid.UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    await unblock_member(db, user.id, user_id)
    return {"blocked": False}


@router.patch("/me", response_model=UserPrivate)
async def update_profile(
    body: ProfileUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    data = body.model_dump(exclude_unset=True)
    if "username" in data:
        if data["username"] != user.username:
            raise HTTPException(status_code=400, detail="Username cannot be changed")
        del data["username"]
    business_fields = {
        "business_type",
        "business_types",
        "business_entity",
        "business_description",
        "business_phone",
        "business_address",
        "cover_image_url",
        "business_website",
        "business_registration_id",
        "business_hours",
        "gallery_urls",
        "certifications",
        "service_area",
    }
    if business_fields & data.keys() and user.account_type != "business":
        raise HTTPException(status_code=400, detail="Business profile fields require a business account")
    if "business_type" in data and data["business_type"] is not None and not is_valid_business_type(data["business_type"]):
        raise HTTPException(status_code=400, detail="Invalid business category")
    # Keep the list of categories and the primary category in step, whichever one the client sent.
    if data.get("business_types") is not None:
        data["business_types"] = chosen_business_types(data["business_types"])
        data["business_type"] = data["business_types"][0]
    elif data.get("business_type") is not None:
        rest = [t for t in (user.business_types or []) if t != data["business_type"]]
        data["business_types"] = [data["business_type"], *rest]
    if "business_entity" in data:
        check_business_entity(data["business_entity"])
    # Only a number being changed is checked, so an old one does not block saving the rest of the form.
    if data.get("business_phone") and data["business_phone"] != user.business_phone:
        require_dialable_phone(data["business_phone"])
    if "bio" in data:
        data["bio"] = " ".join((data["bio"] or "").split()) or None
    from app.services.media_cleanup import delete_media_files, removed_media, unreferenced_media

    before = [user.profile_picture_url, user.cover_image_url, *(user.gallery_urls or [])]
    for field, value in data.items():
        setattr(user, field, value)
    replaced = removed_media(before, [user.profile_picture_url, user.cover_image_url, *(user.gallery_urls or [])])
    orphaned = await unreferenced_media(db, replaced)
    await db.commit()
    delete_media_files(orphaned)
    await db.refresh(user)
    return user_to_private(user)


@router.post("/me/deletion-code")
async def send_account_deletion_code(
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    """Email the code that confirms deleting the account. A signed-in session alone cannot delete it."""
    from app.config import settings
    from app.rate_limit import enforce_rate_limit
    from app.services.account_deletion_code import mask_email, send_deletion_code

    await enforce_rate_limit(request, "account:deletion-code", identifier=str(user.id), limit=5, window_seconds=3600)
    await send_deletion_code(db, user)
    return {"sent": True, "email": mask_email(user.email), "expires_minutes": settings.account_deletion_code_expire_minutes}


@router.delete("/me")
async def delete_account(
    body: AccountDeleteRequest,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    """Delete the member's account, everything it owns, its uploaded files, and its sign-in identity.

    Only with the code emailed to the account's address, so a session left open on someone else's device is not enough.
    """
    from app.services.account_deletion import delete_account as delete_member_account
    from app.services.account_deletion_code import check_deletion_code

    await check_deletion_code(db, user, body.code)
    await delete_member_account(db, user)
    return {"deleted": True}


@router.get("/me/settings", response_model=SettingsResponse)
async def get_settings(db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    result = await db.execute(select(ProfileSettings).where(ProfileSettings.user_id == user.id))
    settings = result.scalar_one_or_none()
    if not settings:
        settings = ProfileSettings(user_id=user.id)
        db.add(settings)
        await db.commit()
        await db.refresh(settings)
    return SettingsResponse.model_validate(settings)


@router.patch("/me/settings", response_model=SettingsResponse)
async def update_settings(
    body: SettingsUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    result = await db.execute(select(ProfileSettings).where(ProfileSettings.user_id == user.id))
    settings = result.scalar_one_or_none()
    if not settings:
        settings = ProfileSettings(user_id=user.id)
        db.add(settings)
    was_public = settings.profile_public
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(settings, field, value)
    became_public = (not was_public) and settings.profile_public
    if became_public:
        pending = await db.execute(
            select(Follower).where(
                Follower.following_id == user.id,
                Follower.status == FOLLOW_PENDING,
            )
        )
        for row in pending.scalars().all():
            row.status = FOLLOW_ACCEPTED
            await create_notification(
                db,
                row.follower_id,
                user.id,
                "follow_accepted",
                f"{_display_name(user)} accepted your follow request",
                body=_display_name(user),
                link=f"/profile/{user.id}",
            )
    await db.commit()
    await db.refresh(settings)
    return SettingsResponse.model_validate(settings)


@router.get("/{user_id}/posts")
async def get_user_posts(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    viewer=Depends(get_current_user),
):
    from app.services.post_moderation import publicly_visible

    result = await db.execute(
        select(Post)
        .where(Post.user_id == user_id, publicly_visible(viewer.id), viewable_owner(Post.user_id, viewer.id))
        .order_by(Post.created_at.desc())
    )
    return [{"id": str(p.id), "content": p.content, "created_at": p.created_at.isoformat()} for p in result.scalars()]


@router.get("/me/follow-requests", response_model=list[FollowRequestResponse])
async def list_follow_requests(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    result = await db.execute(
        select(Follower)
        .where(Follower.following_id == user.id, Follower.status == FOLLOW_PENDING)
        .order_by(Follower.created_at.asc())
    )
    responses: list[FollowRequestResponse] = []
    rows = result.scalars().all()
    user_map = await load_users(db, (row.follower_id for row in rows))
    for row in rows:
        requester = user_map.get(row.follower_id)
        if not requester:
            continue
        responses.append(
            FollowRequestResponse(
                user_id=row.follower_id,
                created_at=row.created_at,
                user=user_to_public(requester),
            )
        )
    return responses


@router.post("/me/follow-requests/{follower_id}/approve")
async def approve_follow_request(
    follower_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    row = await db.scalar(
        select(Follower).where(
            Follower.follower_id == follower_id,
            Follower.following_id == user.id,
            Follower.status == FOLLOW_PENDING,
        )
    )
    if not row:
        raise HTTPException(status_code=404, detail="Follow request not found")

    requester = await db.get(User, follower_id)
    row.status = FOLLOW_ACCEPTED
    if requester:
        await create_notification(
            db,
            follower_id,
            user.id,
            "follow_accepted",
            f"{_display_name(user)} accepted your follow request",
            body=_display_name(user),
            link=f"/profile/{user.id}",
        )
    await db.commit()
    return {"status": FOLLOW_ACCEPTED}


@router.post("/me/follow-requests/{follower_id}/reject")
async def reject_follow_request(
    follower_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    row = await db.scalar(
        select(Follower).where(
            Follower.follower_id == follower_id,
            Follower.following_id == user.id,
            Follower.status == FOLLOW_PENDING,
        )
    )
    if not row:
        raise HTTPException(status_code=404, detail="Follow request not found")

    requester = await db.get(User, follower_id)
    await db.delete(row)
    if requester:
        await create_notification(
            db,
            follower_id,
            user.id,
            "follow_rejected",
            f"{_display_name(user)} declined your follow request",
            body=_display_name(user),
            link=f"/profile/{user.id}",
        )
    await db.commit()
    return {"status": "rejected"}


@router.post("/{user_id}/follow", response_model=FollowStatusResponse)
async def follow_user(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    if user_id == user.id:
        raise HTTPException(status_code=400, detail="Cannot follow yourself")

    target = await db.get(User, user_id)
    if not target or await is_blocked(db, user.id, user_id):
        raise HTTPException(status_code=404, detail="User not found")

    existing = await db.scalar(
        select(Follower).where(Follower.follower_id == user.id, Follower.following_id == user_id)
    )
    if existing:
        was_pending = existing.status == FOLLOW_PENDING
        await db.delete(existing)
        await withdraw_notification(db, user_id, user.id, ("follow", "follow_request"))
        await db.commit()
        return FollowStatusResponse(following=False, status="cancelled" if was_pending else "none")

    is_public = await _profile_is_public(db, user_id)
    status = FOLLOW_ACCEPTED if is_public else FOLLOW_PENDING
    db.add(Follower(follower_id=user.id, following_id=user_id, status=status))
    if is_public:
        await create_notification(
            db,
            user_id,
            user.id,
            "follow",
            f"{_display_name(user)} started following you",
            body=_display_name(user),
            link=f"/profile/{user.id}",
        )
        await db.commit()
        return FollowStatusResponse(following=True, status=FOLLOW_ACCEPTED)

    await create_notification(
        db,
        user_id,
        user.id,
        "follow_request",
        f"{_display_name(user)} wants to follow you",
        body=_display_name(user),
        link=f"/profile/{user.id}",
    )
    await db.commit()
    return FollowStatusResponse(following=False, status=FOLLOW_PENDING)


@router.get("/{user_id}/followers/count")
async def followers_count(user_id: uuid.UUID, db: AsyncSession = Depends(get_db), _=Depends(get_optional_user)):
    count = await db.scalar(
        select(func.count()).select_from(Follower).where(
            Follower.following_id == user_id, Follower.status == FOLLOW_ACCEPTED
        )
    )
    return {"count": count or 0}


@router.get("/{user_id}/following/count")
async def following_count(user_id: uuid.UUID, db: AsyncSession = Depends(get_db), _=Depends(get_optional_user)):
    count = await db.scalar(
        select(func.count()).select_from(Follower).where(
            Follower.follower_id == user_id, Follower.status == FOLLOW_ACCEPTED
        )
    )
    return {"count": count or 0}


@router.get("/{user_id}/posts/count")
async def posts_count(
    user_id: uuid.UUID, db: AsyncSession = Depends(get_db), viewer=Depends(get_optional_user)
):
    """How many posts the viewer can open on this profile, by the same rules as the list (GET /posts?user_id=)."""
    from app.routers.posts import visible_posts

    query = visible_posts(viewer.id if viewer else None, user_id=user_id)
    return {"count": await db.scalar(select(func.count()).select_from(query.subquery())) or 0}


async def _require_follow_list(db: AsyncSession, user_id: uuid.UUID, viewer: User | None) -> None:
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if not await can_view_profile_content(db, user_id, viewer.id if viewer else None):
        raise HTTPException(status_code=403, detail="Followers are private")


@router.get("/{user_id}/followers", response_model=list[UserPublic])
async def list_followers(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    await _require_follow_list(db, user_id, viewer)
    result = await db.execute(
        select(User)
        .join(Follower, Follower.follower_id == User.id)
        .where(
            Follower.following_id == user_id,
            Follower.status == FOLLOW_ACCEPTED,
            User.is_active.is_(True),
            not_blocked(User.id, viewer.id if viewer else None),
        )
        .order_by(Follower.created_at.desc())
        .limit(200)
    )
    return [user_to_public(u) for u in result.scalars().all()]


@router.get("/{user_id}/following", response_model=list[UserPublic])
async def list_following(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    await _require_follow_list(db, user_id, viewer)
    result = await db.execute(
        select(User)
        .join(Follower, Follower.following_id == User.id)
        .where(
            Follower.follower_id == user_id,
            Follower.status == FOLLOW_ACCEPTED,
            User.is_active.is_(True),
            not_blocked(User.id, viewer.id if viewer else None),
        )
        .order_by(Follower.created_at.desc())
        .limit(200)
    )
    return [user_to_public(u) for u in result.scalars().all()]


@router.get("/{user_id}/follow/status", response_model=FollowStatusResponse)
async def follow_status(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    if user_id == user.id:
        return FollowStatusResponse(following=False, status="none")

    existing = await db.scalar(
        select(Follower).where(Follower.follower_id == user.id, Follower.following_id == user_id)
    )
    return FollowStatusResponse(**_follow_payload(existing))


@router.post("/me/business-upgrade", response_model=BusinessUpgradeRequestResponse)
async def request_business_upgrade(
    body: BusinessUpgradeRequestCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    req = await submit_business_upgrade_request(db, user, body)
    return BusinessUpgradeRequestResponse.model_validate(req)


@router.get("/me/business-upgrade", response_model=BusinessUpgradeRequestResponse | None)
async def get_my_business_upgrade(
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    req = await get_latest_request(db, user.id)
    if not req:
        return None
    return BusinessUpgradeRequestResponse.model_validate(req)
