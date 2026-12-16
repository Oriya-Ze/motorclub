"""Synced shops: a business's products copied from its own website's public catalogue into our shop.

A system admin connects a known source to an active business account (admin console › חנויות מסונכרנות). While the
feed is on, EventBridge runs it every hour (POST /internal/feeds/sync); the admin can also run it at once.

Each run:
- reads the catalogue, and stops with an error, hiding nothing, when the answer is missing, empty, cut off, or
  when more than half of the items already imported are gone at once;
- creates at most NEW_PER_RUN new products. Their photos are copied to a private path and pass the regular scan
  (_moderate_listing) before anything is public. An item with no usable photo is not created and is reported;
- updates products whose source changed, and replaces photos that changed (the old files are deleted);
- hides items that are sold out, hidden or gone on the seller's site, and shows them again when they are back.
  A product the seller deleted is not imported again; one staff hid or rejected is never published again by the sync.

Only the catalogue fields listed in _item and _variant are read. Nothing else from the source is stored or logged.
Category and vehicle fit are set when a product is created; after that they belong to the seller.
"""

from __future__ import annotations

import asyncio
import hashlib
import io
import json
import logging
import re
import time
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation
from urllib.parse import urlsplit

import httpx
from sqlalchemy import or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.media.keys import public_storage_key
from app.models import FeedProduct, Product, ProductFeed, User

logger = logging.getLogger(__name__)

NEW_PER_RUN = 8
# The Lambda stops at 30 seconds: no new work starts after this many seconds, so the run ends in time.
WORK_BUDGET_SECONDS = 14.0
LOCK_TTL = timedelta(seconds=90)
VARIANTS_EVERY = timedelta(hours=24)
RETRY_FAILED_AFTER = timedelta(hours=6)
DAILY_VARIANT_CHECKS_PER_RUN = 20
# A catalogue answer this long is taken as cut off.
LIST_LIMIT = 500
MAX_IMAGES = 8
MAX_IMAGE_BYTES = 10 * 1024 * 1024
IMAGE_SIDE = 2000
CONCURRENCY = 6
REQUEST_TIMEOUT = httpx.Timeout(8.0, connect=4.0)
DEFAULT_CATEGORY = "spareParts"


@dataclass(frozen=True)
class Source:
    key: str
    label: str
    api_base: str
    image_base: str
    image_hosts: frozenset[str]
    # Source category id -> (make, model). The fit is set only when the item belongs to exactly one of these.
    fits: dict[int, tuple[str, str | None]] = field(default_factory=dict)


SOURCES: dict[str, Source] = {
    "dohelmoto": Source(
        key="dohelmoto",
        label="DohelMoto (dohelmoto.co.il)",
        api_base="https://k6wses9wbi.execute-api.us-east-1.amazonaws.com/prod/api",
        image_base="https://d35pjevl6g07n9.cloudfront.net",
        image_hosts=frozenset({"d35pjevl6g07n9.cloudfront.net", "dohelmoto.co.il", "i.postimg.cc"}),
        fits={
            2: ("Can-Am", "Maverick X3"),
            4: ("Polaris", None),
            6: ("Can-Am", "Maverick R"),
            7: ("Can-Am", "Renegade / Outlander"),
            8: ("Can-Am", "Maverick 1000"),
            9: ("Can-Am", "Traxter"),
        },
    ),
}


