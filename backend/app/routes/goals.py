from datetime import date
from fastapi import APIRouter, HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from ..auth import Admin, DB, Member
from ..models import GoalContribution, SavingsGoal, User
from ..notifications import members_of, notify
from ..schemas import (
    GoalContribution as ContributionInput,
    GoalInput,
    GoalUpdate,
    today,
)

router = APIRouter(prefix="/families/{family_id}/goals", tags=["Savings goals"])


def goal_view(row: SavingsGoal) -> dict:
    return {
        "id": row.id,
        "name": row.name,
        "target_kzt": row.target_kzt,
        "saved_kzt": row.saved_kzt,
        "deadline": row.deadline,
    }


def check_deadline(deadline: date | None, previous: date | None = None):
    # An unchanged deadline may already be in the past; a new one may not.
    if deadline and deadline != previous and deadline < today():
        raise HTTPException(422, "Choose a deadline that is today or later.")


async def goal_for(db: DB, family_id: int, goal_id: int) -> SavingsGoal:
    row = await db.scalar(
        select(SavingsGoal).where(
            SavingsGoal.family_id == family_id, SavingsGoal.id == goal_id
        )
    )
    if row is None:
        raise HTTPException(404, "Savings goal not found.")
    return row


@router.get("")
async def list_goals(family_id: int, db: DB, member: Member):
    rows = await db.scalars(
        select(SavingsGoal)
        .where(SavingsGoal.family_id == family_id)
        .order_by(SavingsGoal.id)
    )
    return [goal_view(row) for row in rows]


@router.get("/contributions")
async def contributions(
    family_id: int, db: DB, member: Member, goal_id: int | None = None
):
    """Who added how much and when, newest first, for one goal or all of them."""
    goals = select(SavingsGoal.id).where(SavingsGoal.family_id == family_id)
    if goal_id is not None:
        goals = goals.where(SavingsGoal.id == goal_id)
    rows = (
        await db.execute(
            select(GoalContribution, SavingsGoal.name, User.full_name)
            .join(SavingsGoal, SavingsGoal.id == GoalContribution.goal_id)
            .outerjoin(User, User.id == GoalContribution.user_id)
            .where(GoalContribution.goal_id.in_(goals))
            .order_by(GoalContribution.created_at.desc(), GoalContribution.id.desc())
            .limit(100)
        )
    ).all()
    totals = (
        await db.execute(
            select(
                GoalContribution.user_id,
                User.full_name,
                func.sum(GoalContribution.amount_kzt),
            )
            .outerjoin(User, User.id == GoalContribution.user_id)
            .where(
                GoalContribution.goal_id.in_(goals),
                GoalContribution.kind == "top_up",
            )
            .group_by(GoalContribution.user_id, User.full_name)
            .order_by(func.sum(GoalContribution.amount_kzt).desc())
        )
    ).all()
    saved = await db.scalar(
        select(func.coalesce(func.sum(SavingsGoal.saved_kzt), 0)).where(
            SavingsGoal.id.in_(goals)
        )
    )
    recorded = await db.scalar(
        select(func.coalesce(func.sum(GoalContribution.amount_kzt), 0)).where(
            GoalContribution.goal_id.in_(goals)
        )
    )
    return {
        "items": [
            {
                "id": row.id,
                "goal_id": row.goal_id,
                "goal_name": goal_name,
                "user_id": row.user_id,
                "user_name": user_name,
                "amount_kzt": row.amount_kzt,
                "kind": row.kind,
                "created_at": row.created_at,
            }
            for row, goal_name, user_name in rows
        ],
        "totals": [
            {"user_id": user_id, "user_name": name, "amount_kzt": int(total)}
            for user_id, name, total in totals
        ],
        # Saved before the history was kept (goals older than this feature).
        "earlier_kzt": max(int(saved) - int(recorded), 0),
    }


@router.post("", status_code=201)
async def create_goal(family_id: int, payload: GoalInput, db: DB, member: Admin):
    check_deadline(payload.deadline)
    row = SavingsGoal(family_id=family_id, **payload.model_dump())
    db.add(row)
    await db.commit()
    return goal_view(row)


@router.put("/{goal_id}")
async def update_goal(
    family_id: int, goal_id: int, payload: GoalUpdate, db: DB, member: Admin
):
    row = await goal_for(db, family_id, goal_id)
    check_deadline(payload.deadline, row.deadline)
    change = payload.saved_kzt - row.saved_kzt
    for key, value in payload.model_dump().items():
        setattr(row, key, value)
    if change:
        # A changed saved amount shows up in the history as a correction.
        db.add(
            GoalContribution(
                goal_id=row.id,
                user_id=member.user_id,
                amount_kzt=change,
                kind="correction",
            )
        )
    await db.commit()
    return goal_view(row)


@router.post("/{goal_id}/contributions")
async def contribute(
    family_id: int, goal_id: int, payload: ContributionInput, db: DB, member: Member
):
    # One UPDATE adds to the stored amount, so two members saving at the same
    # moment cannot overwrite each other.
    try:
        row = await db.scalar(
            update(SavingsGoal)
            .where(SavingsGoal.family_id == family_id, SavingsGoal.id == goal_id)
            .values(saved_kzt=SavingsGoal.saved_kzt + payload.amount_kzt)
            .returning(SavingsGoal)
        )
    except IntegrityError:
        await db.rollback()
        raise HTTPException(422, "The saved amount would be too large.")
    if row is None:
        raise HTTPException(404, "Savings goal not found.")
    db.add(
        GoalContribution(
            goal_id=row.id, user_id=member.user_id, amount_kzt=payload.amount_kzt
        )
    )
    view = goal_view(row)
    if row.saved_kzt >= row.target_kzt > row.saved_kzt - payload.amount_kzt:
        who = await db.get(User, member.user_id)
        await notify(
            db,
            await members_of(db, family_id),
            family_id,
            "goal_reached",
            {"goal": row.name, "target": row.target_kzt, "by": who.full_name},
            dedupe=f"goal_reached:{row.id}",
        )
    await db.commit()
    return view


@router.delete("/{goal_id}", status_code=204)
async def delete_goal(family_id: int, goal_id: int, db: DB, member: Admin):
    await db.delete(await goal_for(db, family_id, goal_id))
    await db.commit()
