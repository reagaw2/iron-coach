import { addDays, differenceInCalendarDays, format, parseISO, startOfWeek } from "date-fns";
import type {
  DailyLog,
  Exercise,
  FoodLog,
  MissedWorkout,
  Profile,
  SetRow,
  Workout,
} from "./types";
import { displayToKg, kgToDisplay, round, type Units } from "./units";

/* -------------------------------------------------------------------------- */
/* Constants                                                                  */
/* -------------------------------------------------------------------------- */

export const MUSCLES = [
  "chest",
  "back",
  "shoulders",
  "biceps",
  "triceps",
  "quads",
  "hamstrings",
  "calves",
  "neck",
  "abs",
] as const;

export const EQUIPMENT_OPTIONS = [
  { id: "dumbbells", label: "Dumbbells" },
  { id: "barbell", label: "Barbell" },
  { id: "bench", label: "Bench" },
  { id: "rack", label: "Squat / power rack" },
  { id: "pullup_bar", label: "Pull-up bar" },
  { id: "pushdown", label: "Triceps pushdown" },
  { id: "leg_press", label: "Leg press" },
  { id: "treadmill", label: "Treadmill" },
];

export const PRIORITY_OPTIONS = [
  { id: "chest", label: "Chest", muscles: ["chest"] },
  { id: "back", label: "Back", muscles: ["back"] },
  { id: "shoulders", label: "Shoulders", muscles: ["shoulders"] },
  { id: "arms", label: "Arms", muscles: ["biceps", "triceps"] },
  { id: "legs", label: "Legs", muscles: ["quads", "hamstrings", "calves"] },
  { id: "neck", label: "Neck", muscles: ["neck"] },
  { id: "abs", label: "Abs", muscles: ["abs"] },
];

export const todayStr = () => format(new Date(), "yyyy-MM-dd");
export const weekStartDate = (d = new Date()) => startOfWeek(d, { weekStartsOn: 1 });

export const hasEquipment = (ex: Exercise, owned: string[]) =>
  ex.equipment
    .split(",")
    .every((e) => e === "bodyweight" || owned.includes(e.trim()));

/* -------------------------------------------------------------------------- */
/* Programme generator                                                        */
/* -------------------------------------------------------------------------- */

const SLOTS: Record<string, string[]> = {
  chestPress: ["Barbell Bench Press", "Dumbbell Bench Press", "Push-Up"],
  chestIncline: ["Incline Dumbbell Press", "Dumbbell Bench Press", "Push-Up"],
  chestFly: ["Dumbbell Fly", "Push-Up"],
  vPull: ["Pull-Up", "Chin-Up", "One-Arm Dumbbell Row"],
  hPull: ["Barbell Row", "One-Arm Dumbbell Row"],
  ohp: ["Overhead Press", "Dumbbell Shoulder Press"],
  dbPress: ["Dumbbell Shoulder Press", "Overhead Press"],
  lateral: ["Dumbbell Lateral Raise"],
  rear: ["Rear Delt Fly"],
  curl: ["Barbell Curl", "Dumbbell Curl"],
  curl2: ["Incline Dumbbell Curl", "Hammer Curl", "Dumbbell Curl"],
  tri: ["Triceps Pushdown", "Overhead Dumbbell Triceps Extension"],
  tri2: ["Overhead Dumbbell Triceps Extension", "Skull Crusher", "Close-Grip Bench Press"],
  squat: ["Barbell Back Squat", "Leg Press", "Goblet Squat"],
  legpress: ["Leg Press", "Goblet Squat"],
  lunge: ["Bulgarian Split Squat", "Walking Lunge"],
  hinge: ["Romanian Deadlift", "Dumbbell Romanian Deadlift"],
  calf: ["Leg Press Calf Raise", "Standing Calf Raise"],
  neck: ["Barbell Shrug", "Dumbbell Shrug"],
  abs: ["Hanging Knee Raise"],
};

type DayTemplate = { name: string; focus: string; slots: [string, number][] };

