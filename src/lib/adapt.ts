import { hasEquipment } from "./engine";
import type { Exercise, ProgramDay } from "./types";

export type AdaptMode = "express" | "light" | "reentry" | "travel" | "injury";

/** One exercise in an adjusted session. Stored on the workout so the Workout screen can run it. */
export interface PlanItem {
  id: string;
  exercise_id: string;
  position: number;
  sets: number;
  rep_low: number;
  rep_high: number;
  rir: number | null;
  rest_seconds: number;
  rationale: string;
}

export interface AdaptedSession {
  mode: AdaptMode;
  label: string;
  items: (PlanItem & { name: string; muscle: string })[];
  minutes: number;
  notes: string[];
}

export interface AdaptOptions {
  exercises: Exercise[];
  /** Muscles to avoid (injury or pain). */
  avoid?: string[];
  /** Days since the last session, for re-entry. */
  daysAway?: number | null;
  /** Express session length limit in minutes. */
  maxMinutes?: number;
}

const WORK_SECONDS_PER_SET = 45;
export const LABELS: Record<AdaptMode, string> = {
  express: "Express",
  light: "Lighter",
  reentry: "Easing back in",
  travel: "No-equipment",
  injury: "Modified",
};

export const estimateMinutes = (items: { sets: number; rest_seconds: number }[]) => {
  const secs = items.reduce((a, i) => a + i.sets * (WORK_SECONDS_PER_SET + i.rest_seconds), 0);
  return Math.max(0, Math.round(secs / 60));
};

type Row = AdaptedSession["items"][number];

const fromDay = (day: ProgramDay): Row[] =>
  [...day.program_exercises]
    .sort((a, b) => a.position - b.position)
    .map((pe, i) => ({
      id: `adj-${i}`,
      exercise_id: pe.exercise_id,
      position: i,
      sets: pe.sets,
      rep_low: pe.rep_low,
      rep_high: pe.rep_high,
      rir: pe.rir,
      rest_seconds: pe.rest_seconds ?? 90,
      rationale: pe.rationale ?? "",
      name: pe.exercises.name,
      muscle: pe.exercises.primary_muscle,
    }));

const compound = (row: Row, byId: Map<string, Exercise>) => !!byId.get(row.exercise_id)?.is_compound;
const renumber = (rows: Row[]): Row[] => rows.map((r, i) => ({ ...r, id: `adj-${i}`, position: i }));

/** Builds an adjusted version of a session for a real-life situation. Only uses exercises that exist in the library. */
export function adaptSession(day: ProgramDay, mode: AdaptMode, opts: AdaptOptions): AdaptedSession {
  const byId = new Map(opts.exercises.map((e) => [e.id, e]));
  let rows = fromDay(day);
  const notes: string[] = [];

  if (mode === "express") {
    const limit = opts.maxMinutes ?? 30;
    // Compounds first, shorter rests, at most 3 sets each.
    rows = [...rows]
      .sort((a, b) => Number(compound(b, byId)) - Number(compound(a, byId)) || a.position - b.position)
      .map((r) => ({ ...r, sets: Math.min(r.sets, 3), rest_seconds: Math.min(r.rest_seconds, compound(r, byId) ? 120 : 60) }));
    while (rows.length > 2 && estimateMinutes(rows) > limit) rows = rows.slice(0, -1);
    if (estimateMinutes(rows) > limit) rows = rows.map((r) => ({ ...r, sets: Math.min(r.sets, 2) }));
    notes.push("The big lifts come first, rests are shorter, and the smaller exercises are dropped to fit your time. Do not skip warm-up sets on the first lift.");
  }

  if (mode === "light") {
    rows = rows.map((r) => ({ ...r, sets: Math.max(2, r.sets - 1), rir: (r.rir ?? 2) + 1 }));
    notes.push("One set fewer per exercise and every set stops about one rep earlier than usual. Quality over load today.");
  }

  if (mode === "reentry") {
    const long = (opts.daysAway ?? 0) >= 14;
    rows = rows.map((r) => ({
      ...r,
      sets: Math.max(2, Math.round(r.sets * (long ? 0.5 : 0.67))),
      rir: (r.rir ?? 2) + (long ? 2 : 1),
    }));
    notes.push(`After ${opts.daysAway ?? "several"} days away, start with ${long ? "about half" : "about two thirds"} of your usual volume and leave extra reps in reserve. Muscles and tendons need a session or two to get used to the work again.`);
  }

  if (mode === "injury") {
    const avoid = new Set(opts.avoid ?? []);
    const before = rows.length;
    rows = rows.filter((r) => {
      const ex = byId.get(r.exercise_id);
      if (!ex) return false;
      return !avoid.has(ex.primary_muscle) && !(ex.secondary_muscles ?? []).some((m) => avoid.has(m));
    });
    const dropped = before - rows.length;
    notes.push(
      dropped > 0
        ? `${dropped} exercise${dropped === 1 ? "" : "s"} that load ${[...avoid].join(", ")} ${dropped === 1 ? "was" : "were"} removed. Train around it, not through it. If pain is sharp, getting worse, or lasts, stop and see a clinician.`
        : "Nothing in this session loads the area you picked. If pain is sharp, getting worse, or lasts, stop and see a clinician.",
    );
  }

  if (mode === "travel") {
    const used = new Set<string>();
    const out: Row[] = [];
    let swapped = 0;
    let dropped = 0;
    for (const r of rows) {
      const cur = byId.get(r.exercise_id);
      if (!cur) continue;
      const pick = hasEquipment(cur, [])
        ? cur
        : opts.exercises
            .filter((e) => e.primary_muscle === cur.primary_muscle && hasEquipment(e, []) && !used.has(e.id))
            .sort((a, b) => Number(!!b.is_compound) - Number(!!a.is_compound))[0];
      if (!pick || used.has(pick.id)) {
        dropped++;
        continue;
      }
      used.add(pick.id);
      if (pick.id !== cur.id) swapped++;
      out.push({
        ...r,
        exercise_id: pick.id,
        name: pick.name,
        rep_low: pick.rep_low ?? 10,
        rep_high: pick.rep_high ?? 20,
        rir: 1,
        rest_seconds: 75,
        rationale: `${pick.name} replaces ${cur.name} so you can train without equipment.`,
      });
    }
    rows = out;
    notes.push(
      `No equipment needed. ${swapped} exercise${swapped === 1 ? "" : "s"} swapped for a bodyweight version${dropped ? ` and ${dropped} dropped because there is no bodyweight option for that muscle` : ""}. Bodyweight work is lighter, so take sets close to failure. Expect to pick your normal session back up when you are home.`,
    );
  }

  rows = renumber(rows);
  return { mode, label: LABELS[mode], items: rows, minutes: estimateMinutes(rows), notes };
}
