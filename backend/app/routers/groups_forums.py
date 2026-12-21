import uuid

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.deps import get_current_user, get_optional_user, get_user_model, load_users, user_to_public
from app.models import Forum, ForumReply, ForumTopic, Group, GroupMember, GroupMessage, User
from app.routers.social import create_notification
from app.services.blocks import blocked_among, is_blocked, not_blocked
from app.schemas import (
    ForumReplyCreate,
    ForumReplyResponse,
    ForumResponse,
    ForumTopicCreate,
    ForumTopicResponse,
    GroupCreate,
    GroupMemberResponse,
    GroupMemberRoleUpdate,
    GroupMessageCreate,
    GroupMessageResponse,
    GroupResponse,
)

groups_router = APIRouter(prefix="/groups", tags=["groups"])
forums_router = APIRouter(prefix="/forums", tags=["forums"])


async def _group_membership(db: AsyncSession, group_id: uuid.UUID, user_id: uuid.UUID) -> GroupMember | None:
    return await db.scalar(
        select(GroupMember).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == user_id,
            GroupMember.status == "approved",
        )
    )


async def _raw_membership(db: AsyncSession, group_id: uuid.UUID, user_id: uuid.UUID) -> GroupMember | None:
    return await db.scalar(
        select(GroupMember).where(GroupMember.group_id == group_id, GroupMember.user_id == user_id)
    )


def _is_manager(role: str | None) -> bool:
    return role in ("owner", "admin")


async def _notify_group_managers(
    db: AsyncSession,
    group: Group,
    actor_id: uuid.UUID,
    ntype: str,
    title: str,
    body: str | None = None,
) -> None:
    result = await db.execute(
        select(GroupMember.user_id).where(
            GroupMember.group_id == group.id,
            GroupMember.status == "approved",
            GroupMember.role.in_(("owner", "admin")),
            GroupMember.user_id != actor_id,
        )
    )
    for (manager_id,) in result.all():
        await create_notification(
            db,
            manager_id,
            actor_id,
            ntype,
            title,
            body=body,
            link=f"/groups/{group.id}",
        )


async def _group_response(db: AsyncSession, group: Group, user_id: uuid.UUID) -> GroupResponse:
    count = await db.scalar(
        select(func.count()).select_from(GroupMember).where(
            GroupMember.group_id == group.id, GroupMember.status == "approved"
        )
    )
    membership = await _group_membership(db, group.id, user_id)
    raw = membership or await _raw_membership(db, group.id, user_id)
    my_role = membership.role if membership else None
    can_manage = _is_manager(my_role)
    pending_count = 0
    if can_manage:
        pending_count = await db.scalar(
            select(func.count()).select_from(GroupMember).where(
                GroupMember.group_id == group.id, GroupMember.status == "pending"
            )
        ) or 0
    return GroupResponse(
        id=group.id,
        name=group.name,
        description=group.description,
        category=group.category,
        privacy=group.privacy or "public",
        creator_id=group.creator_id,
        members_count=count or 0,
        is_member=membership is not None,
        my_status=raw.status if raw else None,
        my_role=my_role,
        can_manage=can_manage,
        pending_count=pending_count,
        created_at=group.created_at,
    )


@groups_router.get("", response_model=list[GroupResponse])
async def list_groups(db: AsyncSession = Depends(get_db), user: User = Depends(get_user_model)):
    result = await db.execute(select(Group).order_by(Group.created_at.desc()))
    groups = result.scalars().all()
    return [await _group_response(db, g, user.id) for g in groups]