const UPPER_A: DayTemplate = {
  name: "Upper A",
  focus: "Chest, back, shoulders, arms",
  slots: [["chestPress", 4], ["hPull", 3], ["ohp", 3], ["chestIncline", 3], ["lateral", 3], ["tri", 3], ["curl", 3]],
};
const UPPER_B: DayTemplate = {
  name: "Upper B",
  focus: "Back, chest, shoulders, arms, neck",
  slots: [["vPull", 4], ["chestIncline", 3], ["dbPress", 3], ["rear", 3], ["lateral", 3], ["curl2", 3], ["tri2", 3], ["neck", 2]],
};
const LOWER_A: DayTemplate = {
  name: "Lower A",
  focus: "Quads, hamstrings, calves",
  slots: [["squat", 4], ["hinge", 3], ["lunge", 3], ["calf", 4], ["abs", 3]],
};
const LOWER_B: DayTemplate = {
  name: "Lower B",
  focus: "Hamstrings, quads, calves",
  slots: [["hinge", 4], ["legpress", 3], ["lunge", 3], ["calf", 4], ["abs", 3]],
};
const PUSH: DayTemplate = {
  name: "Push",
  focus: "Chest, shoulders, triceps",
  slots: [["chestPress", 4], ["ohp", 3], ["chestIncline", 3], ["lateral", 4], ["tri", 3], ["tri2", 2]],
};
const PULL: DayTemplate = {
  name: "Pull",
  focus: "Back, rear delts, biceps, neck",
  slots: [["vPull", 4], ["hPull", 4], ["rear", 3], ["curl", 3], ["curl2", 3], ["neck", 2]],
};
const LEGS: DayTemplate = {
  name: "Legs",
  focus: "Quads, hamstrings, calves",
  slots: [["squat", 4], ["hinge", 3], ["legpress", 3], ["calf", 4], ["abs", 3]],
};
const FULL_A: DayTemplate = {
  name: "Full Body A",
  focus: "Whole body, press emphasis",
  slots: [["chestPress", 3], ["hPull", 3], ["squat", 3], ["ohp", 2], ["curl", 2], ["tri", 2], ["calf", 3]],
};
const FULL_B: DayTemplate = {
  name: "Full Body B",
  focus: "Whole body, pull and hinge emphasis",
  slots: [["vPull", 3], ["chestIncline", 3], ["hinge", 3], ["lateral", 3], ["curl2", 2], ["tri2", 2], ["abs", 2]],
};
const FULL_C: DayTemplate = {
  name: "Full Body C",
  focus: "Whole body, volume day",
  slots: [["dbPress", 3], ["hPull", 3], ["legpress", 3], ["chestFly", 2], ["rear", 2], ["curl", 2], ["tri", 2], ["calf", 3]],
};

export const SPLITS: Record<string, { label: string; cycle: DayTemplate[]; note: string }> = {
  upper_lower: {
    label: "Upper / Lower",
    cycle: [UPPER_A, LOWER_A, UPPER_B, LOWER_B],
    note: "Upper/Lower at 4 days trains each muscle twice per week, a frequency associated with better hypertrophy than once weekly when volume is matched.",
  },
  ppl: {
    label: "Push / Pull / Legs",
    cycle: [PUSH, PULL, LEGS],
    note: "Push/Pull/Legs gives focused sessions and, run twice weekly (6 days), trains each muscle twice. At 3-5 days it trains some muscles only about once weekly.",
  },
  full_body: {
    label: "Full Body",
    cycle: [FULL_A, FULL_B, FULL_C],
    note: "Full body sessions hit every muscle 2-3 times per week with moderate per-session volume, ideal for 2-3 training days.",
  },
};

export function priorityMuscleSet(ids: string[] | null): Set<string> {
  const s = new Set<string>();
  (ids ?? []).forEach((id) => {
    PRIORITY_OPTIONS.find((p) => p.id === id)?.muscles.forEach((m) => s.add(m));
  });
  return s;
}

export interface PlannedExercise {
  exercise_id: string;
  position: number;
  sets: number;
  rep_low: number;
  rep_high: number;
  rir: number;
  rest_seconds: number;
  rationale: string;
}
export interface PlannedDay {
  name: string;
  focus: string;
  exercises: PlannedExercise[];
}
export interface PlannedProgram {
  name: string;
  split: string;
  rationale: string;
  days: PlannedDay[];
}

