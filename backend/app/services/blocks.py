"""One member blocking another.

A block works both ways: neither sees the other's profile, posts, stories, vehicles, products or comments, and
neither can write to, follow or notify the other. Only the member who blocked can undo it, and the other one is never
told: to them the profile is simply not there. Rows are only hidden, so unblocking brings everything back except the
follows, which a block ends.
"""

from __future__ import annotations

import uuid
from collections.abc import Iterable

from sqlalchemy import and_, delete, or_, select, true
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import Comment, Follower, User, UserBlock, Vehicle, VehicleFollower

# Decisions of the MotorClub team reach a member even if the two blocked each other as members.
TEAM_NOTIFICATIONS = frozenset(
    {"moderation", "business_upgrade_pending", "business_upgrade_approved", "business_upgrade_rejected"}
)


def _blocked_ids(viewer_id: uuid.UUID):
    """SQL list of everyone the viewer blocked or was blocked by."""
    return (
        select(UserBlock.blocked_id)
        .where(UserBlock.blocker_id == viewer_id)
        .union_all(select(UserBlock.blocker_id).where(UserBlock.blocked_id == viewer_id))
    )


def not_blocked(owner_column, viewer_id: uuid.UUID | None):
    """Rows whose owner has no block with the viewer, in either direction."""
    if viewer_id is None:
        return true()
    return owner_column.not_in(_blocked_ids(viewer_id))


def visible_comment(viewer_id: uuid.UUID | None):
    """Comments the viewer sees. The replies under a blocked member's comment go with it: without it they hang."""
    if viewer_id is None:
        return true()
    parent = aliased(Comment)
    under_blocked = (
        select(parent.id).where(parent.id == Comment.parent_id, parent.user_id.in_(_blocked_ids(viewer_id))).exists()
    )
    return and_(not_blocked(Comment.user_id, viewer_id), ~under_blocked)


def _between(a: uuid.UUID, b: uuid.UUID):
    return or_(
        and_(UserBlock.blocker_id == a, UserBlock.blocked_id == b),
        and_(UserBlock.blocker_id == b, UserBlock.blocked_id == a),
    )


async def is_blocked(db: AsyncSession, a: uuid.UUID | None, b: uuid.UUID | None) -> bool:
    """Whether either of the two blocked the other."""
    if a is None or b is None or a == b:
        return False
    return await db.scalar(select(UserBlock.id).where(_between(a, b)).limit(1)) is not None


async def blocked_among(db: AsyncSession, viewer_id: uuid.UUID, ids: Iterable[uuid.UUID]) -> set[uuid.UUID]:
    """Which of these members have a block with the viewer, in one query."""
    wanted = set(ids) - {viewer_id}
    if not wanted:
        return set()
    rows = await db.execute(
        select(UserBlock.blocker_id, UserBlock.blocked_id).where(
            or_(
                and_(UserBlock.blocker_id == viewer_id, UserBlock.blocked_id.in_(wanted)),
                and_(UserBlock.blocked_id == viewer_id, UserBlock.blocker_id.in_(wanted)),
            )
        )
    )
    return {blocked if blocker == viewer_id else blocker for blocker, blocked in rows}


async def block_side(db: AsyncSession, viewer_id: uuid.UUID | None, other_id: uuid.UUID) -> str | None:
    """"theirs" when the other member blocked the viewer (also when both did), "mine" when only the viewer did."""
    if viewer_id is None or viewer_id == other_id:
        return None
    blockers = set(await db.scalars(select(UserBlock.blocker_id).where(_between(viewer_id, other_id))))
    if other_id in blockers:
        return "theirs"
    return "mine" if blockers else None


async def block_member(db: AsyncSession, member_id: uuid.UUID, other_id: uuid.UUID) -> None:
    await db.execute(
        insert(UserBlock)
        .values(id=uuid.uuid4(), blocker_id=member_id, blocked_id=other_id)
        .on_conflict_do_nothing(constraint="uq_user_blocks_pair")
    )
    # Follows, follow requests and followed vehicles end in both directions, and unblocking does not bring them back.
    for follower_id, followed_id in ((member_id, other_id), (other_id, member_id)):
        await db.execute(
            delete(Follower).where(Follower.follower_id == follower_id, Follower.following_id == followed_id)
        )
        await db.execute(
            delete(VehicleFollower).where(
                VehicleFollower.user_id == follower_id,
                VehicleFollower.vehicle_id.in_(select(Vehicle.id).where(Vehicle.user_id == followed_id)),
            )
        )
    await db.commit()


async def unblock_member(db: AsyncSession, member_id: uuid.UUID, other_id: uuid.UUID) -> None:
    await db.execute(delete(UserBlock).where(UserBlock.blocker_id == member_id, UserBlock.blocked_id == other_id))
    await db.commit()


async def blocked_members(db: AsyncSession, member_id: uuid.UUID) -> list[User]:
    """The members this one blocked, the latest first."""
    rows = await db.scalars(
        select(User)
        .join(UserBlock, UserBlock.blocked_id == User.id)
        .where(UserBlock.blocker_id == member_id)
        .order_by(UserBlock.created_at.desc())
    )
    return list(rows)