@groups_router.post("", response_model=GroupResponse)
async def create_group(
    body: GroupCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    privacy = body.privacy if body.privacy in ("public", "closed") else "public"
    group = Group(
        name=body.name,
        description=body.description,
        category=body.category,
        privacy=privacy,
        creator_id=user.id,
    )
    db.add(group)
    await db.flush()
    db.add(GroupMember(group_id=group.id, user_id=user.id, status="approved", role="owner"))
    await db.commit()
    await db.refresh(group)
    return await _group_response(db, group, user.id)


@groups_router.get("/{group_id}", response_model=GroupResponse)
async def get_group(
    group_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    group = await db.get(Group, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")
    return await _group_response(db, group, user.id)


@groups_router.get("/{group_id}/members", response_model=list[GroupMemberResponse])
async def list_group_members(
    group_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    actor = await _group_membership(db, group_id, user.id)
    if not actor:
        raise HTTPException(status_code=403, detail="Join the group to view members")

    result = await db.execute(
        select(GroupMember)
        .where(GroupMember.group_id == group_id, GroupMember.status == "approved")
        .order_by(GroupMember.joined_at.asc())
    )
    members = result.scalars().all()
    if not _is_manager(actor.role):
        # Managers keep the whole list, or they could not remove a member they blocked.
        blocked = await blocked_among(db, user.id, (member.user_id for member in members))
        members = [member for member in members if member.user_id not in blocked]
    responses: list[GroupMemberResponse] = []
    user_map = await load_users(db, (member.user_id for member in members))
    for member in members:
        member_user = user_map.get(member.user_id)
        if not member_user:
            continue
        responses.append(
            GroupMemberResponse(
                user_id=member.user_id,
                role=member.role,
                joined_at=member.joined_at,
                user=user_to_public(member_user),
            )
        )
    return responses


@groups_router.post("/{group_id}/join")
async def join_group(
    group_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    group = await db.get(Group, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    existing = await _raw_membership(db, group_id, user.id)
    if existing:
        return {"status": existing.status}

    status = "pending" if (group.privacy or "public") == "closed" else "approved"
    member = GroupMember(group_id=group_id, user_id=user.id, status=status)
    db.add(member)
    if status == "pending":
        await _notify_group_managers(
            db,
            group,
            user.id,
            "group_join_request",
            f"{user.full_name} requested to join {group.name}",
            body=group.name,
        )
    await db.commit()
    return {"status": status}


@groups_router.post("/{group_id}/leave")
async def leave_group(
    group_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    group = await db.get(Group, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    membership = await _raw_membership(db, group_id, user.id)
    if not membership:
        raise HTTPException(status_code=400, detail="You are not a member of this group")

    if membership.role == "owner" and membership.status == "approved":
        raise HTTPException(status_code=400, detail="Group owners cannot leave. Delete the group instead.")

    was_pending = membership.status == "pending"
    await db.delete(membership)
    await db.commit()
    return {"status": "cancelled" if was_pending else "left"}


@groups_router.delete("/{group_id}")
async def delete_group(
    group_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    membership = await _group_membership(db, group_id, user.id)
    if not membership or membership.role != "owner":
        raise HTTPException(status_code=403, detail="Only the group owner can delete the group")

    group = await db.get(Group, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    await db.delete(group)
    await db.commit()
    return {"deleted": True}


@groups_router.get("/{group_id}/join-requests", response_model=list[GroupMemberResponse])
async def list_join_requests(
    group_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    actor = await _group_membership(db, group_id, user.id)
    if not actor or not _is_manager(actor.role):
        raise HTTPException(status_code=403, detail="Only group managers can view join requests")

    result = await db.execute(
        select(GroupMember)
        .where(GroupMember.group_id == group_id, GroupMember.status == "pending")
        .order_by(GroupMember.joined_at.asc())
    )
    responses: list[GroupMemberResponse] = []
    rows = result.scalars().all()
    user_map = await load_users(db, (member.user_id for member in rows))
    for member in rows:
        member_user = user_map.get(member.user_id)
        if not member_user:
            continue
        responses.append(
            GroupMemberResponse(
                user_id=member.user_id,
                role=member.role,
                joined_at=member.joined_at,
                user=user_to_public(member_user),
            )
        )
    return responses


@groups_router.post("/{group_id}/join-requests/{member_user_id}/approve")
async def approve_join_request(
    group_id: uuid.UUID,
    member_user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    actor = await _group_membership(db, group_id, user.id)
    if not actor or not _is_manager(actor.role):
        raise HTTPException(status_code=403, detail="Only group managers can approve join requests")

    group = await db.get(Group, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    target = await _raw_membership(db, group_id, member_user_id)
    if not target or target.status != "pending":
        raise HTTPException(status_code=404, detail="Join request not found")

    target.status = "approved"
    await create_notification(
        db,
        member_user_id,
        user.id,
        "group_join_accepted",
        f"You were accepted to {group.name}",
        body=group.name,
        link=f"/groups/{group.id}",
    )
    await db.commit()
    return {"status": "approved"}


@groups_router.post("/{group_id}/join-requests/{member_user_id}/reject")
async def reject_join_request(
    group_id: uuid.UUID,
    member_user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    actor = await _group_membership(db, group_id, user.id)
    if not actor or not _is_manager(actor.role):
        raise HTTPException(status_code=403, detail="Only group managers can reject join requests")

    group = await db.get(Group, group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Group not found")

    target = await _raw_membership(db, group_id, member_user_id)
    if not target or target.status != "pending":
        raise HTTPException(status_code=404, detail="Join request not found")

    await db.delete(target)
    await create_notification(
        db,
        member_user_id,
        user.id,
        "group_join_rejected",
        f"Your request to join {group.name} was declined",
        body=group.name,
        link=f"/groups/{group.id}",
    )
    await db.commit()
    return {"status": "rejected"}


@groups_router.delete("/{group_id}/members/{member_user_id}")
async def remove_group_member(
    group_id: uuid.UUID,
    member_user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    actor = await _group_membership(db, group_id, user.id)
    if not actor or not _is_manager(actor.role):
        raise HTTPException(status_code=403, detail="Only group managers can remove members")

    if member_user_id == user.id:
        raise HTTPException(status_code=400, detail="Use the leave endpoint to leave the group")

    target = await db.scalar(
        select(GroupMember).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == member_user_id,
            GroupMember.status == "approved",
        )
    )
    if not target:
        raise HTTPException(status_code=404, detail="Member not found")

    if target.role == "owner":
        raise HTTPException(status_code=400, detail="Cannot remove the group owner")

    if actor.role == "admin" and target.role != "member":
        raise HTTPException(status_code=403, detail="Admins can only remove regular members")

    await db.delete(target)
    await db.commit()
    return {"removed": True}


@groups_router.patch("/{group_id}/members/{member_user_id}", response_model=GroupMemberResponse)
async def update_group_member_role(
    group_id: uuid.UUID,
    member_user_id: uuid.UUID,
    body: GroupMemberRoleUpdate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    actor = await _group_membership(db, group_id, user.id)
    if not actor or actor.role != "owner":
        raise HTTPException(status_code=403, detail="Only the group owner can change member roles")

    target = await db.scalar(
        select(GroupMember).where(
            GroupMember.group_id == group_id,
            GroupMember.user_id == member_user_id,
            GroupMember.status == "approved",
        )
    )
    if not target:
        raise HTTPException(status_code=404, detail="Member not found")

    if target.role == "owner":
        raise HTTPException(status_code=400, detail="Cannot change the owner's role")

    if body.role not in ("member", "admin"):
        raise HTTPException(status_code=400, detail="Invalid role")

    target.role = body.role
    await db.commit()
    await db.refresh(target)

    member_user = await db.get(User, target.user_id)
    return GroupMemberResponse(
        user_id=target.user_id,
        role=target.role,
        joined_at=target.joined_at,
        user=user_to_public(member_user),
    )


@groups_router.get("/{group_id}/messages", response_model=list[GroupMessageResponse])
async def list_group_messages(
    group_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    if not await _group_membership(db, group_id, user.id):
        raise HTTPException(status_code=403, detail="Join the group to view messages")
    result = await db.execute(
        select(GroupMessage)
        .where(GroupMessage.group_id == group_id, not_blocked(GroupMessage.user_id, user.id))
        .order_by(GroupMessage.created_at.asc())
    )
    messages = result.scalars().all()
    responses = []
    user_map = await load_users(db, (m.user_id for m in messages))
    for m in messages:
        author = user_map.get(m.user_id)
        responses.append(
            GroupMessageResponse(
                id=m.id,
                group_id=m.group_id,
                user_id=m.user_id,
                content=m.content,
                image_url=m.image_url,
                video_url=m.video_url,
                created_at=m.created_at,
                author=user_to_public(author),
            )
        )
    return responses


@groups_router.post("/{group_id}/messages", response_model=GroupMessageResponse)
async def send_group_message(
    group_id: uuid.UUID,
    body: GroupMessageCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    if not await _group_membership(db, group_id, user.id):
        raise HTTPException(status_code=403, detail="Join the group to send messages")
    message = GroupMessage(
        group_id=group_id,
        user_id=user.id,
        content=body.content,
        image_url=body.image_url,
        video_url=body.video_url,
    )
    db.add(message)
    await db.commit()
    await db.refresh(message)
    return GroupMessageResponse(
        id=message.id,
        group_id=message.group_id,
        user_id=message.user_id,
        content=message.content,
        image_url=message.image_url,
        video_url=message.video_url,
        created_at=message.created_at,
        author=user_to_public(user),
    )


@forums_router.get("", response_model=list[ForumResponse])
async def list_forums(db: AsyncSession = Depends(get_db), _=Depends(get_optional_user)):
    result = await db.execute(select(Forum).order_by(Forum.name))
    return [ForumResponse.model_validate(f) for f in result.scalars().all()]


@forums_router.get("/{forum_id}/topics", response_model=list[ForumTopicResponse])
async def list_topics(forum_id: uuid.UUID, db: AsyncSession = Depends(get_db), viewer=Depends(get_optional_user)):
    viewer_id = viewer.id if viewer else None
    result = await db.execute(
        select(ForumTopic)
        .where(ForumTopic.forum_id == forum_id, not_blocked(ForumTopic.user_id, viewer_id))
        .order_by(ForumTopic.created_at.desc())
    )
    topics = result.scalars().all()
    responses = []
    user_map = await load_users(db, (t.user_id for t in topics))
    for t in topics:
        author = user_map.get(t.user_id)
        replies_count = await db.scalar(
            select(func.count())
            .select_from(ForumReply)
            .where(ForumReply.topic_id == t.id, not_blocked(ForumReply.user_id, viewer_id))
        )
        responses.append(
            ForumTopicResponse(
                id=t.id,
                forum_id=t.forum_id,
                user_id=t.user_id,
                title=t.title,
                content=t.content,
                is_pinned=t.is_pinned,
                is_solved=t.is_solved,
                views_count=t.views_count,
                replies_count=replies_count or 0,
                created_at=t.created_at,
                author=user_to_public(author),
            )
        )
    return responses


@forums_router.post("/topics", response_model=ForumTopicResponse)
async def create_topic(
    body: ForumTopicCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    topic = ForumTopic(
        forum_id=body.forum_id,
        user_id=user.id,
        title=body.title,
        content=body.content,
    )
    db.add(topic)
    forum = await db.get(Forum, body.forum_id)
    if forum:
        forum.topics_count += 1
    await db.commit()
    await db.refresh(topic)
    return ForumTopicResponse(
        id=topic.id,
        forum_id=topic.forum_id,
        user_id=topic.user_id,
        title=topic.title,
        content=topic.content,
        is_pinned=topic.is_pinned,
        is_solved=topic.is_solved,
        views_count=topic.views_count,
        replies_count=0,
        created_at=topic.created_at,
        author=user_to_public(user),
    )


@forums_router.get("/topics/{topic_id}", response_model=ForumTopicResponse)
async def get_topic(topic_id: uuid.UUID, db: AsyncSession = Depends(get_db), viewer=Depends(get_optional_user)):
    viewer_id = viewer.id if viewer else None
    topic = await db.get(ForumTopic, topic_id)
    if not topic or await is_blocked(db, viewer_id, topic.user_id):
        raise HTTPException(status_code=404, detail="Topic not found")
    author = await db.get(User, topic.user_id)
    replies_count = await db.scalar(
        select(func.count())
        .select_from(ForumReply)
        .where(ForumReply.topic_id == topic.id, not_blocked(ForumReply.user_id, viewer_id))
    )
    return ForumTopicResponse(
        id=topic.id,
        forum_id=topic.forum_id,
        user_id=topic.user_id,
        title=topic.title,
        content=topic.content,
        is_pinned=topic.is_pinned,
        is_solved=topic.is_solved,
        views_count=topic.views_count,
        replies_count=replies_count or 0,
        created_at=topic.created_at,
        author=user_to_public(author) if author else None,
    )


@forums_router.get("/topics/{topic_id}/replies", response_model=list[ForumReplyResponse])
async def list_replies(topic_id: uuid.UUID, db: AsyncSession = Depends(get_db), viewer=Depends(get_optional_user)):
    result = await db.execute(
        select(ForumReply)
        .where(ForumReply.topic_id == topic_id, not_blocked(ForumReply.user_id, viewer.id if viewer else None))
        .order_by(ForumReply.created_at.asc())
    )
    replies = result.scalars().all()
    responses = []
    user_map = await load_users(db, (r.user_id for r in replies))
    for r in replies:
        author = user_map.get(r.user_id)
        responses.append(
            ForumReplyResponse(
                id=r.id,
                topic_id=r.topic_id,
                user_id=r.user_id,
                content=r.content,
                is_best_answer=r.is_best_answer,
                created_at=r.created_at,
                author=user_to_public(author),
            )
        )
    return responses


@forums_router.delete("/topics/{topic_id}")
async def delete_topic(
    topic_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    """The topic's author or staff can remove it, along with its replies."""
    from app.deps import is_staff

    topic = await db.get(ForumTopic, topic_id)
    if not topic:
        raise HTTPException(status_code=404, detail="Topic not found")
    if topic.user_id != user.id and not is_staff(user):
        raise HTTPException(status_code=403, detail="You cannot delete this topic")
    forum = await db.get(Forum, topic.forum_id)
    if forum and forum.topics_count > 0:
        forum.topics_count -= 1
    await db.delete(topic)
    await db.commit()
    return {"deleted": True}


@forums_router.delete("/replies/{reply_id}")
async def delete_reply(
    reply_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    """The reply's author or staff can remove it."""
    from app.deps import is_staff

    reply = await db.get(ForumReply, reply_id)
    if not reply:
        raise HTTPException(status_code=404, detail="Reply not found")
    if reply.user_id != user.id and not is_staff(user):
        raise HTTPException(status_code=403, detail="You cannot delete this reply")
    await db.delete(reply)
    await db.commit()
    return {"deleted": True}


@forums_router.post("/topics/{topic_id}/replies", response_model=ForumReplyResponse)
async def create_reply(
    topic_id: uuid.UUID,
    body: ForumReplyCreate,
    db: AsyncSession = Depends(get_db),
    user: User = Depends(get_user_model),
):
    topic = await db.get(ForumTopic, topic_id)
    if not topic or await is_blocked(db, user.id, topic.user_id):
        raise HTTPException(status_code=404, detail="Topic not found")
    reply = ForumReply(topic_id=topic_id, user_id=user.id, content=body.content)
    db.add(reply)
    await db.commit()
    await db.refresh(reply)
    return ForumReplyResponse(
        id=reply.id,
        topic_id=reply.topic_id,
        user_id=reply.user_id,
        content=reply.content,
        is_best_answer=reply.is_best_answer,
        created_at=reply.created_at,
        author=user_to_public(user),
    )