export function buildProgram(profile: Profile, exercises: Exercise[]): PlannedProgram {
  const split = SPLITS[profile.split ?? "upper_lower"] ? profile.split ?? "upper_lower" : "upper_lower";
  const def = SPLITS[split];
  const owned = profile.equipment ?? [];
  const available = exercises.filter((e) => hasEquipment(e, owned));
  const byName = new Map(available.map((e) => [e.name, e]));
  const priority = priorityMuscleSet(profile.priority_muscles);
  const nDays = Math.min(Math.max(profile.days_per_week ?? 4, 2), 6);
  const beginner = (profile.experience ?? "") === "beginner";

  const days: PlannedDay[] = [];
  for (let i = 0; i < nDays; i++) {
    const t = def.cycle[i % def.cycle.length];
    const used = new Set<string>();
    const planned: PlannedExercise[] = [];
    t.slots.forEach(([slot, baseSets]) => {
      const ex = SLOTS[slot].map((n) => byName.get(n)).find((e) => e && !used.has(e.id));
      if (!ex) return;
      used.add(ex.id);
      const isPriority = priority.has(ex.primary_muscle);
      const sets = Math.min(baseSets + (isPriority ? 1 : 0), 5);
      const compound = !!ex.is_compound;
      const secondary = (ex.secondary_muscles ?? []).join(", ");
      planned.push({
        exercise_id: ex.id,
        position: planned.length,
        sets,
        rep_low: ex.rep_low ?? 8,
        rep_high: ex.rep_high ?? 12,
        rir: compound ? (beginner ? 3 : 2) : beginner ? 2 : 1,
        rest_seconds: compound ? 150 : 90,
        rationale: `${ex.name} targets the ${ex.primary_muscle}${secondary ? ` (secondary: ${secondary})` : ""} through a ${ex.movement_pattern ?? "dedicated"} pattern. ${
          compound ? "Compound lift: longer rests keep performance high." : "Isolation lift: adds direct volume with low fatigue cost."
        }${isPriority ? " Priority muscle, so it received +1 set." : ""}`,
      });
    });
    days.push({ name: t.name, focus: t.focus, exercises: planned });
  }

  const prio = (profile.priority_muscles ?? []).join(", ");
  return {
    name: `${def.label} ${nDays}x/week`,
    split,
    rationale: `${def.note} ${prio ? `Priority muscles (${prio}) get one extra set per exercise, capped at 5, aiming for roughly 10-20 hard sets per muscle per week, the range research associates with most growth for most people. ` : ""}Sets are taken to about ${beginner ? "2-3" : "1-3"} reps in reserve; progress is double progression (add reps inside the range, then add load). No exercise is prescribed that your selected equipment cannot support.`,
    days,
  };
}

/* -------------------------------------------------------------------------- */
/* Sessions, strength and progressive overload                                */
/* -------------------------------------------------------------------------- */

export const e1rm = (w: number, r: number) => (r <= 1 ? w : w * (1 + r / 30));

export interface Session {
  workoutId: string;
  date: string;
  sets: SetRow[];
  topE1rm: number;
  bestWeight: number;
  bestReps: number;
  volume: number;
}

export function groupSessions(sets: SetRow[]): Map<string, Session[]> {
  const byEx = new Map<string, Map<string, SetRow[]>>();
  sets.forEach((s) => {
    if (s.workouts?.status === "skipped") return;
    if (!byEx.has(s.exercise_id)) byEx.set(s.exercise_id, new Map());
    const m = byEx.get(s.exercise_id)!;
    m.set(s.workout_id, [...(m.get(s.workout_id) ?? []), s]);
  });
  const out = new Map<string, Session[]>();
  byEx.forEach((wm, exId) => {
    const sessions: Session[] = [];
    wm.forEach((ss, wid) => {
      ss.sort((a, b) => a.set_number - b.set_number);
      sessions.push({
        workoutId: wid,
        date: ss[0].workouts?.scheduled_date ?? ss[0].created_at.slice(0, 10),
        sets: ss,
        topE1rm: Math.max(...ss.map((x) => (x.reps <= 12 ? e1rm(x.weight_kg, x.reps) : 0))),
        bestWeight: Math.max(...ss.map((x) => x.weight_kg)),
        bestReps: Math.max(...ss.map((x) => x.reps)),
        volume: ss.reduce((a, x) => a + x.weight_kg * x.reps, 0),
      });
    });
    sessions.sort((a, b) => a.date.localeCompare(b.date));
    out.set(exId, sessions);
  });
  return out;
}

