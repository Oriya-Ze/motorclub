import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.logging_config import get_logger
from app.deps import get_optional_user_model, get_user_model, load_users, user_to_public
from app.media.image_assets import image_media_for_keys
from app.media.video_assets import build_video_media_map
from app.models import Post, Product, User, Vehicle, VehicleFollower
from app.routers.social import create_notification, withdraw_notification
from app.schemas import (
    PostResponse,
    VehicleCreate,
    VehicleDetailResponse,
    VehicleFollowResponse,
    VehicleModItem,
    VehicleModShop,
    VehicleResponse,
    VehicleSaleListing,
    VehicleUpdate,
)
from app.services.vehicle_brands import canonical_make, make_match_names, make_search_terms
from app.services.blocks import is_blocked
from app.services.visibility import can_view_profile_content, viewable_owner, viewable_owner_ids
from app.text_search import escape_like

logger = get_logger(__name__)

router = APIRouter(prefix="/garage", tags=["garage"])

MOD_CATEGORIES = {"engine", "suspension", "exterior", "audio", "other"}


def _plain(value):
    """Compare text the way it is stored: surrounding spaces and empty text do not count as a change."""
    return _blank_to_none(value) if isinstance(value, str) else value


def _blank_to_none(value: str | None) -> str | None:
    if value is None:
        return None
    trimmed = value.strip()
    return trimmed or None


def _normalize_mod_items(items: list[VehicleModItem] | list[dict] | None) -> list[dict]:
    out: list[dict] = []
    for raw in items or []:
        item = raw if isinstance(raw, VehicleModItem) else VehicleModItem.model_validate(raw)
        name = (item.name or "").strip()
        if not name:
            continue
        category = item.category if item.category in MOD_CATEGORIES else "other"
        brand = _blank_to_none(item.brand)
        out.append(
            {
                "id": item.id or str(uuid.uuid4()),
                "category": category,
                "name": name[:120],
                "brand": brand[:80] if brand else None,
                "shop_id": str(item.shop_id) if item.shop_id else None,
            }
        )
        if len(out) >= 30:
            break
    return out


def _shop_uuid(raw: object | None) -> uuid.UUID | None:
    if not raw:
        return None
    try:
        return uuid.UUID(str(raw))
    except ValueError:
        return None


def _legacy_mod_items(mods: str | None) -> list[dict]:
    text = (mods or "").strip()
    if not text:
        return []
    return [{"id": "legacy", "category": "other", "name": text, "brand": None, "shop_id": None}]


def _mods_summary(items: list[dict]) -> str | None:
    names = [item["name"] for item in items if item.get("name")]
    return " · ".join(names) if names else None


def _raw_mod_items(v: Vehicle) -> list[dict]:
    stored = v.mod_items if isinstance(v.mod_items, list) else []
    return stored or _legacy_mod_items(v.mods)


async def _hydrate_mod_items(db: AsyncSession, items: list[dict]) -> list[VehicleModItem]:
    shop_ids: list[uuid.UUID] = []
    for item in items:
        raw = item.get("shop_id")
        if not raw:
            continue
        try:
            shop_ids.append(uuid.UUID(str(raw)))
        except ValueError:
            continue
    shops: dict[uuid.UUID, User] = {}
    if shop_ids:
        result = await db.execute(
            select(User).where(User.id.in_(shop_ids), User.account_type == "business", User.is_active == True)
        )
        shops = {user.id: user for user in result.scalars().all()}

    hydrated: list[VehicleModItem] = []
    for item in items:
        shop = None
        shop_id = None
        raw = item.get("shop_id")
        if raw:
            try:
                shop_id = uuid.UUID(str(raw))
            except ValueError:
                shop_id = None
        if shop_id and shop_id in shops:
            user = shops[shop_id]
            shop = VehicleModShop(
                id=user.id,
                full_name=user.full_name,
                username=user.username,
                account_type=user.account_type,
                business_type=user.business_type,
                profile_picture_url=user.profile_picture_url,
            )
        else:
            shop_id = None
        name = (item.get("name") or "").strip()
        if not name:
            continue
        hydrated.append(
            VehicleModItem(
                id=str(item.get("id") or uuid.uuid4()),
                category=item.get("category") if item.get("category") in MOD_CATEGORIES else "other",
                name=name,
                brand=item.get("brand"),
                shop_id=shop_id,
                shop=shop,
            )
        )
    return hydrated


