import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import type { MissedWorkout, Workout } from "./types";

/**
 * Flexible scheduling: there are no fixed weekdays. Whether today is a training day depends on how long it has
 * been since the last session, how many sessions were done in the last 7 days, and the weekly target.
 */
export type DayStatus = "in_progress" | "done" | "postponed" | "due" | "rest";

export interface FlexPlan {
  status: DayStatus;
  /** Days since the last completed session (null if there has never been one). */
  daysSinceLast: number | null;
  lastDate: string | null;
  sessionsLast7: number;
  target: number;
  /** Ideal number of days between sessions for the weekly target. */
  gapDays: number;
  /** Set when a session is a day or more late and the student hasn't said why yet: the day it was due. */
  unexplainedMissDate: string | null;
  /** Returning after a week or more away. */
  comeback: "none" | "break" | "long";
  /** True when the student is due only because they are behind their weekly target. */
  catchingUp: boolean;
}

const ymd = (d: Date) => format(d, "yyyy-MM-dd");
export const clampTarget = (n: number | null | undefined) => Math.min(6, Math.max(2, n ?? 4));

export function planFor(date: Date, workouts: Workout[], missed: MissedWorkout[], daysPerWeek: number | null | undefined): FlexPlan {
  const today = ymd(date);
  const target = clampTarget(daysPerWeek);
  const gapDays = Math.ceil(7 / target);
  const completed = workouts.filter((w) => w.status === "completed" && w.scheduled_date <= today);
  const dates = completed.map((w) => w.scheduled_date).sort();
  const lastDate = dates.length ? dates[dates.length - 1] : null;
  const daysSinceLast = lastDate ? differenceInCalendarDays(date, parseISO(lastDate)) : null;
  const since = ymd(addDays(date, -6));
  const sessionsLast7 = completed.filter((w) => w.scheduled_date >= since).length;

  const base = { daysSinceLast, lastDate, sessionsLast7, target, gapDays };
  const comeback: FlexPlan["comeback"] = daysSinceLast == null ? "none" : daysSinceLast >= 14 ? "long" : daysSinceLast >= 7 ? "break" : "none";

  let unexplainedMissDate: string | null = null;
  if (lastDate && daysSinceLast != null && daysSinceLast >= gapDays + 1 && !missed.some((m) => m.missed_on > lastDate)) {
    unexplainedMissDate = ymd(addDays(parseISO(lastDate), gapDays));
  }

  const common = { ...base, unexplainedMissDate, comeback, catchingUp: false };

  if (workouts.some((w) => w.status === "in_progress")) return { ...common, status: "in_progress" };
  if (daysSinceLast === 0) return { ...common, status: "done" };
  if (missed.some((m) => m.missed_on === today)) return { ...common, status: "postponed" };
  if (daysSinceLast == null || daysSinceLast >= 2) return { ...common, status: "due" };

  // Trained yesterday: rest, unless clearly behind the weekly target.
  const behind = target >= 5 || sessionsLast7 <= target - 2;
  return { ...common, status: behind ? "due" : "rest", catchingUp: behind };
}

/** How many days until the next recommended session after a finished day (1 = tomorrow). */
export function daysUntilNext(workouts: Workout[], missed: MissedWorkout[], daysPerWeek: number | null | undefined, from = new Date()): number {
  for (let i = 1; i <= 3; i++) {
    const p = planFor(addDays(from, i), workouts, missed, daysPerWeek);
    if (p.status === "due") return i;
  }
  return 2;
}