export type ProgressAction = "establish" | "increase" | "increase_reps" | "maintain";
export interface Suggestion {
  action: ProgressAction;
  weightKg: number;
  targetReps: number[];
  message: string;
}

export function suggestNext(
  prev: SetRow[],
  repLow: number,
  repHigh: number,
  plannedSets: number,
  units: Units,
  usesDumbbells: boolean
): Suggestion {
  if (prev.length === 0) {
    return {
      action: "establish",
      weightKg: 0,
      targetReps: Array(plannedSets).fill(repLow),
      message: `No history yet. Find a load you can lift for ${repLow}-${repHigh} reps leaving about 2-3 reps in reserve. This session establishes your baseline.`,
    };
  }
  const topW = Math.max(...prev.map((s) => s.weight_kg));
  const at = prev.filter((s) => s.weight_kg >= topW - 0.01);
  const rirVals = at.map((s) => s.rir).filter((r): r is number => r != null);
  const avgRir = rirVals.length ? rirVals.reduce((a, b) => a + b, 0) / rirVals.length : null;
  const allTop = at.length >= Math.min(plannedSets, 2) && at.every((s) => s.reps >= repHigh);
  const incDisplay = units === "imperial" ? 5 : usesDumbbells ? (kgToDisplay(topW, units) < 20 ? 1 : 2) : 2.5;

  if (allTop && (avgRir === null || avgRir >= 1)) {
    const nextW = displayToKg(kgToDisplay(topW, units) + incDisplay, units);
    return {
      action: "increase",
      weightKg: nextW,
      targetReps: Array(plannedSets).fill(repLow),
      message: `You hit the top of the range (${repHigh}) on every set. Add load (+${incDisplay} ${units === "imperial" ? "lb" : "kg"}) and rebuild from ${repLow} reps.`,
    };
  }
  if (at.some((s) => s.reps < repLow)) {
    return {
      action: "maintain",
      weightKg: topW,
      targetReps: Array(plannedSets).fill(repLow),
      message: `Some sets fell below ${repLow} reps. One session isn't a trend, so keep the load and aim for ${repLow}+ on every set. If it repeats, check sleep, food and effort.`,
    };
  }
  const targets = prev.filter((s) => s.weight_kg >= topW - 0.01).map((s) => Math.min(s.reps + 1, repHigh));
  while (targets.length < plannedSets) targets.push(targets[targets.length - 1] ?? repLow);
  return {
    action: "increase_reps",
    weightKg: topW,
    targetReps: targets.slice(0, Math.max(plannedSets, 1)),
    message: `Same load, add a rep on each set (cap ${repHigh}). Once every set reaches ${repHigh}, increase the weight.`,
  };
}

export type TrendStatus = "insufficient" | "progressing" | "stable" | "plateau" | "regressing";
export interface Trend {
  status: TrendStatus;
  message: string;
}

