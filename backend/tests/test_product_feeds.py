"""Synced shops (app/services/product_feeds.py): every behaviour against a fake catalogue, no network."""

import io
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import httpx
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select

from app.database import get_engine, get_session_factory
from app.deps import get_optional_user_model, get_user_model
from app.main import app
from app.models import FeedProduct, ModerationAction, Product, ProductFeed, User
from app.services import product_feeds as pf
from tests.conftest import reload_settings
from tests.test_post_publication_moderation import _token

T0 = datetime(2026, 12, 16, 10, 0, tzinfo=UTC)
API = "https://shop-api.example/api"
CDN = "https://cdn.shop.example"


def _png(color: str, size: tuple[int, int] = (120, 120)) -> bytes:
    from PIL import Image

    out = io.BytesIO()
    Image.new("RGB", size, color).save(out, "PNG")
    return out.getvalue()


class FakeShop:
    """The seller's catalogue API, held in memory. Counts requests by path."""

    def __init__(self):
        self.products: dict[int, dict] = {}
        self.variants: dict[int, list[dict]] = {}
        self.categories: dict[int, list[int]] = {}
        self.images: dict[str, bytes] = {}
        self.list_status = 200
        self.list_override: object = None
        self.requests: list[str] = []

    def add(self, pid: int, **fields) -> dict:
        product = {
            "id": pid, "name_he": f"מוצר {pid}", "name": f"Product {pid}", "description_he": f"תיאור {pid}",
            "description": None, "price": "100.00", "sale_price": None, "price_pair": None, "price_set": None,
            "image_url": f"/uploads/p{pid}.png", "images": [], "sku": f"SKU{pid}", "brand": "ACME",
            "out_of_stock": False, "hidden": False, "is_active": True, "stock": 0,
        }
        product.update(fields)
        self.products[pid] = product
        self.images.setdefault(f"{CDN}/uploads/p{pid}.png", _png("red"))
        return product

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        self.requests.append(url)
        if url.startswith(CDN):
            data = self.images.get(url)
            if data == b"redirect":
                return httpx.Response(302, headers={"location": "https://evil.example/x.png"})
            return httpx.Response(200, content=data) if data else httpx.Response(404)
        path = url.removeprefix(API)
        if path.startswith("/products?"):
            if self.list_status != 200:
                return httpx.Response(self.list_status)
            body = self.list_override if self.list_override is not None else list(self.products.values())
            return httpx.Response(200, json=body)
        parts = path.strip("/").split("/")
        pid = int(parts[1])
        if len(parts) == 3:
            return httpx.Response(200, json=self.variants.get(pid, []))
        return httpx.Response(200, json={**self.products[pid], "category_ids": self.categories.get(pid, [])})

    def count(self, fragment: str) -> int:
        return sum(1 for url in self.requests if fragment in url)


class Clock:
    def __init__(self, step: float = 0.0):
        self.t, self.step = 0.0, step

    def __call__(self) -> float:
        self.t += self.step
        return self.t


@pytest.fixture
def env(monkeypatch, tmp_path: Path):
    monkeypatch.setenv("ENVIRONMENT", "local")
    monkeypatch.setenv("AUTH_PROVIDER", "local")
    monkeypatch.setenv("MEDIA_STORAGE_PROVIDER", "local")
    monkeypatch.setenv("UPLOAD_DIR", str(tmp_path / "public"))
    monkeypatch.setenv("PRIVATE_UPLOAD_DIR", str(tmp_path / "private"))
    monkeypatch.setenv("REKOGNITION_MODE", "mock")
    monkeypatch.setenv("REKOGNITION_MOCK_DECISION", "approved")
    reload_settings()
    key = f"test{uuid.uuid4().hex[:8]}"
    source = pf.Source(key=key, label="Test shop", api_base=API, image_base=CDN,
                       image_hosts=frozenset({"cdn.shop.example"}), fits={2: ("Can-Am", "Maverick X3"), 4: ("Polaris", None)})
    monkeypatch.setitem(pf.SOURCES, key, source)
    return {"source": key, "tmp": tmp_path}


