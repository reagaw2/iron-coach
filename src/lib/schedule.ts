import { supabase } from "@/integrations/supabase/client";
import { todayStr } from "./engine";
import type { PlanItem } from "./adapt";
import type { Program, ProgramDay, Workout } from "./types";

export function nextDayIndex(program: Program, workouts: Workout[]): number {
  const idx = new Map(program.program_days.map((d) => [d.id, d.day_index]));
  const last = workouts
    .filter((w) => w.status === "completed" && w.program_day_id && idx.has(w.program_day_id))
    .sort((a, b) => (b.completed_at ?? b.scheduled_date).localeCompare(a.completed_at ?? a.scheduled_date))[0];
  if (!last) return 0;
  return (idx.get(last.program_day_id!)! + 1) % program.program_days.length;
}

export interface WorkoutAdjustment {
  label: string;
  items: PlanItem[];
}

/** Returns the id of an in-progress workout (resuming it) or creates a new one, optionally with an adjusted plan. */
export async function startWorkout(userId: string, day: ProgramDay, isAssessment: boolean, adjustment?: WorkoutAdjustment): Promise<string> {
  const { data: existing } = await supabase.from("workouts").select("id").eq("user_id", userId).eq("status", "in_progress").limit(1);
  if (existing && existing.length) return existing[0].id as string;
  const { data, error } = await supabase
    .from("workouts")
    .insert({
      user_id: userId,
      program_day_id: day.id,
      name: adjustment ? `${day.name} (${adjustment.label.toLowerCase()})` : day.name,
      scheduled_date: todayStr(),
      status: "in_progress",
      is_assessment: isAssessment && !adjustment,
      plan_override: adjustment ? adjustment.items : null,
      adjustment: adjustment ? adjustment.label : null,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}
