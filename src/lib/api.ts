import { useQuery } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { buildProgram } from "./engine";
import type {
  CoachMessage,
  DailyLog,
  Exercise,
  FoodItem,
  FoodLog,
  Measurement,
  MissedWorkout,
  Profile,
  Program,
  SetRow,
  Workout,
} from "./types";

const ago = (days: number) => format(addDays(new Date(), -days), "yyyy-MM-dd");

function unwrap<T>(res: { data: T | null; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
}

export function useExercises() {
  return useQuery({
    queryKey: ["exercises"],
    staleTime: Infinity,
    queryFn: async () =>
      unwrap(await supabase.from("exercises").select("*").order("name")) as Exercise[],
  });
}

export function useFoods() {
  return useQuery({
    queryKey: ["foods"],
    staleTime: Infinity,
    queryFn: async () =>
      unwrap(await supabase.from("foods").select("*").order("name")) as FoodItem[],
  });
}

export interface CustomFood {
  id: string;
  name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  last_used_at: string;
}

export function useCustomFoods() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["custom_foods", user?.id],
    enabled: !!user,
    queryFn: async () =>
      unwrap(await supabase.from("custom_foods").select("*").order("last_used_at", { ascending: false })) as CustomFood[],
  });
}

export function useSets(days = 120) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["sets", user?.id, days],
    enabled: !!user,
    queryFn: async () =>
      unwrap(
        await supabase
          .from("workout_sets")
          .select("*, workouts!inner(scheduled_date,status,name)")
          .gte("workouts.scheduled_date", ago(days))
          .order("created_at")
      ) as SetRow[],
  });
}

export function useWorkouts(days = 120) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["workouts", user?.id, days],
    enabled: !!user,
    queryFn: async () => {
      const rows = unwrap(
        await supabase
          .from("workouts")
          .select("*")
          .gte("scheduled_date", ago(days))
          .order("scheduled_date", { ascending: false })
      ) as Workout[];
      // A session opened on an earlier day with nothing logged was never really started: discard it.
      const today = new Date().toLocaleDateString("en-CA");
      const stale = rows.filter((w) => w.status === "in_progress" && w.scheduled_date < today);
      if (!stale.length) return rows;
      const ids = stale.map((w) => w.id);
      const { data: used } = await supabase.from("workout_sets").select("workout_id").in("workout_id", ids);
      const withSets = new Set((used ?? []).map((s) => s.workout_id as string));
      const empty = ids.filter((id) => !withSets.has(id));
      if (empty.length) await supabase.from("workouts").delete().in("id", empty);
      return rows.filter((w) => !empty.includes(w.id));
    },
  });
}

export function useProgram() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["program", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const rows = unwrap(
        await supabase
          .from("programs")
          .select("*, program_days(*, program_exercises(*, exercises(*)))")
          .eq("active", true)
          .order("created_at", { ascending: false })
          .limit(1)
      ) as Program[];
      const p = rows[0] ?? null;
      if (p) {
        p.program_days.sort((a, b) => a.day_index - b.day_index);
        p.program_days.forEach((d) => d.program_exercises.sort((a, b) => a.position - b.position));
      }
      return p;
    },
  });
}

export function useMeasurements() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["measurements", user?.id],
    enabled: !!user,
    queryFn: async () =>
      unwrap(
        await supabase.from("body_measurements").select("*").order("measured_on")
      ) as Measurement[],
  });
}

export function useFoodLogs(days = 14) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["food_logs", user?.id, days],
    enabled: !!user,
    queryFn: async () =>
      unwrap(
        await supabase.from("food_logs").select("*").gte("logged_on", ago(days)).order("logged_on")
      ) as FoodLog[],
  });
}

export function useDailyLogs(days = 30) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["daily_logs", user?.id, days],
    enabled: !!user,
    queryFn: async () =>
      unwrap(
        await supabase.from("daily_logs").select("*").gte("log_date", ago(days)).order("log_date")
      ) as DailyLog[],
  });
}

export function useMissed() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["missed", user?.id],
    enabled: !!user,
    queryFn: async () =>
      unwrap(
        await supabase.from("missed_workouts").select("*").gte("missed_on", ago(120)).order("missed_on", { ascending: false })
      ) as MissedWorkout[],
  });
}

export function useCoachMessages() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ["coach_messages", user?.id],
    enabled: !!user,
    queryFn: async () =>
      unwrap(
        await supabase.from("coach_messages").select("*").order("created_at", { ascending: false }).limit(100)
      ).reverse() as CoachMessage[],
  });
}

export async function generateAndSaveProgram(userId: string, profile: Profile, exercises: Exercise[]) {
  const plan = buildProgram(profile, exercises);
  await supabase.from("programs").update({ active: false }).eq("user_id", userId).eq("active", true);
  const prog = unwrap(
    await supabase
      .from("programs")
      .insert({ user_id: userId, name: plan.name, split: plan.split, rationale: plan.rationale })
      .select()
      .single()
  ) as { id: string };
  for (let i = 0; i < plan.days.length; i++) {
    const d = plan.days[i];
    const day = unwrap(
      await supabase
        .from("program_days")
        .insert({ user_id: userId, program_id: prog.id, day_index: i, name: d.name, focus: d.focus })
        .select()
        .single()
    ) as { id: string };
    const rows = d.exercises.map((e) => ({ ...e, user_id: userId, program_day_id: day.id }));
    if (rows.length) unwrap(await supabase.from("program_exercises").insert(rows).select());
  }
}
