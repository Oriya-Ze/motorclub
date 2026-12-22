"""A visitor who is not signed in opens a business page: every tab the page loads answers, including the work
members tagged with the business, and work on a private profile stays hidden."""

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete

from app.database import get_engine, get_session_factory
from app.main import app
from app.models import ProfileSettings, User, Vehicle
from tests.test_user_privacy import _person


@pytest.mark.asyncio
async def test_guest_opens_every_tab_of_a_business_page():
    business, public_owner, private_owner = _person("guestbiz"), _person("guestworkpub"), _person("guestworkpriv")
    business.account_type = "business"
    async with get_session_factory()() as db:
        db.add_all([business, public_owner, private_owner])
        await db.flush()
        db.add_all([
            ProfileSettings(user_id=business.id, profile_public=True),
            ProfileSettings(user_id=public_owner.id, profile_public=True),
            ProfileSettings(user_id=private_owner.id, profile_public=False),
        ])
        tag = [{"shop_id": str(business.id), "name": "מערכת פליטה", "category": "exhaust"}]
        public_car = Vehicle(user_id=public_owner.id, make="Honda", model="Civic", year=2019, mod_items=tag)
        private_car = Vehicle(user_id=private_owner.id, make="Mazda", model="MX-5", year=2020, mod_items=tag)
        own_car = Vehicle(user_id=business.id, make="Toyota", model="Hilux", year=2021)
        db.add_all([public_car, private_car, own_car])
        await db.commit()
    app.dependency_overrides.clear()
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as guest:
            for path in ("", "/services", "/reviews"):
                assert (await guest.get(f"/api/v1/business/{business.id}{path}")).status_code == 200, path

            works = await guest.get(f"/api/v1/business/{business.id}/works")
            assert works.status_code == 200
            tagged = {w["vehicle_id"] for w in works.json()}
            assert str(public_car.id) in tagged
            assert str(private_car.id) not in tagged

            garage = await guest.get(f"/api/v1/garage/user/{business.id}")
            assert garage.status_code == 200
            assert [v["id"] for v in garage.json()] == [str(own_car.id)]
    finally:
        async with get_session_factory()() as db:
            await db.execute(delete(Vehicle).where(Vehicle.id.in_([public_car.id, private_car.id, own_car.id])))
            await db.execute(delete(User).where(User.id.in_([business.id, public_owner.id, private_owner.id])))
            await db.commit()
        await get_engine().dispose()
        get_engine.cache_clear()
        get_session_factory.cache_clear()