export function analyseTrend(sessions: Session[]): Trend {
  const valid = sessions.filter((s) => s.topE1rm > 0);
  if (valid.length < 3) {
    return { status: "insufficient", message: "Fewer than 3 logged sessions. Not enough data to judge a trend. One bad day means nothing." };
  }
  const last3 = valid.slice(-3);
  const earlier = valid.slice(0, -3);
  if (earlier.length === 0) {
    const gain = last3[2].topE1rm / last3[0].topE1rm;
    return gain >= 1.01
      ? { status: "progressing", message: "Estimated strength is rising across your first sessions." }
      : { status: "stable", message: "Flat across the first 3 sessions. Keep going; need more data before calling a plateau." };
  }
  const recentMax = Math.max(...last3.map((s) => s.topE1rm));
  const earlierMax = Math.max(...earlier.map((s) => s.topE1rm));
  const recentAvg = last3.reduce((a, s) => a + s.topE1rm, 0) / 3;
  const spanDays = differenceInCalendarDays(parseISO(last3[2].date), parseISO(last3[0].date));
  if (recentMax > earlierMax * 1.01) return { status: "progressing", message: "New estimated best within the last 3 sessions." };
  if (recentAvg < earlierMax * 0.93) {
    return {
      status: "regressing",
      message: "Performance is down more than 7% from your best across 3 sessions. Investigate recovery, sleep, calories and technique. A short deload may help.",
    };
  }
  if (spanDays >= 10) {
    return {
      status: "plateau",
      message: "No new estimated best in the last 3 sessions. Before adding sets, check effort (RIR), technique, sleep, protein/calories, consistency and exercise choice.",
    };
  }
  return { status: "stable", message: "Holding steady. Give it a bit longer before calling it a plateau." };
}

/* -------------------------------------------------------------------------- */
/* Volume                                                                     */
/* -------------------------------------------------------------------------- */

export function volumeLast7Days(sets: SetRow[], exById: Map<string, Exercise>) {
  const since = format(addDays(new Date(), -6), "yyyy-MM-dd");
  const setsBy: Record<string, number> = {};
  const workoutsBy: Record<string, Set<string>> = {};
  sets.forEach((s) => {
    const date = s.workouts?.scheduled_date ?? s.created_at.slice(0, 10);
    if (date < since || s.workouts?.status === "skipped") return;
    const m = exById.get(s.exercise_id)?.primary_muscle;
    if (!m) return;
    setsBy[m] = (setsBy[m] ?? 0) + 1;
    (workoutsBy[m] ??= new Set()).add(s.workout_id);
  });
  return MUSCLES.map((m) => ({
    muscle: m,
    sets: setsBy[m] ?? 0,
    frequency: workoutsBy[m]?.size ?? 0,
  }));
}

export const volumeStatus = (sets: number) =>
  sets < 8 ? "low" : sets > 22 ? "high" : sets < 10 ? "building" : "good";

/* -------------------------------------------------------------------------- */
/* Nutrition and recovery                                                     */
/* -------------------------------------------------------------------------- */

const ACTIVITY: Record<string, number> = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 };

export function nutritionTargets(p: Profile) {
  const w = p.weight_kg ?? 70;
  const h = p.height_cm ?? 175;
  const a = p.age ?? 25;
  const sexAdj = p.sex === "male" ? 5 : p.sex === "female" ? -161 : -78;
  const bmr = 10 * w + 6.25 * h - 5 * a + sexAdj;
  const tdee = bmr * (ACTIVITY[p.activity_level ?? "moderate"] ?? 1.55);
  const gaining = (p.target_weight_kg ?? w + 1) > w;
  const calories = Math.round((tdee + (gaining ? 300 : 0)) / 10) * 10;
  const protein = Math.round(w * 1.8);
  const fat = Math.round((calories * 0.25) / 9);
  const carbs = Math.max(0, Math.round((calories - protein * 4 - fat * 9) / 4));
  return { calories, protein, carbs, fat, water: Math.round((w * 35) / 100) * 100, tdee: Math.round(tdee), bmr: Math.round(bmr) };
}

export function readiness(log?: DailyLog | null): number | null {
  if (!log || log.sleep_quality == null || log.soreness == null || log.energy == null || log.fatigue == null) return null;
  let score = (log.sleep_quality + (6 - log.soreness) + log.energy + (6 - log.fatigue)) / 4;
  if (log.sleep_hours != null && log.sleep_hours < 6) score -= 0.5;
  return Math.max(0, Math.min(100, Math.round(score * 20)));
}

export const readinessLabel = (r: number | null) =>
  r == null ? "No check-in" : r >= 75 ? "Ready to push" : r >= 50 ? "Train, but stay controlled" : "Low: consider lighter work or rest";

/* -------------------------------------------------------------------------- */
/* Accountability                                                             */
/* -------------------------------------------------------------------------- */

