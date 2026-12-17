import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete

from app.database import get_engine, get_session_factory
from app.deps import get_current_user, get_user_model
from app.main import app
from app.models import Product, User
from tests.test_user_privacy import _person


@pytest.mark.asyncio
async def test_member_saves_and_unsaves_a_product():
    seller, buyer = _person("seller"), _person("buyer")
    async with get_session_factory()() as db:
        db.add_all([seller, buyer])
        await db.flush()
        shown = Product(business_id=seller.id, name="מגן מנוע", price=450, category="accessories", listing_status="published")
        draft = Product(business_id=seller.id, name="טיוטה", price=10, category="other", listing_status="draft")
        db.add_all([shown, draft])
        await db.commit()
    try:
        app.dependency_overrides[get_user_model] = lambda: buyer
        app.dependency_overrides[get_current_user] = lambda: buyer
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            assert (await client.get("/api/v1/marketplace/saved")).json() == []
            assert (await client.put(f"/api/v1/marketplace/{shown.id}/save")).json() == {"saved": True}
            # Saving twice keeps one row.
            assert (await client.put(f"/api/v1/marketplace/{shown.id}/save")).status_code == 200
            saved = (await client.get("/api/v1/marketplace/saved")).json()
            assert [p["id"] for p in saved] == [str(shown.id)]
            # A product that is not in the shop cannot be saved.
            assert (await client.put(f"/api/v1/marketplace/{draft.id}/save")).status_code == 404
            assert (await client.delete(f"/api/v1/marketplace/{shown.id}/save")).json() == {"saved": False}
            assert (await client.get("/api/v1/marketplace/saved")).json() == []

            # A saved product that leaves the shop drops out of the list.
            await client.put(f"/api/v1/marketplace/{shown.id}/save")
            async with get_session_factory()() as db:
                product = await db.get(Product, shown.id)
                product.listing_status = "hidden"
                await db.commit()
            assert (await client.get("/api/v1/marketplace/saved")).json() == []
    finally:
        app.dependency_overrides.clear()
        async with get_session_factory()() as db:
            await db.execute(delete(User).where(User.id.in_([seller.id, buyer.id])))
            await db.commit()
        await get_engine().dispose()
        get_engine.cache_clear()
        get_session_factory.cache_clear()
