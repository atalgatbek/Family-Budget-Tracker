import { useEffect, useRef, useState } from "react";
import {
  History as HistoryIcon,
  Pencil,
  Plus,
  Target,
  Trash2,
} from "lucide-react";
import {
  api,
  dateFull,
  dateLabel,
  initials,
  messageOf,
  money,
  today,
} from "./api";
import { Empty, ErrorNotice } from "./components";
import { useI18n, type I18n } from "./i18n";
import { StatusPill } from "./Status";
import type { Action } from "./ActionModal";
import type { Family, Goal, GoalHistory } from "./types";

/** "25 Nov, 14:32" in Almaty time; older years also show the year. */
function when(iso: string) {
  const moment = new Date(iso);
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Almaty",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(moment);
  const time = new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Asia/Almaty",
    hour: "2-digit",
    minute: "2-digit",
  }).format(moment);
  const date =
    day.slice(0, 4) === today().slice(0, 4) ? dateLabel(day) : dateFull(day);
  return `${date}, ${time}`;
}

/** Who added how much to the goals, and when. */
function ContributionHistory({
  family,
  goals,
  selected,
  onSelect,
}: {
  family: Family;
  goals: Goal[];
  selected: number | null;
  onSelect: (goal: number | null) => void;
}) {
  const { t } = useI18n();
  const [history, setHistory] = useState<GoalHistory | null>(null);
  const [error, setError] = useState("");
  // Reload whenever a goal's amount changes, so a new top-up appears at once.
  const version = goals.map((goal) => `${goal.id}:${goal.saved_kzt}`).join();
  useEffect(() => {
    let current = true;
    const query = selected === null ? "" : `?goal_id=${selected}`;
    api<GoalHistory>(`/families/${family.id}/goals/contributions${query}`)
      .then((data) => {
        if (!current) return;
        setHistory(data);
        setError("");
      })
      .catch((error) => current && setError(messageOf(error)));
    return () => {
      current = false;
    };
  }, [family.id, selected, version]);
  const name = (value: string | null) => value ?? t("goals.historyFormer");
  const best = Math.max(
    ...(history?.totals.map((row) => row.amount_kzt) ?? [1]),
  );
  const total =
    history?.totals.reduce((sum, row) => sum + row.amount_kzt, 0) ?? 0;
  return (
    <section className="panel history-panel goal-history" id="goal-history">
      <div className="panel-heading">
        <div>
          <h2>
            <HistoryIcon size={18} /> {t("goals.historyTitle")}
          </h2>
          <p>{t("goals.historySub")}</p>
        </div>
        <select
          className="goal-filter"
          aria-label={t("goals.historyFilter")}
          value={selected ?? ""}
          onChange={(event) =>
            onSelect(event.target.value ? Number(event.target.value) : null)
          }
        >
          <option value="">{t("goals.historyAll")}</option>
          {goals.map((goal) => (
            <option key={goal.id} value={goal.id}>
              {goal.name}
            </option>
          ))}
        </select>
      </div>
      {error && <ErrorNotice message={error} />}
      {history && history.totals.length > 0 && (
        <div className="history-people">
          <span className="eyebrow">{t("goals.historyPeople")}</span>
          <ul>
            {history.totals.map((row) => (
              <li key={row.user_id ?? "former"}>
                <span className="avatar tiny">
                  {initials(name(row.user_name))}
                </span>
                <div>
                  <span className="history-person-top">
                    <strong>{name(row.user_name)}</strong>
                    <b>{money(row.amount_kzt)}</b>
                  </span>
                  <span className="history-share">
                    <span
                      style={{ width: `${(row.amount_kzt / best) * 100}%` }}
                    />
                  </span>
                  <small>
                    {t("goals.historyShare", {
                      percent: Math.round((row.amount_kzt / total) * 100),
                    })}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {history && (history.items.length > 0 || history.earlier_kzt > 0) ? (
        <div className="table-scroll">
          <table className="history-table">
            <thead>
              <tr>
                <th>{t("goals.historyWho")}</th>
                <th>{t("goals.historyGoal")}</th>
                <th>{t("goals.historyWhen")}</th>
                <th className="amount-head">{t("goals.historyAmount")}</th>
              </tr>
            </thead>
            <tbody>
              {history.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    <span className="history-who">
                      <span className="avatar tiny">
                        {initials(name(row.user_name))}
                      </span>
                      <strong>{name(row.user_name)}</strong>
                    </span>
                  </td>
                  <td>
                    {row.goal_name}
                    {row.kind === "correction" && (
                      <span className="history-tag">
                        {t("goals.historyCorrection")}
                      </span>
                    )}
                  </td>
                  <td className="muted">{when(row.created_at)}</td>
                  <td
                    className={`history-amount ${row.amount_kzt < 0 ? "minus" : "plus"}`}
                  >
                    {row.amount_kzt > 0 ? "+" : ""}
                    {money(row.amount_kzt)}
                  </td>
                </tr>
              ))}
              {history.earlier_kzt > 0 && (
                <tr className="history-earlier">
                  <td colSpan={3}>{t("goals.historyEarlier")}</td>
                  <td className="history-amount">
                    {money(history.earlier_kzt)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      ) : (
        history && <p className="panel-empty-text">{t("goals.historyEmpty")}</p>
      )}
    </section>
  );
}

/** Months left until the deadline; a started month counts as a whole one. */
export function monthsLeft(deadline: string, now = today()) {
  const [fromYear, fromMonth, fromDay] = now.split("-").map(Number);
  const [toYear, toMonth, toDay] = deadline.split("-").map(Number);
  const months =
    (toYear - fromYear) * 12 +
    (toMonth - fromMonth) +
    (toDay > fromDay ? 1 : 0);
  return Math.max(months, 1);
}

/** "180,000 ₸ to go · 25,715 ₸ a month until 1 Jun 2027", or null when reached. */
export function goalHint(goal: Goal, t: I18n["t"]) {
  const left = goal.target_kzt - goal.saved_kzt;
  if (left <= 0) return null;
  const rest = !goal.deadline
    ? t("goals.noDeadline")
    : goal.deadline < today()
      ? t("goals.overdue", { date: dateFull(goal.deadline) })
      : t("goals.perMonth", {
          amount: money(Math.ceil(left / monthsLeft(goal.deadline))),
          date: dateFull(goal.deadline),
        });
  return `${t("goals.left", { amount: money(left) })} · ${rest}`;
}

export default function Goals({
  goals,
  family,
  onAction,
}: {
  goals: Goal[];
  family: Family;
  onAction: (action: Action) => void;
}) {
  const { t } = useI18n();
  const admin = family.role === "Admin";
  const [selected, setSelected] = useState<number | null>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  // A deleted goal cannot stay selected in the history filter.
  const shown = goals.some((goal) => goal.id === selected) ? selected : null;
  function showHistory(goal: Goal) {
    setSelected(goal.id);
    historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }
  const saved = goals.reduce((sum, goal) => sum + goal.saved_kzt, 0);
  const target = goals.reduce((sum, goal) => sum + goal.target_kzt, 0);
  if (!goals.length)
    return (
      <section className="panel">
        <Empty
          title={t("goals.emptyTitle")}
          action={
            admin && (
              <button
                className="button secondary"
                onClick={() => onAction({ kind: "goal" })}
              >
                <Plus size={16} /> {t("goals.new")}
              </button>
            )
          }
        >
          {t(admin ? "goals.emptyAdmin" : "goals.emptyMember")}
        </Empty>
      </section>
    );
  return (
    <>
      <div className="budget-intro">
        <div>
          <span className="eyebrow">{t("goals.eyebrow")}</span>
          <h2>
            {money(saved)}{" "}
            <span>{t("budget.ofLimit", { limit: money(target) })}</span>
          </h2>
          <p>{t(admin ? "goals.introAdmin" : "goals.introMember")}</p>
        </div>
      </div>
      <div className="budget-card-grid">
        {goals.map((goal) => {
          const percent = Math.floor((goal.saved_kzt / goal.target_kzt) * 100);
          const hint = goalHint(goal, t);
          return (
            <section className="panel goal-card" key={goal.id}>
              <div className="budget-row-top">
                <div className="category-name">
                  <span className="category-icon goal-icon">
                    <Target size={20} strokeWidth={1.7} />
                  </span>
                  <div>
                    <strong>{goal.name}</strong>
                    <span>
                      {money(goal.saved_kzt)}{" "}
                      <span className="muted">
                        {t("budget.ofLimit", { limit: money(goal.target_kzt) })}
                      </span>
                    </span>
                  </div>
                </div>
                <div className="budget-left">
                  <strong>{percent}%</strong>
                </div>
              </div>
              <div className="progress-track">
                <div style={{ width: `${Math.min(percent, 100)}%` }} />
              </div>
              <p className="goal-hint">
                {hint ?? (
                  <StatusPill level="good">{t("goals.reached")}</StatusPill>
                )}
              </p>
              <div className="goal-actions">
                <span className="goal-links">
                  <button
                    className="text-button"
                    onClick={() => onAction({ kind: "contribute", goal })}
                  >
                    <Plus size={14} /> {t("goals.contribute")}
                  </button>
                  <button
                    className="text-button muted-link"
                    onClick={() => showHistory(goal)}
                  >
                    <HistoryIcon size={13} /> {t("goals.historyShow")}
                  </button>
                </span>
                {admin && (
                  <span>
                    <button
                      className="icon-button"
                      aria-label={t("house.editAria", { name: goal.name })}
                      onClick={() => onAction({ kind: "goal", goal })}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      className="icon-button"
                      aria-label={t("table.deleteAria", { name: goal.name })}
                      onClick={() => onAction({ kind: "delete-goal", goal })}
                    >
                      <Trash2 size={14} />
                    </button>
                  </span>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <div ref={historyRef} className="goal-history-anchor">
        <ContributionHistory
          family={family}
          goals={goals}
          selected={shown}
          onSelect={setSelected}
        />
      </div>
    </>
  );
}