export function weeklyAdherence(scheduleDays: number, workouts: Workout[], weeks = 4) {
  const out: { start: string; completed: number; target: number }[] = [];
  const thisWeek = weekStartDate();
  for (let i = weeks; i >= 0; i--) {
    const start = addDays(thisWeek, -7 * i);
    const s = format(start, "yyyy-MM-dd");
    const e = format(addDays(start, 6), "yyyy-MM-dd");
    const completed = workouts.filter((w) => w.status === "completed" && w.scheduled_date >= s && w.scheduled_date <= e).length;
    out.push({ start: s, completed, target: scheduleDays });
  }
  return out;
}

export function consistencyPct(weeks: { completed: number; target: number }[]) {
  const past = weeks.slice(0, -1).filter((w) => w.target > 0);
  if (!past.length) return null;
  const pct = past.reduce((a, w) => a + Math.min(w.completed, w.target) / w.target, 0) / past.length;
  return Math.round(pct * 100);
}

export function unloggedMisses(
  schedule: number[],
  workouts: Workout[],
  missed: MissedWorkout[],
  since: string
): string[] {
  const out: string[] = [];
  for (let i = 1; i <= 7; i++) {
    const d = addDays(new Date(), -i);
    const ds = format(d, "yyyy-MM-dd");
    if (ds < since || !schedule.includes(d.getDay())) continue;
    const did = workouts.some((w) => w.scheduled_date === ds && w.status === "completed");
    const logged = missed.some((m) => m.missed_on === ds);
    if (!did && !logged) out.push(ds);
  }
  return out;
}

const AVOIDABLE = ["motivation", "time"];
export function excusePattern(missed: MissedWorkout[]) {
  const since = format(addDays(new Date(), -30), "yyyy-MM-dd");
  const recent = missed.filter((m) => m.missed_on >= since);
  const counts: Record<string, number> = {};
  recent.forEach((m) => (counts[m.category] = (counts[m.category] ?? 0) + 1));
  const avoidable = recent.filter((m) => AVOIDABLE.includes(m.category)).length;
  const genuine = recent.length - avoidable;
  return { counts, avoidable, genuine, total: recent.length };
}

/* -------------------------------------------------------------------------- */
/* Insights (rule-based, computed from real data)                             */
/* -------------------------------------------------------------------------- */

export interface Insight {
  level: "good" | "info" | "warn";
  title: string;
  body: string;
  /** Casual, chat-style version of the same finding, used for coach messages. */
  chat?: string;
}