class FeedError(Exception):
    """Stops a run without hiding anything. The code is shown to the admin in plain Hebrew."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


class ItemError(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


# ---------------------------------------------------------------- text and prices

# Direction marks, isolates, zero-width characters and soft hyphens hidden in names and SKUs.
_INVISIBLE = re.compile("[­؜​-‏‪-‮⁠-⁩﻿]")
# The output wraps option names and SKUs in first-strong isolates, so a size like 32/10/15 8PLY keeps its order
# inside a right-to-left line.
FSI, PDI = "⁨", "⁩"


def clean_line(value: object, limit: int = 255) -> str:
    if not isinstance(value, str):
        return ""
    return " ".join(_INVISIBLE.sub("", value).split())[:limit]


def clean_text(value: object, limit: int = 3000) -> str:
    if not isinstance(value, str):
        return ""
    lines = [" ".join(line.split()) for line in _INVISIBLE.sub("", value).replace("\r", "").split("\n")]
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    return text[:limit]


def parse_price(value: object) -> Decimal | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        price = Decimal(str(value).strip().replace(",", ""))
    except (InvalidOperation, ValueError):
        return None
    if not price.is_finite() or price <= 0:
        return None
    return price.quantize(Decimal("0.01"))


def effective_price(price: Decimal | None, sale: Decimal | None) -> Decimal | None:
    """The sale price counts only when it is positive and below the regular price."""
    if price is not None and sale is not None and sale < price:
        return sale
    return price


def shekels(value: Decimal) -> str:
    if value == value.to_integral_value():
        return f"₪{int(value):,}"
    return f"₪{value:,.2f}"


def _iso(text: str) -> str:
    return f"{FSI}{text}{PDI}"


# ---------------------------------------------------------------- catalogue items


@dataclass
class Variant:
    name: str
    price: Decimal | None
    regular: Decimal | None  # set only while on sale
    pair: Decimal | None
    set4: Decimal | None
    sku: str
    available: bool

    def as_json(self) -> dict:
        def s(v: Decimal | None) -> str | None:
            return str(v) if v is not None else None

        return {"name": self.name, "price": s(self.price), "regular": s(self.regular), "pair": s(self.pair),
                "set4": s(self.set4), "sku": self.sku, "available": self.available}

    @classmethod
    def from_json(cls, data: dict) -> Variant:
        def d(v):
            return Decimal(v) if v is not None else None

        return cls(data["name"], d(data.get("price")), d(data.get("regular")), d(data.get("pair")),
                   d(data.get("set4")), data.get("sku") or "", bool(data.get("available")))


@dataclass
class Item:
    external_id: str
    name: str
    description: str
    price: Decimal | None
    regular: Decimal | None
    pair: Decimal | None
    set4: Decimal | None
    sku: str
    brand: str
    available: bool
    images: list[str]


def image_url(source: Source, raw: object) -> str | None:
    """An absolute https URL on one of the source's image hosts, or None."""
    if not isinstance(raw, str) or not raw.strip():
        return None
    url = raw.strip()
    if url.startswith("/uploads/"):
        url = source.image_base + url
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if parts.scheme != "https" or parts.username or parts.password or parts.port not in (None, 443):
        return None
    if (parts.hostname or "").lower() not in source.image_hosts:
        return None
    return url


def _item(source: Source, raw: object) -> Item | None:
    if not isinstance(raw, dict) or raw.get("id") is None:
        return None
    external_id = clean_line(str(raw.get("id")), 64)
    if not external_id:
        return None
    price = parse_price(raw.get("price"))
    sale = parse_price(raw.get("sale_price"))
    effective = effective_price(price, sale)
    images: list[str] = []
    for candidate in [raw.get("image_url"), *(raw.get("images") if isinstance(raw.get("images"), list) else [])]:
        url = image_url(source, candidate)
        if url and url not in images:
            images.append(url)
    return Item(
        external_id=external_id,
        name=clean_line(raw.get("name_he")) or clean_line(raw.get("name")),
        description=clean_text(raw.get("description_he")) or clean_text(raw.get("description")),
        price=effective,
        regular=price if effective is not None and price is not None and effective < price else None,
        pair=parse_price(raw.get("price_pair")),
        set4=parse_price(raw.get("price_set")),
        sku=clean_line(raw.get("sku"), 80),
        brand=clean_line(raw.get("brand"), 80),
        available=raw.get("out_of_stock") is not True and raw.get("hidden") is not True and raw.get("is_active") is not False,
        images=images[:MAX_IMAGES],
    )


def _variant(raw: object, item: Item) -> Variant | None:
    if not isinstance(raw, dict):
        return None
    name = clean_line(raw.get("name_he"), 120)
    if not name:
        return None
    price = parse_price(raw.get("price"))
    sale = parse_price(raw.get("sale_price"))
    if price is None:
        # An option without a price costs what the product costs.
        effective, regular = item.price, item.regular
    else:
        effective = effective_price(price, sale)
        regular = price if effective is not None and effective < price else None
    return Variant(
        name=name,
        price=effective,
        regular=regular,
        pair=parse_price(raw.get("price_pair")),
        set4=parse_price(raw.get("price_set")),
        sku=clean_line(raw.get("sku"), 80),
        available=raw.get("out_of_stock") is not True,
    )


