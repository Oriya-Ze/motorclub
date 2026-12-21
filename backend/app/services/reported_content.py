"""Text that members can report: comments, private and group messages, forum topics and replies, business reviews.

One place says what each kind is, who wrote it and who may report it, for the report itself and for the staff console.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    BusinessReview,
    Comment,
    Conversation,
    DirectMessage,
    ForumReply,
    ForumTopic,
    GroupMember,
    GroupMessage,
    Post,
    User,
)
from app.services.visibility import can_view_profile_content


@dataclass(frozen=True)
class Kind:
    model: type
    author: str  # the column that holds the writer


KINDS: dict[str, Kind] = {
    "comment": Kind(Comment, "user_id"),
    "message": Kind(DirectMessage, "sender_id"),
    "group_message": Kind(GroupMessage, "user_id"),
    "topic": Kind(ForumTopic, "user_id"),
    "reply": Kind(ForumReply, "user_id"),
    "review": Kind(BusinessReview, "reviewer_id"),
}


def author_id(target_type: str, row) -> uuid.UUID:
    return getattr(row, KINDS[target_type].author)


async def reportable(db: AsyncSession, target_type: str, target_id: uuid.UUID, reporter: User):
    """The item, or None when it is gone or the reporter could not have seen it. A private message can be reported
    only by the person it was sent to, so nobody can use a report to show the staff someone else's conversation."""
    row = await db.get(KINDS[target_type].model, target_id)
    if row is None:
        return None
    if target_type == "message":
        conversation = await db.get(Conversation, row.conversation_id)
        return row if conversation and reporter.id in (conversation.user1_id, conversation.user2_id) else None
    if target_type == "group_message":
        member = await db.scalar(
            select(GroupMember.id).where(
                GroupMember.group_id == row.group_id, GroupMember.user_id == reporter.id, GroupMember.status == "approved"
            )
        )
        return row if member else None
    if target_type == "comment":
        post = await db.get(Post, row.post_id)
        return row if post and await can_view_profile_content(db, post.user_id, reporter.id) else None
    return row


def staff_view(target_type: str, row) -> dict:
    """What the staff see of it: its text, and where it is. Messages have no link, since only the text reported is
    shown and never the rest of the conversation."""
    if target_type == "comment":
        return {"text": row.content, "link": f"/posts/{row.post_id}?comment={row.id}"}
    if target_type == "topic":
        return {"text": f"{row.title}\n{row.content}", "link": f"/forums/topic/{row.id}"}
    if target_type == "reply":
        return {"text": row.content, "link": f"/forums/topic/{row.topic_id}"}
    if target_type == "review":
        return {"text": f"{row.rating}/5 {row.text or ''}".strip(), "link": f"/services/{row.business_id}?tab=reviews"}
    return {"text": row.content or "", "image": row.image_url, "has_video": bool(row.video_url), "link": None}