async def _vehicle_response(db: AsyncSession, v: Vehicle, *, with_shops: bool = False) -> VehicleResponse:
    items = _raw_mod_items(v)
    clips = [key for key in (v.walkaround_url, v.sound_url) if key]
    return VehicleResponse(
        id=v.id,
        user_id=v.user_id,
        make=canonical_make(v.make) or v.make,
        model=v.model,
        year=v.year,
        trim=v.trim,
        color=v.color,
        engine=v.engine,
        description=v.description,
        mods=v.mods or _mods_summary(items),
        nickname=v.nickname,
        walkaround_url=v.walkaround_url,
        sound_url=v.sound_url,
        mod_items=await _hydrate_mod_items(db, items) if with_shops else [
            VehicleModItem(
                id=str(item.get("id") or uuid.uuid4()),
                category=item.get("category") if item.get("category") in MOD_CATEGORIES else "other",
                name=item.get("name") or "",
                brand=item.get("brand"),
        shop_id=_shop_uuid(item.get("shop_id")),
            )
            for item in items
            if item.get("name")
        ],
        image_urls=v.image_urls,
        image_media=await image_media_for_keys(db, v.image_urls),
        video_media=list((await build_video_media_map(db, clips)).values()) if clips else None,
        is_primary=v.is_primary,
        registry_verified=bool(v.registry_verified),
        created_at=v.created_at,
    )


async def _detail(db: AsyncSession, vehicle: Vehicle, owner: User, viewer: User | None) -> VehicleDetailResponse:
    base = await _vehicle_response(db, vehicle, with_shops=True)
    follower_count = await db.scalar(
        select(func.count()).select_from(VehicleFollower).where(VehicleFollower.vehicle_id == vehicle.id)
    )
    is_following = False
    if viewer:
        is_following = await db.scalar(
            select(VehicleFollower.id).where(
                VehicleFollower.vehicle_id == vehicle.id, VehicleFollower.user_id == viewer.id
            )
        ) is not None
    listing = await db.scalar(select(Product).where(Product.vehicle_id == vehicle.id))
    is_owner = viewer is not None and viewer.id == vehicle.user_id
    # Others see only a live listing; the owner also sees one the staff took down, so it is not listed again.
    show_listing = listing is not None and (is_owner or listing.listing_status == "published")
    return VehicleDetailResponse(
        **base.model_dump(),
        owner=user_to_public(owner),
        follower_count=int(follower_count or 0),
        is_following=is_following,
        sale_listing=VehicleSaleListing(
            id=listing.id,
            price=listing.price,
            description=listing.description,
            listing_status=listing.listing_status,
        )
        if show_listing
        else None,
    )


async def _visible_vehicle(
    db: AsyncSession, vehicle_id: uuid.UUID, viewer: User | None, *, card_for_sale: bool = False
) -> tuple[Vehicle, User]:
    vehicle = await db.get(Vehicle, vehicle_id)
    if not vehicle:
        raise HTTPException(status_code=404, detail="Vehicle not found")
    owner = await db.get(User, vehicle.user_id)
    # A block closes the card even while the vehicle is for sale.
    if not owner or await is_blocked(db, viewer.id if viewer else None, owner.id):
        raise HTTPException(status_code=404, detail="Vehicle not found")
    if not await can_view_profile_content(db, owner.id, viewer.id if viewer else None):
        # Listing a vehicle for sale publishes its card, as the shop links to it, even from a private profile.
        # Only the card: the vehicle's posts and followers keep the profile's privacy.
        for_sale = card_for_sale and await db.scalar(
            select(Product.id).where(Product.vehicle_id == vehicle.id, Product.listing_status == "published")
        )
        if not for_sale:
            raise HTTPException(status_code=404, detail="Vehicle not found")
    return vehicle, owner


async def _unset_other_primaries(db: AsyncSession, user_id: uuid.UUID, keep_id: uuid.UUID) -> None:
    result = await db.execute(
        select(Vehicle).where(Vehicle.user_id == user_id, Vehicle.is_primary == True, Vehicle.id != keep_id)
    )
    for other in result.scalars().all():
        other.is_primary = False


