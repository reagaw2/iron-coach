export type Intensity = "light" | "moderate" | "high";

export interface RecoveryInput {
  /** The sets logged in today's completed workout(s). */
  sets: { rir: number | null }[];
  /** Sleep hours the student recorded for last night, if any. */
  sleepHours: number | null;
  /** Water recorded today, in ml. */
  waterMl: number;
  /** The student's normal daily water target, in ml. */
  waterTargetMl: number;
  proteinLeftG: number;
}

export interface RecoveryAdvice {
  intensity: Intensity;
  sleepMinHours: number;
  waterMinMl: number;
  lines: { icon: "sleep" | "water" | "food"; text: string }[];
}

const SLEEP_MIN: Record<Intensity, number> = { light: 7, moderate: 7.5, high: 8 };
const WATER_EXTRA_ML: Record<Intensity, number> = { light: 0, moderate: 250, high: 500 };
export const INTENSITY_LABEL: Record<Intensity, string> = { light: "light", moderate: "moderate", high: "high" };

/**
 * Rule-of-thumb session intensity from what was actually logged: how many sets, and how many were taken within
 * 1 rep of failure. It is an estimate, not a measurement.
 */
export function sessionIntensity(sets: { rir: number | null }[]): Intensity | null {
  if (!sets.length) return null;
  const hard = sets.filter((s) => s.rir != null && s.rir <= 1).length;
  const share = hard / sets.length;
  if (sets.length >= 22 || (sets.length >= 12 && share >= 0.5)) return "high";
  if (sets.length >= 12 || share >= 0.3) return "moderate";
  return "light";
}

const litres = (ml: number) => `${(Math.round(ml / 100) / 10).toFixed(1)} L`;
const hrs = (h: number) => `${Math.round(h * 10) / 10} h`;

/** Minimum sleep and water for recovery, based on today's session and what the student has recorded. */
export function recoveryAdvice(i: RecoveryInput): RecoveryAdvice | null {
  const intensity = sessionIntensity(i.sets);
  if (!intensity) return null;

  const sleepMin = SLEEP_MIN[intensity];
  const waterMin = Math.round((i.waterTargetMl + WATER_EXTRA_ML[intensity]) / 100) * 100;
  const lines: RecoveryAdvice["lines"] = [];

  if (i.sleepHours == null) {
    lines.push({ icon: "sleep", text: `You haven't recorded last night's sleep. After a ${intensity} session, get at least ${hrs(sleepMin)} tonight.` });
  } else if (i.sleepHours < sleepMin) {
    lines.push({ icon: "sleep", text: `You recorded ${hrs(i.sleepHours)} last night, which is ${hrs(sleepMin - i.sleepHours)} under what a ${intensity} session needs. Get at least ${hrs(sleepMin)} tonight, so aim for an earlier bedtime.` });
  } else {
    lines.push({ icon: "sleep", text: `You recorded ${hrs(i.sleepHours)} last night, which covers a ${intensity} session. Keep it at ${hrs(sleepMin)} or more tonight.` });
  }

  const left = waterMin - i.waterMl;
  if (left > 0) {
    lines.push({ icon: "water", text: `Drink at least ${litres(waterMin)} today. You've logged ${litres(i.waterMl)}, so about ${litres(left)} to go.` });
  } else {
    lines.push({ icon: "water", text: `You've logged ${litres(i.waterMl)}, which meets today's minimum of ${litres(waterMin)}. Keep sipping through the evening.` });
  }

  lines.push({
    icon: "food",
    text: i.proteinLeftG > 5 ? `You're about ${Math.round(i.proteinLeftG)} g short of your protein target. Have a protein-rich meal to help muscle repair.` : "Your protein target is covered today. Keep your next meal balanced.",
  });

  return { intensity, sleepMinHours: sleepMin, waterMinMl: waterMin, lines };
}