export function buildInsights(args: {
  profile: Profile;
  exercises: Exercise[];
  sets: SetRow[];
  workouts: Workout[];
  missed: MissedWorkout[];
  foodLogs: FoodLog[];
  todayLog?: DailyLog | null;
}): Insight[] {
  const { profile, exercises, sets, workouts, missed, foodLogs, todayLog } = args;
  const out: Insight[] = [];
  const exById = new Map(exercises.map((e) => [e.id, e]));
  const completed = workouts.filter((w) => w.status === "completed");

  if (todayLog?.pain_flag) {
    out.push({
      level: "warn",
      title: "You flagged pain today",
      chat: "Hey, you flagged pain today 😬 Burn and soreness are normal, but sharp, joint or lingering pain isn't. Don't push through it. Skip whatever sets it off, and if it hangs around, get it looked at by a clinician.",
      body: "Muscular burn and soreness are normal. Sharp, joint, or lingering pain is not. Don't train through it; skip the aggravating movement and get it assessed by a clinician if it persists.",
    });
  }

  if (completed.length < 2) {
    out.push({
      level: "info",
      title: "Baseline phase",
      chat: "Hey! I'm still getting to know you 👋 Log 2-3 sessions (weight, reps and how close to failure) and I'll start giving you proper feedback.",
      body: "I need at least 2-3 logged sessions before judging volume or progress. Log every set honestly (weight, reps, RIR).",
    });
  } else {
    const vol = volumeLast7Days(sets, exById);
    const prio = priorityMuscleSet(profile.priority_muscles);
    vol.filter((v) => prio.has(v.muscle) && v.sets < 10).forEach((v) =>
      out.push({
        level: "warn",
        title: `${cap(v.muscle)} volume is low`,
        chat: `Quick heads up: ${v.muscle} only got ${v.sets} hard sets in the last 7 days. For most growth we're aiming for 10+ a week. Are you finishing all the sets in your plan? Let's sort that before adding more.`,
        body: `${v.sets} hard sets in the last 7 days for a priority muscle. Research suggests roughly 10+ weekly sets for most growth. Check you're completing the prescribed sets before adding more.`,
      })
    );
    vol.filter((v) => v.sets > 22).forEach((v) =>
      out.push({
        level: "warn",
        title: `${cap(v.muscle)} volume is very high`,
        chat: `Whoa, ${v.muscle} is at ${v.sets} sets in 7 days. That's a lot! Past ~20 you get less back and recovery gets expensive. How's the soreness?`,
        body: `${v.sets} sets in 7 days. Past ~20 sets the returns shrink and recovery cost rises. Watch fatigue and soreness.`,
      })
    );
    const neglected = vol.filter((v) => v.sets === 0 && ["chest", "back", "shoulders", "quads", "hamstrings"].includes(v.muscle));
    if (neglected.length)
      out.push({
        level: "info",
        title: "Muscles not trained this week",
        chat: `I haven't seen any sets for ${neglected.map((n) => n.muscle).join(", ")} in the last 7 days. Can we fit those in this week?`,
        body: `No sets logged for ${neglected.map((n) => n.muscle).join(", ")} in the last 7 days.`,
      });

    const sessions = groupSessions(sets);
    sessions.forEach((ss, exId) => {
      const t = analyseTrend(ss);
      const name = exById.get(exId)?.name;
      if (!name) return;
      if (t.status === "plateau") out.push({ level: "warn", title: `${name}: plateau`, body: t.message, chat: `Heads up on ${name}. ${t.message}` });
      if (t.status === "regressing") out.push({ level: "warn", title: `${name}: performance dropping`, body: t.message, chat: `Heads up on ${name}. ${t.message}` });
    });
  }

  const ex = excusePattern(missed);
  if (ex.avoidable >= 3) {
    out.push({
      level: "warn",
      title: "Pattern: avoidable missed sessions",
      chat: `You've missed ${ex.avoidable} sessions in the last 30 days because of motivation or time. Be honest with me, what's getting in the way? Block the sessions in your calendar and set a "bare minimum" workout for the bad days.`,
      body: `${ex.avoidable} sessions in 30 days missed for motivation or time. Those are decisions, not circumstances. Put sessions in your calendar and set a minimum viable workout for bad days.`,
    });
  }
  if (ex.genuine >= 3) {
    out.push({
      level: "info",
      title: "Several missed sessions had real causes",
      chat: "A few of your missed sessions had real reasons, and that's totally fine. Don't force it when you're ill or injured. Ease back in with a bit less volume 👍",
      body: "Illness, injury and recovery needs are legitimate. Don't chase a streak by training unwell or injured. Re-enter at reduced volume.",
    });
  }

  const today = todayStr();
  const week = format(addDays(new Date(), -6), "yyyy-MM-dd");
  const days = new Set(foodLogs.filter((f) => f.logged_on >= week && f.logged_on <= today).map((f) => f.logged_on));
  if (days.size >= 3) {
    const avgProtein = foodLogs.filter((f) => f.logged_on >= week).reduce((a, f) => a + f.protein, 0) / days.size;
    const target = nutritionTargets(profile).protein;
    if (avgProtein < target * 0.8)
      out.push({
        level: "warn",
        title: "Protein is short",
        chat: `Your protein's been a bit low, about ${Math.round(avgProtein)} g on logged days vs a ~${target} g target 🍗 Let's fix that before we blame the programme.`,
        body: `Averaging ${Math.round(avgProtein)} g on logged days vs a ~${target} g target. Fix this before blaming your programme.`,
      });
  }

  if (!out.length)
    out.push({ level: "good", title: "No red flags", body: "Based on the data logged so far, nothing needs correcting. Keep stacking sessions." });
  return out;
}

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export { round };