def _apply_mod_items(vehicle: Vehicle, items: list[VehicleModItem] | None) -> None:
    normalized = _normalize_mod_items(items)
    vehicle.mod_items = normalized
    vehicle.mods = _mods_summary(normalized)


@router.get("/my", response_model=list[VehicleResponse])
async def my_garage(db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    result = await db.execute(
        select(Vehicle).where(Vehicle.user_id == user.id).order_by(Vehicle.is_primary.desc(), Vehicle.created_at.desc())
    )
    return [await _vehicle_response(db, v) for v in result.scalars().all()]


@router.get("/user/{user_id}", response_model=list[VehicleResponse])
async def user_garage(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    owner = await db.get(User, user_id)
    if not owner:
        raise HTTPException(status_code=404, detail="User not found")
    if not await can_view_profile_content(db, owner.id, viewer.id if viewer else None):
        return []
    result = await db.execute(
        select(Vehicle).where(Vehicle.user_id == user_id).order_by(Vehicle.is_primary.desc())
    )
    return [await _vehicle_response(db, v) for v in result.scalars().all()]


# Details that come from the Ministry of Transport registry when a vehicle is added by plate; nobody can change them.
REGISTRY_FIELDS = ("make", "model", "year", "trim", "engine", "color")


async def _registry_details(request: Request, user: User, plate: str):
    """Look the plate up on the server, so a vehicle marked as verified never carries details the client made up."""
    from app.rate_limit import enforce_rate_limit
    from app.services import plate_lookup

    number = plate_lookup.normalize_plate(plate)
    if not number:
        raise HTTPException(status_code=400, detail="plate_invalid")
    await enforce_rate_limit(request, "vehicle:plate", identifier=str(user.id), limit=30, window_seconds=3600)
    try:
        found = await plate_lookup.lookup_plate(number)
    except plate_lookup.PlateLookupUnavailable as exc:
        raise HTTPException(status_code=503, detail="plate_lookup_unavailable") from exc
    if not found or not found.make or not found.model:
        raise HTTPException(status_code=404, detail="plate_not_found")
    return number, found


@router.post("", response_model=VehicleResponse)
async def create_vehicle(
    body: VehicleCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    data = body.model_dump(exclude={"mod_items", "nickname", "plate", "save_plate"})
    verified = bool(body.plate and body.plate.strip())
    found = None
    if verified:
        number, found = await _registry_details(request, user, body.plate)
        registry = {
            "make": found.make, "model": found.model, "year": found.year,
            "trim": found.trim, "engine": found.engine, "color": found.color,
        }
        # The registry wins; a colour the registry does not record (motorcycles, heavy vehicles) is the owner's.
        data.update({field: value for field, value in registry.items() if value or field != "color"})
    if not (data.get("make") or "").strip() or not (data.get("model") or "").strip():
        raise HTTPException(status_code=422, detail="make_and_model_required")
    data["make"] = canonical_make(data["make"]) or data["make"]
    vehicle = Vehicle(user_id=user.id, **data, nickname=_blank_to_none(body.nickname), registry_verified=verified)
    if body.mod_items is not None:
        _apply_mod_items(vehicle, body.mod_items)
    db.add(vehicle)
    await db.flush()
    if vehicle.is_primary:
        await _unset_other_primaries(db, user.id, vehicle.id)
    if found is not None and body.save_plate:
        # The owner agreed to keep the plate for the vehicle passport (test date, recalls, reminders).
        from app.routers.vehicle_passport import store_plate
        from app.services.vehicle_secrets import VehicleKeyUnavailable

        try:
            await store_plate(db, vehicle, number, found)
        except VehicleKeyUnavailable:
            logger.error("Vehicle data key unavailable; vehicle %s added without its plate", vehicle.id)
            vehicle.plate_encrypted = None
    await db.commit()
    await db.refresh(vehicle)
    return await _vehicle_response(db, vehicle, with_shops=True)


@router.patch("/{vehicle_id}", response_model=VehicleResponse)
async def update_vehicle(
    vehicle_id: uuid.UUID,
    body: VehicleUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    vehicle = await db.get(Vehicle, vehicle_id)
    if not vehicle or vehicle.user_id != user.id:
        raise HTTPException(status_code=404, detail="Vehicle not found")

    from app.services.media_cleanup import delete_media_files, removed_media, unreferenced_media

    before = [*(vehicle.image_urls or []), vehicle.walkaround_url, vehicle.sound_url]
    data = body.model_dump(exclude_unset=True)
    data.pop("mod_items", None)
    if "nickname" in data:
        data["nickname"] = _blank_to_none(data["nickname"])
    if "walkaround_url" in data:
        data["walkaround_url"] = _blank_to_none(data["walkaround_url"])
    if "sound_url" in data:
        data["sound_url"] = _blank_to_none(data["sound_url"])
    if "make" in data and data["make"]:
        data["make"] = canonical_make(data["make"]) or data["make"]
    if vehicle.registry_verified:
        # Sending the same value back is fine (the edit form sends every field); changing it is not.
        changed = [field for field in REGISTRY_FIELDS if field in data and _plain(data[field]) != _plain(getattr(vehicle, field))]
        if changed:
            raise HTTPException(status_code=400, detail="vehicle_details_locked")
    for field, value in data.items():
        setattr(vehicle, field, value)
    if "mod_items" in body.model_fields_set:
        _apply_mod_items(vehicle, body.mod_items)
    if data.get("is_primary"):
        await _unset_other_primaries(db, user.id, vehicle.id)
    replaced = removed_media(before, [*(vehicle.image_urls or []), vehicle.walkaround_url, vehicle.sound_url])
    orphaned = await unreferenced_media(db, replaced)
    await db.commit()
    delete_media_files(orphaned)
    await db.refresh(vehicle)
    return await _vehicle_response(db, vehicle, with_shops=True)


@router.delete("/{vehicle_id}")
async def delete_vehicle(
    vehicle_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    vehicle = await db.get(Vehicle, vehicle_id)
    if not vehicle or vehicle.user_id != user.id:
        raise HTTPException(status_code=404, detail="Vehicle not found")
    from app.services.media_cleanup import delete_media_files, unreferenced_media

    from app.models import VehicleDocument
    from app.services.vehicle_documents import delete_document_objects

    media = [*(vehicle.image_urls or []), vehicle.walkaround_url, vehicle.sound_url]
    document_keys = (
        await db.execute(select(VehicleDocument.storage_key).where(VehicleDocument.vehicle_id == vehicle.id))
    ).scalars().all()
    await db.delete(vehicle)
    # The passport's reminders lead to the vehicle; without it they would open a missing page.
    from sqlalchemy import delete as sql_delete

    from app.models import Notification

    await db.execute(
        sql_delete(Notification).where(
            Notification.type == "vehicle_reminder", Notification.link.like(f"/vehicles/{vehicle.id}?%")
        )
    )
    orphaned = await unreferenced_media(db, media)
    await db.commit()
    delete_media_files(orphaned)
    delete_document_objects(list(document_keys))
    return {"deleted": True}


@router.get("/search", response_model=list[VehicleDetailResponse])
async def search_vehicles(
    q: str = Query(min_length=1, max_length=80),
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    q = q.strip()
    terms = make_search_terms(q)
    make_filters = [Vehicle.make.ilike(f"%{escape_like(term)}%") for term in terms]
    pattern = f"%{escape_like(q)}%"
    result = await db.execute(
        select(Vehicle).where(
            or_(
                *make_filters,
                Vehicle.model.ilike(pattern),
                Vehicle.trim.ilike(pattern),
                Vehicle.nickname.ilike(pattern),
            )
        ).limit(40)
    )
    rows = result.scalars().all()
    user_map = await load_users(db, (vehicle.user_id for vehicle in rows))
    viewable = await viewable_owner_ids(db, user_map, viewer.id if viewer else None)
    items: list[VehicleDetailResponse] = []
    for vehicle in rows:
        owner = user_map.get(vehicle.user_id)
        if not owner or owner.id not in viewable:
            continue
        items.append(await _detail(db, vehicle, owner, viewer))
        if len(items) >= 20:
            break
    return items


@router.get("/{vehicle_id}/posts", response_model=list[PostResponse])
async def get_vehicle_posts(
    vehicle_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
    limit: int = Query(default=30, ge=1, le=50),
):
    await _visible_vehicle(db, vehicle_id, viewer)
    from app.routers.posts import _batch_post_responses
    from app.services.post_moderation import publicly_visible

    result = await db.execute(
        select(Post)
        .where(
            Post.vehicle_id == vehicle_id,
            publicly_visible(viewer.id if viewer else None),
            viewable_owner(Post.user_id, viewer.id if viewer else None),
        )
        .order_by(Post.created_at.desc()).limit(limit)
    )
    posts = result.scalars().all()
    return await _batch_post_responses(db, posts, viewer.id if viewer else None)


@router.get("/{vehicle_id}/similar", response_model=list[VehicleDetailResponse])
async def similar_vehicles(
    vehicle_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    vehicle, _owner = await _visible_vehicle(db, vehicle_id, viewer)
    year_distance = func.abs(func.coalesce(Vehicle.year, vehicle.year or 0) - (vehicle.year or 0))
    make_names = [item.lower() for item in make_match_names(vehicle.make)]
    result = await db.execute(
        select(Vehicle)
        .where(
            Vehicle.id != vehicle.id,
            func.lower(Vehicle.make).in_(make_names or [vehicle.make.lower()]),
            func.lower(Vehicle.model) == vehicle.model.lower(),
        )
        .order_by(year_distance, Vehicle.created_at.desc())
        .limit(24)
    )
    rows = result.scalars().all()
    user_map = await load_users(db, (other.user_id for other in rows))
    viewable = await viewable_owner_ids(db, user_map, viewer.id if viewer else None)
    items: list[VehicleDetailResponse] = []
    for other in rows:
        owner = user_map.get(other.user_id)
        if not owner or owner.id not in viewable:
            continue
        items.append(await _detail(db, other, owner, viewer))
        if len(items) >= 8:
            break
    return items


@router.post("/{vehicle_id}/follow", response_model=VehicleFollowResponse)
async def follow_vehicle(
    vehicle_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    vehicle, owner = await _visible_vehicle(db, vehicle_id, user)
    if owner.id == user.id:
        raise HTTPException(status_code=400, detail="Cannot follow your own vehicle")
    existing = await db.scalar(
        select(VehicleFollower).where(VehicleFollower.vehicle_id == vehicle.id, VehicleFollower.user_id == user.id)
    )
    if not existing:
        db.add(VehicleFollower(vehicle_id=vehicle.id, user_id=user.id))
        label = vehicle.nickname or f"{vehicle.make} {vehicle.model}"
        await create_notification(
            db,
            owner.id,
            user.id,
            "vehicle_follow",
            f"{user.full_name} started following {label}",
            body=user.full_name,
            link=f"/vehicles/{vehicle.id}",
        )
        await db.commit()
    count = await db.scalar(
        select(func.count()).select_from(VehicleFollower).where(VehicleFollower.vehicle_id == vehicle.id)
    )
    return VehicleFollowResponse(following=True, follower_count=int(count or 0))


@router.delete("/{vehicle_id}/follow", response_model=VehicleFollowResponse)
async def unfollow_vehicle(
    vehicle_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    vehicle, owner = await _visible_vehicle(db, vehicle_id, user)
    existing = await db.scalar(
        select(VehicleFollower).where(VehicleFollower.vehicle_id == vehicle.id, VehicleFollower.user_id == user.id)
    )
    if existing:
        await db.delete(existing)
        await withdraw_notification(db, owner.id, user.id, ("vehicle_follow",), f"/vehicles/{vehicle.id}")
        await db.commit()
    count = await db.scalar(
        select(func.count()).select_from(VehicleFollower).where(VehicleFollower.vehicle_id == vehicle.id)
    )
    return VehicleFollowResponse(following=False, follower_count=int(count or 0))


@router.get("/{vehicle_id}", response_model=VehicleDetailResponse)
async def get_vehicle(
    vehicle_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    viewer: User | None = Depends(get_optional_user_model),
):
    vehicle, owner = await _visible_vehicle(db, vehicle_id, viewer, card_for_sale=True)
    return await _detail(db, vehicle, owner, viewer)