@dataclass
class Listing:
    """What the product in our shop should look like."""

    name: str
    description: str | None
    price: float
    price_from: bool
    brand: str | None
    sku: str | None
    available: bool

    def digest(self, images: list[str]) -> str:
        payload = json.dumps([self.name, self.description, self.price, self.price_from, self.brand, self.sku, images],
                             ensure_ascii=False)
        return hashlib.sha256(payload.encode()).hexdigest()


def _price_line(price: Decimal | None, regular: Decimal | None, pair: Decimal | None, set4: Decimal | None,
                sku: str) -> list[str]:
    parts: list[str] = []
    if price is not None:
        parts.append(f"מחיר {shekels(price)}" + (f" (במקום {shekels(regular)})" if regular else ""))
    if pair is not None:
        parts.append(f"זוג {shekels(pair)}")
    if set4 is not None:
        parts.append(f"סט של 4 {shekels(set4)}")
    if sku:
        parts.append(f"מק״ט {_iso(sku)}")
    return parts


def build_listing(item: Item, variants: list[Variant]) -> Listing | None:
    """None when no price can be shown."""
    lines: list[str] = []
    if variants:
        available = [v for v in variants if v.available]
        priced = [v.price for v in (available or variants) if v.price is not None]
        if not priced:
            return None
        price = min(priced)
        price_from = len({v.price for v in available if v.price is not None}) > 1
        lines.append("אפשרויות ומחירים:")
        for v in variants:
            if v.available:
                lines.append(f"• {_iso(v.name)} – " + " · ".join(_price_line(v.price, v.regular, v.pair, v.set4, v.sku)))
            else:
                sku = f" · מק״ט {_iso(v.sku)}" if v.sku else ""
                lines.append(f"• {_iso(v.name)} – אזל מהמלאי{sku}")
        available_flag = item.available and bool(available)
    else:
        if item.price is None:
            return None
        price, price_from = item.price, False
        if item.regular:
            lines.append(f"מחיר מבצע {shekels(item.price)} (במקום {shekels(item.regular)})")
        extras = _price_line(None, None, item.pair, item.set4, "")
        if extras:
            lines.append("מחיר ל" + " · ".join(extras))
        available_flag = item.available
    description = "\n".join(lines)
    if item.description:
        description = f"{description}\n\n{item.description}" if description else item.description
    return Listing(
        name=item.name[:255],
        description=description[:4000] or None,
        price=float(price),
        price_from=price_from,
        brand=item.brand or None,
        sku=item.sku or None,
        available=available_flag,
    )


def fit_for(source: Source, category_ids: object) -> tuple[str | None, str | None]:
    if not isinstance(category_ids, list):
        return None, None
    groups = {int(c) for c in category_ids if isinstance(c, int | str) and str(c).isdigit() and int(c) in source.fits}
    if len(groups) != 1:
        return None, None
    return source.fits[groups.pop()]


# ---------------------------------------------------------------- fetching


class Catalogue:
    """Reads the source's public API. transport is replaced in tests."""

    def __init__(self, source: Source, transport: httpx.AsyncBaseTransport | None = None):
        self.source = source
        self.client = httpx.AsyncClient(
            timeout=REQUEST_TIMEOUT,
            follow_redirects=False,
            headers={"User-Agent": "MotorClub shop sync"},
            transport=transport,
        )
        self.gate = asyncio.Semaphore(CONCURRENCY)

    async def close(self) -> None:
        await self.client.aclose()

    async def _json(self, path: str) -> object:
        async with self.gate:
            response = await self.client.get(f"{self.source.api_base}{path}")
        if response.status_code != 200:
            raise httpx.HTTPStatusError("status", request=response.request, response=response)
        return response.json()

    async def items(self) -> list[Item]:
        try:
            data = await self._json(f"/products?limit={LIST_LIMIT}")
        except (httpx.HTTPError, ValueError) as exc:
            raise FeedError("source_unavailable") from exc
        if not isinstance(data, list):
            raise FeedError("source_unavailable")
        if not data:
            raise FeedError("source_empty")
        if len(data) >= LIST_LIMIT:
            raise FeedError("source_truncated")
        items = [item for item in (_item(self.source, raw) for raw in data) if item is not None]
        if not items:
            raise FeedError("source_empty")
        return items

    async def variants(self, item: Item) -> list[Variant]:
        try:
            data = await self._json(f"/products/{item.external_id}/variants")
        except (httpx.HTTPError, ValueError) as exc:
            raise ItemError("variants_unavailable") from exc
        if not isinstance(data, list):
            raise ItemError("variants_unavailable")
        return [v for v in (_variant(raw, item) for raw in data) if v is not None]

    async def category_ids(self, item: Item) -> object:
        try:
            data = await self._json(f"/products/{item.external_id}")
        except (httpx.HTTPError, ValueError) as exc:
            raise ItemError("details_unavailable") from exc
        return data.get("category_ids") if isinstance(data, dict) else None

    async def image(self, url: str) -> bytes | None:
        try:
            async with self.gate, self.client.stream("GET", url) as response:
                if response.status_code != 200:
                    return None
                length = response.headers.get("content-length")
                if length and length.isdigit() and int(length) > MAX_IMAGE_BYTES:
                    return None
                chunks: list[bytes] = []
                size = 0
                async for chunk in response.aiter_bytes():
                    size += len(chunk)
                    if size > MAX_IMAGE_BYTES:
                        return None
                    chunks.append(chunk)
                return b"".join(chunks)
        except httpx.HTTPError:
            return None


