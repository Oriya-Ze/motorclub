import uuid

import pytest
from sqlalchemy import delete, select

from app.database import get_engine, get_session_factory
from app.models import (
    BusinessReview,
    Comment,
    ContentReport,
    Conversation,
    DirectMessage,
    Forum,
    ForumReply,
    ForumTopic,
    Group,
    GroupMember,
    GroupMessage,
    ModerationAction,
    Post,
    ProfileSettings,
    User,
)
from app.services.reported_content import KINDS
from tests.conftest import reload_settings
from tests.test_user_privacy import _person
from tests.test_vehicle_listings import _client_as


@pytest.mark.asyncio
async def test_members_report_text_and_staff_remove_it(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "local")
    monkeypatch.setenv("AUTH_PROVIDER", "local")
    reload_settings()
    writer, reporter, outsider, staff = (_person(name) for name in ("writer", "reporter", "outsider", "staff"))
    staff.is_moderator = True
    ids = {name: uuid.uuid4() for name in ("post", "private_post", "hidden_comment", "conv", "group", "forum", *KINDS)}
    async with get_session_factory()() as db:
        db.add_all([writer, reporter, outsider, staff])
        await db.flush()
        db.add_all(
            [
                ProfileSettings(user_id=outsider.id, profile_public=False),
                Post(id=ids["post"], user_id=reporter.id, content="p"),
                Post(id=ids["private_post"], user_id=outsider.id, content="p"),
                Conversation(id=ids["conv"], user1_id=writer.id, user2_id=reporter.id),
                Group(id=ids["group"], name="g", creator_id=outsider.id),
                Forum(id=ids["forum"], name="f", topics_count=1),
            ]
        )
        await db.flush()
        db.add_all(
            [
                Comment(id=ids["comment"], post_id=ids["post"], user_id=writer.id, content="bad comment"),
                Comment(id=ids["hidden_comment"], post_id=ids["private_post"], user_id=writer.id, content="x"),
                DirectMessage(id=ids["message"], conversation_id=ids["conv"], sender_id=writer.id, content="bad message"),
                DirectMessage(conversation_id=ids["conv"], sender_id=writer.id, content="other words"),
                GroupMember(group_id=ids["group"], user_id=reporter.id, status="approved"),
                GroupMember(group_id=ids["group"], user_id=outsider.id, status="pending"),
                GroupMessage(id=ids["group_message"], group_id=ids["group"], user_id=writer.id, content="bad group message"),
                ForumTopic(id=ids["topic"], forum_id=ids["forum"], user_id=writer.id, title="bad title", content="bad topic"),
                BusinessReview(id=ids["review"], business_id=reporter.id, reviewer_id=writer.id, rating=1, text="bad review"),
            ]
        )
        await db.flush()
        db.add(ForumReply(id=ids["reply"], topic_id=ids["topic"], user_id=writer.id, content="bad reply"))
        await db.commit()

    def body(kind, target=None):
        return {"target_type": kind, "target_id": str(target or ids[kind]), "reason": "harassment"}

    try:
        async with _client_as(reporter) as client:
            for kind in KINDS:
                sent = await client.post("/api/v1/reports", json=body(kind))
                assert sent.status_code == 200, (kind, sent.text)
                again = await client.post("/api/v1/reports", json=body(kind))
                assert again.json()["duplicate"] is True
                assert (await client.get("/api/v1/reports/mine", params={"target_type": kind, "target_id": str(ids[kind])})).json()["reported"]
            assert (await client.post("/api/v1/reports", json=body("comment", uuid.uuid4()))).status_code == 404
            assert (await client.post("/api/v1/reports", json=body("comment", ids["hidden_comment"]))).status_code == 404
            refused = await client.request("DELETE", f"/api/v1/admin/content/comment/{ids['comment']}", json={"reason": "x"})
            assert refused.status_code == 403
        async with _client_as(outsider) as client:
            for kind in ("message", "group_message"):
                assert (await client.post("/api/v1/reports", json=body(kind))).status_code == 404, "only someone who received it"
        async with _client_as(writer) as client:
            own = await client.post("/api/v1/reports", json=body("comment"))
            assert own.status_code == 400 and own.json()["detail"] == "cannot_report_own"

        async with _client_as(staff) as client:
            items = {i["target_id"]: i for i in (await client.get("/api/v1/admin/reports?status=new")).json()["items"]}
            for kind in KINDS:
                target = items[str(ids[kind])]["target"]
                assert target["author"] == writer.username and "bad" in target["text"], kind
                assert (target["link"] is None) == (kind in ("message", "group_message"))
            assert "other words" not in str(items[str(ids["message"])])
            for kind in ("comment", "message", "group_message", "reply", "topic", "review"):
                url = f"/api/v1/admin/content/{kind}/{ids[kind]}"
                assert (await client.request("DELETE", url, json={})).status_code == 400, "a reason is required"
                assert (await client.request("DELETE", url, json={"reason": "הטרדה"})).status_code == 200
                assert (await client.request("DELETE", url, json={"reason": "הטרדה"})).status_code == 404
            assert (await client.request("DELETE", f"/api/v1/admin/content/post/{ids['post']}", json={"reason": "x"})).status_code == 404
            gone = {i["target_id"]: i for i in (await client.get("/api/v1/admin/reports?status=new")).json()["items"]}
            assert gone[str(ids["message"])]["target"] is None, "the report stays, the text does not"

        async with get_session_factory()() as db:
            for kind in KINDS:
                assert await db.get(KINDS[kind].model, ids[kind]) is None
            assert (await db.get(Forum, ids["forum"])).topics_count == 0
            logged = (await db.execute(select(ModerationAction).where(ModerationAction.actor_id == staff.id))).scalars().all()
            assert len(logged) == len(KINDS) and all(writer.username in a.reason and "bad" not in a.reason for a in logged)
    finally:
        async with get_session_factory()() as db:
            await db.execute(delete(ContentReport).where(ContentReport.reporter_id == reporter.id))
            await db.execute(delete(Forum).where(Forum.id == ids["forum"]))
            await db.execute(delete(User).where(User.id.in_([writer.id, reporter.id, outsider.id, staff.id])))
            await db.commit()
        await get_engine().dispose()
        get_engine.cache_clear()
        get_session_factory.cache_clear()
