"""History of savings goal top-ups: who added how much, and when."""

from alembic import op
import sqlalchemy as sa

revision = "009"
down_revision = "008"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "goal_contribution",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("goal_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("amount_kzt", sa.Integer(), nullable=False),
        # A top-up by a member, or an admin correcting the saved amount.
        sa.Column(
            "kind", sa.String(length=12), server_default="top_up", nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["goal_id"], ["savings_goal.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["app_user.id"], ondelete="SET NULL"),
        sa.CheckConstraint(
            "kind IN ('top_up', 'correction')", name="contribution_kind"
        ),
        sa.CheckConstraint(
            "amount_kzt <> 0 AND (kind = 'correction' OR amount_kzt > 0)",
            name="contribution_amount",
        ),
    )
    op.create_index(
        "goal_contribution_goal_created_idx",
        "goal_contribution",
        ["goal_id", "created_at"],
    )


def downgrade():
    op.drop_index("goal_contribution_goal_created_idx", table_name="goal_contribution")
    op.drop_table("goal_contribution")