def prepare_image(data: bytes) -> bytes | None:
    """Decode by content, apply EXIF rotation, flatten on white, pad to a square (product photos are square in the
    shop; padding keeps the whole item in view), shrink, and re-encode as JPEG without metadata."""
    from PIL import Image, ImageOps, UnidentifiedImageError

    try:
        image = Image.open(io.BytesIO(data))
        if getattr(image, "is_animated", False):
            return None
        image = ImageOps.exif_transpose(image)
        if image.mode in ("RGBA", "LA", "P"):
            image = image.convert("RGBA")
            flat = Image.new("RGB", image.size, "white")
            flat.paste(image, mask=image.getchannel("A"))
            image = flat
        image = image.convert("RGB")
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None
    width, height = image.size
    if width < 50 or height < 50:
        return None
    if width != height:
        side = max(width, height)
        square = Image.new("RGB", (side, side), "white")
        square.paste(image, ((side - width) // 2, (side - height) // 2))
        image = square
    image.thumbnail((IMAGE_SIDE, IMAGE_SIDE))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=86, optimize=True)
    return out.getvalue()


def _store_private(business_id: uuid.UUID, data: bytes) -> str:
    import app.config as app_config
    from app.services.media_gate import write_local_bytes

    key = f"users/{business_id}/private/products/{uuid.uuid4()}.jpg"
    settings = app_config.settings
    if settings.media_storage_provider == "s3" and settings.s3_media_bucket:
        import boto3

        boto3.client("s3", region_name=settings.aws_region).put_object(
            Bucket=settings.s3_media_bucket, Key=key, Body=data, ContentType="image/jpeg"
        )
    else:
        write_local_bytes(key, data)
    return key


async def _copy_images(catalogue: Catalogue, business_id: uuid.UUID, urls: list[str]) -> dict[str, tuple[str, bytes]]:
    """Copy the photos to our storage, privately. Returns {source url: (storage key, bytes)} for those that worked."""
    downloads = await asyncio.gather(*(catalogue.image(url) for url in urls))
    copied: dict[str, tuple[str, bytes]] = {}
    for url, data in zip(urls, downloads, strict=True):
        prepared = prepare_image(data) if data else None
        if prepared is None:
            continue
        copied[url] = (await asyncio.to_thread(_store_private, business_id, prepared), prepared)
    return copied


# ---------------------------------------------------------------- the run


def blocked_by_staff(product: Product) -> bool:
    """Staff rejected it, or hid it (a sync hide sets stock_hidden). The sync then leaves it alone."""
    return product.moderation_status == "rejected" or (product.listing_status == "hidden" and not product.stock_hidden)


def apply_availability(product: Product, available: bool) -> str | None:
    """Hide a product that is not available on the seller's site; show it again when it is. Returns what changed."""
    if blocked_by_staff(product):
        return None
    if not available:
        if product.stock_hidden and product.listing_status != "published":
            return None
        product.stock_hidden = True
        if product.listing_status == "published":
            product.listing_status = "hidden"
            return "hidden"
        return None
    if not product.stock_hidden:
        return None
    product.stock_hidden = False
    if product.listing_status == "hidden" and product.moderation_status == "approved":
        product.listing_status = "published"
        return "restored"
    return None


async def acquire_lock(db: AsyncSession, feed_id: uuid.UUID, now: datetime) -> bool:
    result = await db.execute(
        update(ProductFeed)
        .where(ProductFeed.id == feed_id, or_(ProductFeed.lock_until.is_(None), ProductFeed.lock_until < now))
        .values(lock_until=now + LOCK_TTL)
        .returning(ProductFeed.id)
    )
    acquired = result.scalar_one_or_none() is not None
    await db.commit()
    return acquired


async def _release(db: AsyncSession, feed_id: uuid.UUID) -> None:
    await db.rollback()
    await db.execute(update(ProductFeed).where(ProductFeed.id == feed_id).values(lock_until=None))
    await db.commit()


class Busy(Exception):
    pass


def now_utc() -> datetime:
    return datetime.now(UTC)


async def run_feed(
    db: AsyncSession,
    feed_id: uuid.UUID,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
    now: datetime | None = None,
    clock=time.monotonic,
) -> dict:
    """One sync run. Commits after every product. Raises Busy when another run holds the lock."""
    now = now or datetime.now(UTC)
    if not await acquire_lock(db, feed_id, now):
        raise Busy()
    started = clock()
    catalogue: Catalogue | None = None
    summary = {"created": 0, "updated": 0, "hidden": 0, "restored": 0, "failed": 0, "waiting": 0,
               "stopped_early": False, "error": None}
    try:
        feed = await db.get(ProductFeed, feed_id)
        source = SOURCES.get(feed.source) if feed else None
        if feed is None or source is None:
            raise FeedError("source_unknown")
        owner = await db.get(User, feed.business_id)
        if owner is None or not owner.is_active or owner.account_type != "business":
            raise FeedError("business_inactive")
        catalogue = Catalogue(source, transport)
        items = {item.external_id: item for item in await catalogue.items()}
        await _sync(db, feed, catalogue, items, now, lambda: clock() - started > WORK_BUDGET_SECONDS, summary)
        feed = await db.get(ProductFeed, feed_id)
        feed.last_success_at = now
        feed.last_error = None
    except FeedError as exc:
        await db.rollback()
        summary["error"] = exc.code
        feed = await db.get(ProductFeed, feed_id)
        if feed is not None:
            feed.last_error = exc.code
    except Exception:
        logger.exception("product feed run failed")
        await db.rollback()
        summary["error"] = "internal"
        feed = await db.get(ProductFeed, feed_id)
        if feed is not None:
            feed.last_error = "internal"
    finally:
        if catalogue is not None:
            await catalogue.close()
    if feed is not None:
        feed.last_run_at = now
        feed.lock_until = None
        await db.commit()
    else:
        await _release(db, feed_id)
    return summary


async def _save(db: AsyncSession) -> None:
    """Commit after each product, but only when something changed: most hours nothing does."""
    if db.new or db.dirty or db.deleted:
        await db.commit()


async def _sync(db, feed: ProductFeed, catalogue: Catalogue, items: dict[str, Item], now: datetime, out_of_time,
                summary: dict) -> None:
    from app.services.media_cleanup import delete_media_files, removed_media, unreferenced_media

    # Plain values: a rollback after a failed item expires the loaded rows.
    feed_id, business_id = feed.id, feed.business_id
    rows = {row.external_id: row for row in (await db.execute(select(FeedProduct).where(FeedProduct.feed_id == feed_id))).scalars()}
    product_ids = [row.product_id for row in rows.values() if row.product_id]
    products = {p.id: p for p in (await db.execute(select(Product).where(Product.id.in_(product_ids)))).scalars()} if product_ids else {}
    linked = {ext: row for ext, row in rows.items() if row.status == "linked" and row.product_id in products}

    missing = [ext for ext in linked if ext not in items]
    if linked and len(missing) * 2 > len(linked):
        raise FeedError("source_mass_missing")

    # Options: every run for products that have them, once a day for the rest.
    # The daily checks are spread over the day's runs, oldest first.
    stale = [
        ext for ext, row in linked.items()
        if ext in items and not row.variants
        and (row.variants_checked_at is None or row.variants_checked_at < now - VARIANTS_EVERY)
    ]
    stale.sort(key=lambda ext: linked[ext].variants_checked_at or datetime.min.replace(tzinfo=UTC))
    due = [ext for ext, row in linked.items() if ext in items and row.variants] + stale[:DAILY_VARIANT_CHECKS_PER_RUN]
    fresh: dict[str, list[Variant]] = {}
    if due and not out_of_time():
        results = await asyncio.gather(*(catalogue.variants(items[ext]) for ext in due), return_exceptions=True)
        for ext, result in zip(due, results, strict=True):
            if isinstance(result, list):
                fresh[ext] = result

    # Existing products: details, photos and availability.
    for ext, row in linked.items():
        product = products[row.product_id]
        item = items.get(ext)
        if item is None:
            change = apply_availability(product, False)
            if change == "hidden":
                summary["hidden"] += 1
            await _save(db)
            continue
        if ext in fresh:
            row.variants = [v.as_json() for v in fresh[ext]]
            row.variants_checked_at = now
        variants = [Variant.from_json(v) for v in row.variants or []]
        listing = build_listing(item, variants)
        if listing is None:
            continue
        if not blocked_by_staff(product):
            # A photo's key moves from the private path to the public one once approved; compare by the public form.
            current = {public_storage_key(k): k for k in product.image_urls or []}
            known = {entry["src"]: current.get(public_storage_key(entry["key"]), entry["key"]) for entry in row.images or []}
            new_urls = [url for url in item.images if url not in known]
            digest = listing.digest(item.images)
            if digest != row.source_hash and not (new_urls and out_of_time()):
                payloads: dict[str, bytes] = {}
                copied: dict[str, tuple[str, bytes]] = {}
                if new_urls:
                    copied = await _copy_images(catalogue, business_id, new_urls)
                    known.update({url: key for url, (key, _) in copied.items()})
                    payloads = {key: data for key, data in copied.values()}
                images = [{"src": url, "key": known[url]} for url in item.images if url in known]
                before = [*(product.image_urls or [])]
                product.name = listing.name
                product.description = listing.description
                product.price = listing.price
                product.price_from = listing.price_from
                product.brand = listing.brand
                product.sku = listing.sku
                if images and [public_storage_key(e["key"]) for e in images] != [public_storage_key(k) for k in before]:
                    from app.routers.events_marketplace import _moderate_listing

                    if product.listing_status == "published":
                        product.listing_status = "pending_review"
                    product.image_urls = [e["key"] for e in images]
                    await _moderate_listing(db, product, payloads)
                    row.images = [{"src": e["src"], "key": key} for e, key in zip(images, product.image_urls, strict=True)]
                # A photo that could not be copied is tried again next run.
                row.source_hash = digest if len(copied) == len(new_urls) else None
                summary["updated"] += 1
                orphaned = await unreferenced_media(db, removed_media(before, product.image_urls or []) +
                                                    [k for k in payloads if k not in (product.image_urls or [])])
                change = apply_availability(product, listing.available)
                await db.commit()
                delete_media_files(orphaned)
            else:
                change = apply_availability(product, listing.available)
                await _save(db)
            if change:
                summary[change] += 1
        else:
            await _save(db)

    # New products, then earlier failures once in a while.
    candidates = [ext for ext, item in items.items() if item.available and ext not in rows]
    candidates.sort(key=lambda ext: (len(ext), ext))
    retry = [ext for ext, row in rows.items()
             if row.status == "failed" and ext in items and items[ext].available
             and (row.attempted_at is None or row.attempted_at < now - RETRY_FAILED_AFTER)]
    attempts = 0
    for ext in candidates + retry:
        if attempts >= NEW_PER_RUN:
            break
        if out_of_time():
            summary["stopped_early"] = True
            break
        attempts += 1
        try:
            await _create(db, feed_id, business_id, catalogue, items[ext], rows.get(ext), now)
            summary["created"] += 1
        except ItemError as exc:
            await db.rollback()
            row = await db.scalar(select(FeedProduct).where(FeedProduct.feed_id == feed_id, FeedProduct.external_id == ext))
            if row is None:
                row = FeedProduct(feed_id=feed_id, external_id=ext, status="failed")
                db.add(row)
            row.failure = exc.code
            row.attempted_at = now
            await db.commit()
            summary["failed"] += 1

    rows = list((await db.execute(select(FeedProduct).where(FeedProduct.feed_id == feed_id))).scalars())
    known_ids = {row.external_id for row in rows}
    feed = await db.get(ProductFeed, feed_id)
    feed.waiting = sum(1 for ext, item in items.items() if item.available and ext not in known_ids)
    feed.failed = [{"id": row.external_id, "reason": row.failure} for row in rows if row.status == "failed"] or None
    summary["waiting"] = feed.waiting
    await db.commit()


async def _create(db: AsyncSession, feed_id: uuid.UUID, business_id: uuid.UUID, catalogue: Catalogue, item: Item,
                  row: FeedProduct | None, now: datetime) -> None:
    from app.routers.events_marketplace import _moderate_listing

    if not item.name:
        raise ItemError("no_name")
    if not item.images:
        raise ItemError("no_image")
    variants_result, category_result = await asyncio.gather(
        catalogue.variants(item), catalogue.category_ids(item), return_exceptions=True
    )
    for result in (variants_result, category_result):
        if isinstance(result, ItemError):
            raise result
        if isinstance(result, BaseException):
            raise ItemError("details_unavailable")
    variants: list[Variant] = variants_result
    listing = build_listing(item, variants)
    if listing is None:
        raise ItemError("no_price")
    copied = await _copy_images(catalogue, business_id, item.images)
    images = [{"src": url, "key": copied[url][0]} for url in item.images if url in copied]
    if not images:
        raise ItemError("no_valid_image")
    fit_make, fit_model = fit_for(catalogue.source, category_result)
    product = Product(
        business_id=business_id,
        name=listing.name,
        description=listing.description,
        price=listing.price,
        price_from=listing.price_from,
        category=DEFAULT_CATEGORY,
        brand=listing.brand,
        sku=listing.sku,
        fit_make=fit_make,
        fit_model=fit_model,
        image_urls=[entry["key"] for entry in images],
        listing_status="draft",
        moderation_status="pending",
        stock_hidden=not listing.available,
    )
    await _moderate_listing(db, product, {key: data for key, data in copied.values()})
    db.add(product)
    await db.flush()
    if row is None:
        row = FeedProduct(feed_id=feed_id, external_id=item.external_id, status="linked")
        db.add(row)
    row.status = "linked"
    row.failure = None
    row.attempted_at = now
    row.product_id = product.id
    row.images = [{"src": e["src"], "key": key} for e, key in zip(images, product.image_urls, strict=True)]
    row.variants = [v.as_json() for v in variants]
    row.variants_checked_at = now
    row.source_hash = listing.digest(item.images)
    await db.commit()


# ---------------------------------------------------------------- admin


async def feed_status(db: AsyncSession, feed: ProductFeed) -> dict:
    from sqlalchemy import func

    owner = await db.get(User, feed.business_id)
    imported = select(FeedProduct.product_id).where(FeedProduct.feed_id == feed.id, FeedProduct.product_id.is_not(None))
    counts = dict(
        (await db.execute(
            select(Product.listing_status, func.count()).where(Product.id.in_(imported)).group_by(Product.listing_status)
        )).all()
    )
    out_of_stock = await db.scalar(
        select(func.count()).select_from(Product).where(Product.id.in_(imported), Product.stock_hidden.is_(True))
    ) or 0
    source = SOURCES.get(feed.source)
    return {
        "id": str(feed.id),
        "source": feed.source,
        "source_label": source.label if source else feed.source,
        "business": {"id": str(owner.id), "username": owner.username, "full_name": owner.full_name} if owner else None,
        "enabled": feed.enabled,
        "running": bool(feed.lock_until and feed.lock_until > datetime.now(UTC)),
        "published": int(counts.get("published", 0)),
        "in_review": int(counts.get("pending_review", 0)) + int(counts.get("draft", 0)),
        "hidden": int(counts.get("hidden", 0)),
        "out_of_stock": int(out_of_stock),
        "waiting": feed.waiting,
        "failed": feed.failed or [],
        "last_run_at": feed.last_run_at.isoformat() if feed.last_run_at else None,
        "last_success_at": feed.last_success_at.isoformat() if feed.last_success_at else None,
        "last_error": feed.last_error,
    }


async def disconnect(db: AsyncSession, feed: ProductFeed) -> dict:
    """Delete the feed with the products it imported. Does not commit; returns the files to delete after the commit."""
    from app.services.media_cleanup import unreferenced_media

    ids = list((await db.execute(
        select(FeedProduct.product_id).where(FeedProduct.feed_id == feed.id, FeedProduct.product_id.is_not(None))
    )).scalars())
    products = list((await db.execute(select(Product).where(Product.id.in_(ids)))).scalars()) if ids else []
    media = [key for p in products for key in [*(p.image_urls or []), *(p.pending_image_urls or [])]]
    for product in products:
        await db.delete(product)
    await db.delete(feed)
    orphaned = await unreferenced_media(db, media)
    return {"products": len(products), "_media": orphaned}