async def _setup(source: str, *, enabled: bool = True) -> tuple[User, ProductFeed]:
    tag = uuid.uuid4().hex[:8]
    owner = User(id=uuid.uuid4(), email=f"shop{tag}@example.com", username=f"shop{tag}", full_name="חנות בדיקה",
                 account_type="business", is_active=True)
    feed = ProductFeed(id=uuid.uuid4(), source=source, business_id=owner.id, enabled=enabled)
    async with get_session_factory()() as db:
        db.add(owner)
        await db.flush()
        db.add(feed)
        await db.commit()
    return owner, feed


async def _cleanup(*users: User) -> None:
    async with get_session_factory()() as db:
        await db.execute(delete(User).where(User.id.in_([u.id for u in users])))
        await db.commit()
    await get_engine().dispose()
    get_engine.cache_clear()
    get_session_factory.cache_clear()


async def _run(feed: ProductFeed, shop: FakeShop, *, now: datetime = T0, clock=None) -> dict:
    async with get_session_factory()() as db:
        return await pf.run_feed(db, feed.id, transport=httpx.MockTransport(shop.handler), now=now,
                                 clock=clock or Clock())


async def _products(feed: ProductFeed) -> dict[str, Product]:
    async with get_session_factory()() as db:
        rows = (await db.execute(select(FeedProduct).where(FeedProduct.feed_id == feed.id))).scalars().all()
        out = {}
        for row in rows:
            if row.product_id:
                out[row.external_id] = await db.get(Product, row.product_id)
        return out


async def _rows(feed: ProductFeed) -> dict[str, FeedProduct]:
    async with get_session_factory()() as db:
        rows = (await db.execute(select(FeedProduct).where(FeedProduct.feed_id == feed.id))).scalars().all()
        return {row.external_id: row for row in rows}


# ---------------------------------------------------------------- data rules


def test_text_prices_and_images_are_cleaned():
    assert pf.clean_line("  מכסה‏  וריאטור ‫X3‬ ") == "מכסה וריאטור X3"
    assert pf.clean_line("420212605+420212508 ‎") == "420212605+420212508"
    assert pf.parse_price("1,050.00") == Decimal("1050.00")
    assert pf.parse_price("0") is None and pf.parse_price("abc") is None and pf.parse_price(None) is None
    # A sale counts only when it is positive and lower.
    assert pf.effective_price(Decimal(1700), Decimal(1200)) == Decimal(1200)
    assert pf.effective_price(Decimal(1700), Decimal(1800)) == Decimal(1700)
    assert pf.effective_price(Decimal(1700), None) == Decimal(1700)

    source = pf.Source("s", "s", API, CDN, frozenset({"cdn.shop.example"}))
    assert pf.image_url(source, "/uploads/a.png") == f"{CDN}/uploads/a.png"
    assert pf.image_url(source, f"{CDN}/x.jpg") == f"{CDN}/x.jpg"
    for bad in ["http://cdn.shop.example/x.jpg", "https://evil.example/x.jpg", "https://u:p@cdn.shop.example/x",
                "https://cdn.shop.example:8443/x", "uploads/a.png", "/etc/passwd", None, 5]:
        assert pf.image_url(source, bad) is None


