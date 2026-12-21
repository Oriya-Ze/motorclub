"""A block hides two members from each other everywhere, and only the one who blocked can undo it."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, func, select

from app.database import get_engine, get_session_factory
from app.deps import get_current_user, get_user_model
from app.main import app
from app.models import (
    Comment,
    Conversation,
    DirectMessage,
    Event,
    Follower,
    Forum,
    ForumTopic,
    Group,
    GroupMember,
    GroupMessage,
    Notification,
    Post,
    Product,
    ProfileSettings,
    Story,
    User,
    UserBlock,
    Vehicle,
    VehicleFollower,
)
from tests.test_user_privacy import _person

TAG = "blocktest"


def _as(member: User | None) -> AsyncClient:
    if member is None:
        app.dependency_overrides.clear()
    else:
        app.dependency_overrides[get_user_model] = lambda: member
        app.dependency_overrides[get_current_user] = lambda: member
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://test/api/v1")


async def _drop(members: list[User], extra=()) -> None:
    app.dependency_overrides.clear()
    async with get_session_factory()() as db:
        for row in extra:
            await db.execute(delete(type(row)).where(type(row).id == row.id))
        await db.execute(delete(User).where(User.id.in_([m.id for m in members])))
        await db.commit()
    await get_engine().dispose()
    get_engine.cache_clear()
    get_session_factory.cache_clear()


async def _see(member: User, other: User, things: dict) -> dict[str, bool]:
    """Where this member meets the other one: every list and page, by name."""
    uid = str(other.id)
    async with _as(member) as c:

        async def ids(path, key="id", **params):
            res = await c.get(path, params=params)
            assert res.status_code == 200, (path, res.status_code, res.text)
            body = res.json()
            rows = body["items"] if isinstance(body, dict) and "items" in body else body
            return {str(row[key]) for row in rows}

        post, vehicle, product, event, topic = (str(things[k].id) for k in ("post", "vehicle", "product", "event", "topic"))
        shared, group = str(things["shared"].id), str(things["group"].id)
        search = (await c.get("/explore/search", params={"q": TAG})).json()
        return {
            "feed": post in await ids("/posts", limit=50),
            "profile posts": post in await ids("/posts", user_id=uid),
            "post": (await c.get(f"/posts/{post}")).status_code == 200,
            "user posts": post in await ids(f"/users/{uid}/posts"),
            "search posts": post in {p["id"] for p in search["posts"]},
            "member search": uid in await ids("/users/search", q=other.username),
            "vehicle": (await c.get(f"/garage/{vehicle}")).status_code == 200,
            "garage": vehicle in await ids(f"/garage/user/{uid}"),
            "vehicle search": vehicle in await ids("/garage/search", q="Blockmobile"),
            "shop": product in await ids("/marketplace", limit=48, q=TAG),
            "product": (await c.get(f"/marketplace/{product}")).status_code == 200,
            "stories": str(things["story"].id) in await ids("/stories"),
            "event": event in await ids("/events"),
            "topic": topic in await ids(f"/forums/{things['forum'].id}/topics"),
            "topic page": (await c.get(f"/forums/topics/{topic}")).status_code == 200,
            "comments": uid in await ids(f"/posts/{shared}/comments", key="user_id"),
            "group chat": uid in await ids(f"/groups/{group}/messages", key="user_id"),
            "group members": uid in await ids(f"/groups/{group}/members", key="user_id"),
            "conversation": str(things["conversation"].id) in await ids("/messages/conversations"),
            "messages": (await c.get(f"/messages/conversations/{things['conversation'].id}/messages")).status_code == 200,
            "businesses": uid in await ids("/businesses"),
            "business page": (await c.get(f"/business/{uid}")).status_code == 200,
            "followers list": uid in await ids(f"/users/{things['third'].id}/followers"),
            "notifications": uid
            in {n["actor"]["id"] for n in (await c.get("/notifications")).json() if n["actor"]},
        }


async def _member_with_everything(db, member: User, things: dict) -> dict:
    db.add(ProfileSettings(user_id=member.id, profile_public=True))
    rows = {
        "post": Post(user_id=member.id, content=f"{TAG} post", hashtags=[TAG]),
        "vehicle": Vehicle(user_id=member.id, make="Mazda", model="Blockmobile", image_urls=["users/x/vehicles/a.jpg"]),
        "product": Product(
            business_id=member.id, name=f"{TAG} product", price=10, category="spareParts", listing_status="published"
        ),
        "story": Story(user_id=member.id, media_url="users/x/stories/a.jpg", expires_at=datetime.now(UTC) + timedelta(hours=5)),
        "event": Event(
            creator_id=member.id, title=TAG, event_type="meetup", location="x", event_date=datetime.now(UTC) + timedelta(days=2)
        ),
        "topic": ForumTopic(forum_id=things["forum"].id, user_id=member.id, title=TAG, content="x"),
    }
    db.add_all(rows.values())
    db.add_all([
        Comment(post_id=things["shared"].id, user_id=member.id, content="hi"),
        GroupMember(group_id=things["group"].id, user_id=member.id, status="approved", role="member"),
        GroupMessage(group_id=things["group"].id, user_id=member.id, content="hi"),
        Follower(follower_id=member.id, following_id=things["third"].id, status="accepted"),
    ])
    await db.flush()
    return {**things, **rows}


@pytest.mark.asyncio
async def test_a_block_hides_both_members_from_each_other_everywhere():
    a, b, third = _person("blocker"), _person("blocked"), _person("third")
    for member in (a, b):
        member.account_type = "business"
    forum = Forum(id=uuid.uuid4(), name=f"{TAG} {uuid.uuid4().hex[:6]}")
    async with get_session_factory()() as db:
        db.add_all([a, b, third, forum])
        await db.flush()
        shared = Post(user_id=third.id, content="shared")
        group = Group(name=TAG, category="general", privacy="public", creator_id=third.id)
        conversation = Conversation(user1_id=a.id, user2_id=b.id)
        db.add_all([shared, group, conversation, ProfileSettings(user_id=third.id, profile_public=True)])
        await db.flush()
        common = {"forum": forum, "third": third, "shared": shared, "group": group, "conversation": conversation}
        things = {member.id: await _member_with_everything(db, member, common) for member in (a, b)}
        db.add_all([
            DirectMessage(conversation_id=conversation.id, sender_id=b.id, content="hello"),
            Notification(user_id=a.id, actor_id=b.id, type="like", title="x"),
            Notification(user_id=b.id, actor_id=a.id, type="like", title="x"),
            Follower(follower_id=a.id, following_id=b.id, status="accepted"),
            Follower(follower_id=b.id, following_id=a.id, status="accepted"),
            VehicleFollower(user_id=b.id, vehicle_id=things[a.id]["vehicle"].id),
        ])
        await db.commit()
    try:
        # Before: they meet everywhere, so a False afterwards comes from the block.
        for member, other in ((a, b), (b, a)):
            seen = await _see(member, other, things[other.id])
            assert all(seen.values()), [name for name, ok in seen.items() if not ok]

        async with _as(a) as c:
            assert (await c.put(f"/users/{b.id}/block")).json() == {"blocked": True}
            assert (await c.put(f"/users/{b.id}/block")).status_code == 200  # twice is one block
            assert [m["id"] for m in (await c.get("/users/me/blocks")).json()] == [str(b.id)]
            assert "email" not in (await c.get("/users/me/blocks")).json()[0]
            assert (await c.get("/notifications/unread-count")).json() == {"count": 0}

        for member, other in ((a, b), (b, a)):
            seen = await _see(member, other, things[other.id])
            assert not any(seen.values()), [name for name, ok in seen.items() if ok]

        # The third member still sees both, and so does a guest.
        for viewer in (third, None):
            async with _as(viewer) as c:
                for member in (a, b):
                    assert (await c.get(f"/posts/{things[member.id]['post'].id}")).status_code == 200
        async with _as(third) as c:
            authors = {row["user_id"] for row in (await c.get(f"/posts/{shared.id}/comments")).json()}
            assert authors == {str(a.id), str(b.id)}

        # The one who blocked can still find the profile, to undo it. The other one is told there is none.
        async with _as(a) as c:
            assert (await c.get(f"/users/{b.id}")).json()["blocked_by_me"] is True
            assert (await c.get(f"/business/{b.id}")).json()["detail"] == "blocked_by_you"
        async with _as(b) as c:
            assert (await c.get(f"/users/{a.id}")).status_code == 404
            assert (await c.get(f"/business/{a.id}")).json()["detail"] == "Business not found"
            assert (await c.get("/users/me/blocks")).json() == []
            # Undoing a block that is not theirs does nothing.
            await c.delete(f"/users/{a.id}/block")
            assert (await c.get(f"/users/{a.id}")).status_code == 404

        async with get_session_factory()() as db:
            pair = [a.id, b.id]
            assert await db.scalar(select(func.count()).select_from(UserBlock).where(UserBlock.blocker_id.in_(pair))) == 1
            assert not await db.scalar(
                select(Follower.id).where(Follower.follower_id.in_(pair), Follower.following_id.in_(pair))
            )
            assert not await db.scalar(select(VehicleFollower.id).where(VehicleFollower.user_id == b.id))

        async with _as(a) as c:
            assert (await c.delete(f"/users/{b.id}/block")).json() == {"blocked": False}
        # Everything is back except the follows (and the blocked notifications, which were only hidden, are back too).
        for member, other in ((a, b), (b, a)):
            seen = await _see(member, other, things[other.id])
            assert all(seen.values()), [name for name, ok in seen.items() if not ok]
    finally:
        await _drop([a, b, third], extra=[forum])


@pytest.mark.asyncio
async def test_a_blocked_member_cannot_reach_the_other_one():
    a, b, third = _person("quiet"), _person("loud"), _person("host")
    a.account_type = "business"
    async with get_session_factory()() as db:
        db.add_all([a, b, third])
        await db.flush()
        db.add_all([ProfileSettings(user_id=m.id, profile_public=True) for m in (a, b, third)])
        own = Post(user_id=a.id, content="a post")
        shared = Post(user_id=third.id, content="shared")
        car = Vehicle(user_id=a.id, make="Mazda", model="3")
        forsale = Product(business_id=a.id, name="car", price=5, category="vehicles", listing_status="published")
        event = Event(creator_id=a.id, title="x", event_type="meetup", location="x", event_date=datetime.now(UTC) + timedelta(days=2))
        forum = Forum(name=f"{TAG} {uuid.uuid4().hex[:6]}")
        conversation = Conversation(user1_id=b.id, user2_id=a.id)
        db.add_all([own, shared, car, event, forum, conversation])
        await db.flush()
        forsale.vehicle_id = car.id
        root = Comment(post_id=shared.id, user_id=a.id, content="root")
        topic = ForumTopic(forum_id=forum.id, user_id=a.id, title="x", content="x")
        db.add_all([forsale, root, topic, UserBlock(blocker_id=a.id, blocked_id=b.id)])
        await db.flush()
        # A third member's reply under the hidden comment.
        db.add(Comment(post_id=shared.id, user_id=third.id, parent_id=root.id, content="reply"))
        await db.commit()
    try:
        async with _as(b) as c:
            blocked_calls = {
                "message": await c.post(f"/messages/conversations/{conversation.id}/messages", json={"content": "x"}),
                "new conversation": await c.post("/messages/conversations", json={"user_id": str(a.id)}),
                "follow": await c.post(f"/users/{a.id}/follow"),
                "like": await c.post(f"/posts/{own.id}/like"),
                "save": await c.post(f"/posts/{own.id}/save"),
                "comment": await c.post(f"/posts/{own.id}/comments", json={"content": "x"}),
                "reply": await c.post(f"/posts/{shared.id}/comments", json={"content": "x", "parent_id": str(root.id)}),
                "vehicle for sale": await c.get(f"/garage/{car.id}"),
                "follow vehicle": await c.post(f"/garage/{car.id}/follow"),
                "save product": await c.put(f"/marketplace/{forsale.id}/save"),
                "join event": await c.post(f"/events/{event.id}/join"),
                "forum reply": await c.post(f"/forums/topics/{topic.id}/replies", json={"content": "x"}),
                "review": await c.post(f"/business/{a.id}/reviews", json={"rating": 1}),
            }
            for name, res in blocked_calls.items():
                assert res.status_code in (403, 404), (name, res.status_code, res.text)
            assert blocked_calls["message"].json()["detail"] == "member_unavailable"
            # The hidden comment takes the replies under it along, and the count agrees with the list.
            assert (await c.get(f"/posts/{shared.id}/comments")).json() == []
            assert (await c.get(f"/posts/{shared.id}")).json()["comments_count"] == 0
            assert next(p for p in (await c.get("/posts", params={"user_id": str(third.id)})).json())["comments_count"] == 0
            # Naming them on someone else's post does not reach them either.
            assert (await c.post(f"/posts/{shared.id}/comments", json={"content": f"hey @{a.username}"})).status_code == 200
        async with _as(a) as c:
            # The member who blocked cannot write to them without undoing it.
            assert (await c.post("/messages/conversations", json={"user_id": str(b.id)})).status_code == 403
            assert (await c.put(f"/users/{a.id}/block")).status_code == 400
            assert (await c.put(f"/users/{uuid.uuid4()}/block")).status_code == 404
        async with get_session_factory()() as db:
            assert not await db.scalar(select(Notification.id).where(Notification.user_id == a.id))
    finally:
        await _drop([a, b, third], extra=[forum])


@pytest.mark.asyncio
async def test_the_team_still_handles_reports_and_reaches_members():
    member, staff = _person("member"), _person("staff")
    staff.is_moderator = True
    async with get_session_factory()() as db:
        db.add_all([member, staff])
        await db.flush()
        post = Post(user_id=member.id, content="x")
        db.add_all([
            post,
            UserBlock(blocker_id=member.id, blocked_id=staff.id),
            Notification(user_id=member.id, actor_id=staff.id, type="moderation", title="x"),
        ])
        await db.commit()
    try:
        async with _as(staff) as c:
            assert (await c.get(f"/posts/{post.id}")).status_code == 200
            assert (await c.get(f"/users/{member.id}")).status_code == 200
        async with _as(member) as c:
            assert [n["type"] for n in (await c.get("/notifications")).json()] == ["moderation"]
        from app.routers.social import create_notification

        async with get_session_factory()() as db:
            await create_notification(db, member.id, staff.id, "business_upgrade_approved", "x")
            await create_notification(db, member.id, staff.id, "like", "x")
            await db.commit()
            kinds = set(await db.scalars(select(Notification.type).where(Notification.user_id == member.id)))
            assert kinds == {"moderation", "business_upgrade_approved"}
    finally:
        await _drop([member, staff])


@pytest.mark.asyncio
async def test_private_posts_stay_out_of_the_photo_grid_and_the_post_list():
    """Both lists skipped the privacy rule every other list applies."""
    owner, viewer = _person("private"), _person("viewer")
    async with get_session_factory()() as db:
        db.add_all([owner, viewer])
        await db.flush()
        post = Post(user_id=owner.id, content="private", image_urls=["users/x/images/a.jpg"])
        db.add_all([ProfileSettings(user_id=owner.id, profile_public=False), post])
        await db.commit()
    try:
        for member, visible in ((viewer, False), (owner, True)):
            async with _as(member) as c:
                for path in ("/explore/posts", f"/users/{owner.id}/posts"):
                    assert (str(post.id) in {p["id"] for p in (await c.get(path)).json()}) is visible, path
    finally:
        await _drop([owner, viewer])