def test_options_price_and_description():
    source = pf.Source("s", "s", API, CDN, frozenset({"cdn.shop.example"}))
    item = pf._item(source, {"id": 105, "name_he": "קויוטה  ITP", "price": "1050.00", "sale_price": None,
                             "description_he": "מפרט", "image_url": "/uploads/a.png", "images": [],
                             "out_of_stock": False, "hidden": False, "is_active": True})
    raw = [
        {"name_he": "32/10/15 8PLY", "price": "1400.00", "price_pair": "2100", "price_set": "4200", "sku": "6P0809", "out_of_stock": False},
        {"name_he": "27/9/14 8PLY", "price": "900.00", "price_pair": "1650", "sku": "6P0810", "out_of_stock": False},
        {"name_he": "35/10/15 8PLY", "price": None, "sku": None, "out_of_stock": False},
        {"name_he": "33/10/15 8PLY", "price": "800.00", "sku": "X", "out_of_stock": True},
        {"name_he": "   ", "price": "1.00"},
    ]
    variants = [v for v in (pf._variant(r, item) for r in raw) if v]
    assert len(variants) == 4, "an option without a name is ignored"
    assert variants[2].price == Decimal("1050.00"), "an option without a price costs what the product costs"
    listing = pf.build_listing(item, variants)
    assert listing.price == 900.0, "the lowest available option, not the sold-out one"
    assert listing.price_from is True
    assert listing.available is True
    lines = listing.description.split("\n")
    assert lines[0] == "אפשרויות ומחירים:"
    assert lines[1] == "• ⁨32/10/15 8PLY⁩ – מחיר ₪1,400 · זוג ₪2,100 · סט של 4 ₪4,200 · מק״ט ⁨6P0809⁩"
    assert lines[4] == "• ⁨33/10/15 8PLY⁩ – אזל מהמלאי · מק״ט ⁨X⁩"
    assert lines[-1] == "מפרט"

    all_out = [pf.Variant("a", Decimal(5), None, None, None, "", False)]
    assert pf.build_listing(item, all_out).available is False, "all options sold out hides the product"

    same = [pf.Variant("a", Decimal(5), None, None, None, "", True), pf.Variant("b", Decimal(5), None, None, None, "", True)]
    assert pf.build_listing(item, same).price_from is False

    sale = pf._item(source, {"id": 57, "name_he": "סט", "price": "1700.00", "sale_price": "1200.00", "price_pair": "600",
                             "price_set": "1100", "image_url": "/uploads/a.png"})
    listing = pf.build_listing(sale, [])
    assert listing.price == 1200.0
    assert listing.description.startswith("מחיר מבצע ₪1,200 (במקום ₪1,700)\nמחיר לזוג ₪600 · סט של 4 ₪1,100")


def test_vehicle_fit_only_for_a_single_group():
    source = pf.Source("s", "s", API, CDN, frozenset(), fits={2: ("Can-Am", "Maverick X3"), 4: ("Polaris", None)})
    assert pf.fit_for(source, [2, 11]) == ("Can-Am", "Maverick X3")
    assert pf.fit_for(source, [4]) == ("Polaris", None)
    assert pf.fit_for(source, [2, 4]) == (None, None)
    assert pf.fit_for(source, []) == (None, None)
    assert pf.fit_for(source, None) == (None, None)


def test_images_are_padded_to_a_square_jpeg():
    from PIL import Image

    data = pf.prepare_image(_png("blue", (300, 150)))
    image = Image.open(io.BytesIO(data))
    assert image.format == "JPEG" and image.size == (300, 300)
    assert pf.prepare_image(b"not an image") is None
    assert pf.prepare_image(_png("blue", (10, 10))) is None


# ---------------------------------------------------------------- runs


@pytest.mark.asyncio
async def test_creates_in_batches_without_duplicates(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    for pid in range(1, 12):
        shop.add(pid)
    shop.add(20, image_url=None, images=[])  # no photo at all
    shop.add(21, image_url="/uploads/broken.png")  # the photo does not load
    shop.add(22, out_of_stock=True)
    shop.categories[1] = [2]
    shop.categories[2] = [2, 4]
    try:
        first = await _run(feed, shop)
        assert first["created"] == 8 and first["error"] is None, first
        products = await _products(feed)
        assert len(products) == 8
        p1 = products["1"]
        assert p1.listing_status == "published" and p1.moderation_status == "approved"
        assert p1.category == "spareParts" and p1.fit_make == "Can-Am" and p1.fit_model == "Maverick X3"
        assert products["2"].fit_make is None, "two vehicle groups: no fit"
        assert all("/private/" not in key for key in p1.image_urls), "public after the scan approved it"
        assert (env["tmp"] / "public" / p1.image_urls[0]).is_file()

        second = await _run(feed, shop, now=T0 + timedelta(hours=1))
        assert second["created"] == 3 and second["failed"] == 2, second
        products = await _products(feed)
        assert len(products) == 11
        rows = await _rows(feed)
        assert {rows["20"].failure, rows["21"].failure} == {"no_image", "no_valid_image"}
        assert "22" not in rows, "a sold-out item waits"

        third = await _run(feed, shop, now=T0 + timedelta(hours=2))
        assert third["created"] == 0 and third["failed"] == 0, "failures are retried later, not every hour"
        assert len(await _products(feed)) == 11, "no duplicates"
        async with get_session_factory()() as db:
            status = await pf.feed_status(db, await db.get(ProductFeed, feed.id))
        assert status["published"] == 11 and status["waiting"] == 0
        assert {f["id"] for f in status["failed"]} == {"20", "21"}
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_new_photos_are_private_until_the_scan(env, monkeypatch):
    monkeypatch.setenv("REKOGNITION_MOCK_DECISION", "needs_review")
    reload_settings()
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    shop.add(1)
    try:
        await _run(feed, shop)
        product = (await _products(feed))["1"]
        assert product.listing_status == "pending_review"
        assert all("/private/" in key for key in product.image_urls)
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_changes_update_but_category_and_fit_stay_with_the_seller(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    shop.add(1)
    shop.categories[1] = [4]
    try:
        await _run(feed, shop)
        product = (await _products(feed))["1"]
        async with get_session_factory()() as db:
            row = await db.get(Product, product.id)
            row.category, row.fit_make, row.fit_model = "accessories", "Yamaha", "YXZ"
            await db.commit()
        shop.products[1].update(name_he="שם  חדש‏", price="150.00")
        shop.categories[1] = [2]
        result = await _run(feed, shop, now=T0 + timedelta(hours=1))
        assert result["updated"] == 1
        product = (await _products(feed))["1"]
        assert product.name == "שם חדש" and product.price == 150.0
        assert (product.category, product.fit_make, product.fit_model) == ("accessories", "Yamaha", "YXZ")
        assert product.listing_status == "published"
        assert sum(url.endswith("/products/1") for url in shop.requests) == 1, "the details are read once, at creation"
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_sold_out_hides_and_comes_back_by_itself(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    for pid in (1, 2, 3, 4):
        shop.add(pid)
    shop.variants[3] = [{"name_he": "S", "price": "10", "out_of_stock": False}]
    try:
        await _run(feed, shop)
        shop.products[1]["out_of_stock"] = True
        shop.products[2]["hidden"] = True
        shop.variants[3] = [{"name_he": "S", "price": "10", "out_of_stock": True}]
        result = await _run(feed, shop, now=T0 + timedelta(hours=1))
        assert result["hidden"] == 3, result
        products = await _products(feed)
        for pid in ("1", "2", "3"):
            assert products[pid].listing_status == "hidden" and products[pid].stock_hidden
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            mine = await _my_products(owner)
            assert {p["id"]: p["stock_hidden"] for p in mine}[str(products["1"].id)] is True

        shop.products[1]["out_of_stock"] = False
        shop.products[2]["hidden"] = False
        shop.variants[3] = [{"name_he": "S", "price": "10", "out_of_stock": False}]
        result = await _run(feed, shop, now=T0 + timedelta(hours=2))
        assert result["restored"] == 3 and result["updated"] == 1, "1 and 2 come back though nothing else changed"
        products = await _products(feed)
        for pid in ("1", "2", "3"):
            assert products[pid].listing_status == "published" and not products[pid].stock_hidden
    finally:
        await _cleanup(owner)


async def _my_products(user: User) -> list[dict]:
    async with _client_as(user) as client:
        res = await client.get("/api/v1/marketplace/mine")
        assert res.status_code == 200, res.text
        return res.json()


@asynccontextmanager
async def _client_as(user: User):
    app.dependency_overrides[get_user_model] = lambda: user
    app.dependency_overrides[get_optional_user_model] = lambda: user
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test",
                           headers={"Authorization": f"Bearer {_token(user)}"}) as client:
        yield client
    app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_gone_items_hide_but_a_mass_disappearance_stops_the_run(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    for pid in range(1, 7):
        shop.add(pid)
    try:
        await _run(feed, shop)
        del shop.products[6]
        result = await _run(feed, shop, now=T0 + timedelta(hours=1))
        assert result["hidden"] == 1
        assert (await _products(feed))["6"].listing_status == "hidden"

        for pid in (1, 2, 3):
            del shop.products[pid]
        result = await _run(feed, shop, now=T0 + timedelta(hours=2))
        assert result["error"] == "source_mass_missing"
        products = await _products(feed)
        assert all(products[p].listing_status == "published" for p in ("1", "2", "3", "4", "5"))
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
@pytest.mark.parametrize("case", ["down", "not_a_list", "empty", "truncated"])
async def test_a_bad_catalogue_answer_hides_nothing(env, case):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    shop.add(1)
    try:
        await _run(feed, shop)
        if case == "down":
            shop.list_status = 500
        elif case == "not_a_list":
            shop.list_override = {"message": "x"}
        elif case == "empty":
            shop.list_override = []
        else:
            shop.list_override = [{**shop.products[1], "id": i} for i in range(500)]
        result = await _run(feed, shop, now=T0 + timedelta(hours=1))
        expected = {"down": "source_unavailable", "not_a_list": "source_unavailable", "empty": "source_empty",
                    "truncated": "source_truncated"}[case]
        assert result["error"] == expected
        assert (await _products(feed))["1"].listing_status == "published"
        async with get_session_factory()() as db:
            stored = await db.get(ProductFeed, feed.id)
            assert stored.last_error == expected and stored.lock_until is None
            assert stored.last_success_at == T0
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_deleted_by_seller_or_removed_by_staff_stays_out(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    for pid in (1, 2, 3):
        shop.add(pid)
    try:
        await _run(feed, shop)
        products = await _products(feed)
        async with get_session_factory()() as db:
            await db.delete(await db.get(Product, products["1"].id))  # the seller deleted it
            hidden = await db.get(Product, products["2"].id)
            hidden.listing_status, hidden.stock_hidden = "hidden", False  # staff hid it
            rejected = await db.get(Product, products["3"].id)
            rejected.moderation_status, rejected.listing_status = "rejected", "hidden"
            await db.commit()
        # Sold out and back again in between.
        for pid in (2, 3):
            shop.products[pid]["out_of_stock"] = True
        await _run(feed, shop, now=T0 + timedelta(hours=1))
        for pid in (2, 3):
            shop.products[pid]["out_of_stock"] = False
            shop.products[pid]["name_he"] = "שם אחר"
        result = await _run(feed, shop, now=T0 + timedelta(hours=2))
        assert result["created"] == 0 and result["restored"] == 0
        products = await _products(feed)
        assert "1" not in products and (await _rows(feed))["1"].product_id is None
        assert products["2"].listing_status == "hidden" and products["2"].name != "שם אחר"
        assert products["3"].listing_status == "hidden"
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_staff_hide_through_the_console_is_not_undone(env):
    owner, feed = await _setup(env["source"])
    staff = User(id=uuid.uuid4(), email=f"staff{uuid.uuid4().hex[:6]}@example.com", username=f"staff{uuid.uuid4().hex[:6]}",
                 full_name="צוות", is_active=True, is_moderator=True)
    shop = FakeShop()
    shop.add(1)
    try:
        async with get_session_factory()() as db:
            db.add(staff)
            await db.commit()
        await _run(feed, shop)
        shop.products[1]["out_of_stock"] = True
        await _run(feed, shop, now=T0 + timedelta(hours=1))
        product = (await _products(feed))["1"]
        assert product.stock_hidden
        async with _client_as(staff) as client:
            res = await client.post(f"/api/v1/admin/products/{product.id}/visibility", json={"hidden": True, "reason": "בדיקה"})
            assert res.status_code == 200, res.text
        shop.products[1]["out_of_stock"] = False
        await _run(feed, shop, now=T0 + timedelta(hours=2))
        assert (await _products(feed))["1"].listing_status == "hidden"
    finally:
        await _cleanup(owner, staff)


@pytest.mark.asyncio
async def test_replaced_photo_is_swapped_and_the_old_file_deleted(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    shop.add(1, images=["/uploads/p1b.png"])
    shop.images[f"{CDN}/uploads/p1b.png"] = _png("green")
    try:
        await _run(feed, shop)
        before = (await _products(feed))["1"].image_urls
        assert len(before) == 2
        downloads = shop.count(CDN)

        await _run(feed, shop, now=T0 + timedelta(hours=1))
        assert shop.count(CDN) == downloads, "unchanged photos are not downloaded again"

        shop.products[1]["images"] = ["/uploads/p1c.png"]
        shop.images[f"{CDN}/uploads/p1c.png"] = _png("yellow")
        result = await _run(feed, shop, now=T0 + timedelta(hours=2))
        assert result["updated"] == 1
        after = (await _products(feed))["1"]
        assert after.image_urls[0] == before[0] and after.image_urls[1] != before[1]
        assert after.listing_status == "published"
        assert not (env["tmp"] / "public" / before[1]).exists(), "the replaced file is deleted"
        assert (env["tmp"] / "public" / after.image_urls[1]).is_file()
        assert shop.count(CDN) == downloads + 1
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_options_are_checked_every_run_only_where_they_exist(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    shop.add(1)
    shop.add(2)
    shop.variants[1] = [{"name_he": "S", "price": "120", "out_of_stock": False},
                        {"name_he": "L", "price": "140", "out_of_stock": False}]
    try:
        await _run(feed, shop)
        assert (await _products(feed))["1"].price == 120.0 and (await _products(feed))["1"].price_from
        shop.variants[1][0]["price"] = "110"  # the product record itself does not change
        await _run(feed, shop, now=T0 + timedelta(hours=1))
        assert (await _products(feed))["1"].price == 110.0
        assert shop.count("/products/1/variants") == 2
        assert shop.count("/products/2/variants") == 1, "no options: not checked again within a day"
        await _run(feed, shop, now=T0 + timedelta(hours=25))
        assert shop.count("/products/2/variants") == 2
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_one_run_at_a_time_and_the_lock_expires(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    shop.add(1)
    try:
        async with get_session_factory()() as db:
            assert await pf.acquire_lock(db, feed.id, T0)
        with pytest.raises(pf.Busy):
            await _run(feed, shop, now=T0 + timedelta(seconds=30))
        result = await _run(feed, shop, now=T0 + pf.LOCK_TTL + timedelta(seconds=1))
        assert result["created"] == 1
        async with get_session_factory()() as db:
            assert (await db.get(ProductFeed, feed.id)).lock_until is None
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_no_new_work_after_the_time_budget(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    for pid in range(1, 6):
        shop.add(pid)
    try:
        result = await _run(feed, shop, clock=Clock(step=5.0))
        assert result["stopped_early"] and 0 < result["created"] < 5
        assert len(await _products(feed)) == result["created"], "each product is saved as it is made"
    finally:
        await _cleanup(owner)


@pytest.mark.asyncio
async def test_photos_only_from_allowed_hosts_and_without_redirects(env):
    owner, feed = await _setup(env["source"])
    shop = FakeShop()
    shop.add(1, image_url="https://evil.example/a.png", images=["http://cdn.shop.example/b.png"])
    shop.add(2, image_url="/uploads/moved.png")
    shop.images[f"{CDN}/uploads/moved.png"] = b"redirect"
    try:
        result = await _run(feed, shop)
        assert result["failed"] == 2
        rows = await _rows(feed)
        assert rows["1"].failure == "no_image" and rows["2"].failure == "no_valid_image"
        assert not any("evil.example" in url for url in shop.requests)
    finally:
        await _cleanup(owner)


# ---------------------------------------------------------------- admin console


@pytest.mark.asyncio
async def test_admin_connects_runs_and_disconnects(env):
    tag = uuid.uuid4().hex[:6]
    admin = User(id=uuid.uuid4(), email=f"adm{tag}@example.com", username=f"adm{tag}", full_name="מנהל",
                 is_active=True, is_admin=True)
    moderator = User(id=uuid.uuid4(), email=f"mod{tag}@example.com", username=f"mod{tag}", full_name="מודרטור",
                     is_active=True, is_moderator=True)
    member = User(id=uuid.uuid4(), email=f"mem{tag}@example.com", username=f"mem{tag}", full_name="חבר", is_active=True)
    business = User(id=uuid.uuid4(), email=f"biz{tag}@example.com", username=f"biz{tag}", full_name="עסק",
                    is_active=True, account_type="business")
    shop = FakeShop()
    shop.add(1)
    shop.add(2)
    original = pf.Catalogue.__init__

    def fake_init(self, source, transport=None):
        original(self, source, httpx.MockTransport(shop.handler))

    try:
        async with get_session_factory()() as db:
            db.add_all([admin, moderator, member, business])
            await db.commit()
        pf.Catalogue.__init__ = fake_init
        async with _client_as(moderator) as client:
            assert (await client.get("/api/v1/admin/feeds")).status_code == 403
        async with _client_as(admin) as client:
            res = await client.get("/api/v1/admin/feeds")
            assert env["source"] in {s["key"] for s in res.json()["sources"]}
            res = await client.post("/api/v1/admin/feeds", json={"source": env["source"], "username": member.username})
            assert res.json()["detail"] == "feed_business_not_found"
            res = await client.post("/api/v1/admin/feeds", json={"source": "nope", "username": business.username})
            assert res.json()["detail"] == "feed_unknown_source"
            res = await client.post("/api/v1/admin/feeds", json={"source": env["source"], "username": f"@{business.username.upper()}"})
            assert res.status_code == 200, res.text
            feed = res.json()
            assert feed["enabled"] is False, "off until turned on"
            res = await client.post("/api/v1/admin/feeds", json={"source": env["source"], "username": business.username})
            assert res.json()["detail"] == "feed_already_connected"

            res = await client.post(f"/api/v1/admin/feeds/{feed['id']}/sync")
            assert res.status_code == 200, res.text
            assert res.json()["summary"]["created"] == 2
            assert res.json()["feed"]["published"] == 2

            res = await client.patch(f"/api/v1/admin/feeds/{feed['id']}", json={"enabled": True})
            assert res.json()["enabled"] is True

            # A member's own product of the same business stays when the feed goes.
            own = Product(business_id=business.id, name="שלי", price=5, category="other", listing_status="published")
            async with get_session_factory()() as db:
                db.add(own)
                await db.commit()
                imported = [r.product_id for r in (await db.execute(select(FeedProduct))).scalars() if r.feed_id == uuid.UUID(feed["id"])]
                keys = [k for pid in imported for k in (await db.get(Product, pid)).image_urls]
            res = await client.request("DELETE", f"/api/v1/admin/feeds/{feed['id']}", json={"confirm": "wrong"})
            assert res.json()["detail"] == "feed_disconnect_confirmation"
            res = await client.request("DELETE", f"/api/v1/admin/feeds/{feed['id']}", json={"confirm": business.username})
            assert res.status_code == 200 and res.json()["products"] == 2
            async with get_session_factory()() as db:
                assert await db.get(ProductFeed, uuid.UUID(feed["id"])) is None
                for pid in imported:
                    assert await db.get(Product, pid) is None
                assert await db.get(Product, own.id) is not None
                actions = (await db.execute(select(ModerationAction.action).where(ModerationAction.target_id == feed["id"]))).scalars().all()
            assert set(actions) == {"feed_connect", "feed_sync", "feed_enable", "feed_disconnect"}
            assert keys and not any((env["tmp"] / "public" / k).exists() for k in keys), "the photos are deleted"

        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            assert (await client.post("/api/v1/internal/feeds/sync")).status_code == 404
    finally:
        pf.Catalogue.__init__ = original
        await _cleanup(admin, moderator, member, business)


def test_scheduled_event_reaches_the_internal_route():
    pytest.importorskip("mangum")  # installed only in the Lambda image
    from app import handler

    event = handler._internal_event("feed_sync", handler.INTERNAL_TASKS["feed_sync"])
    assert event["rawPath"] == "/api/v1/internal/feeds/sync" and event["motorclub_internal"] == "feed_sync"
