import type { Units } from "./units";

export interface Profile {
  id: string;
  display_name: string | null;
  units: Units;
  age: number | null;
  sex: string | null;
  height_cm: number | null;
  weight_kg: number | null;
  target_weight_kg: number | null;
  goal: string | null;
  experience: string | null;
  current_strength: string | null;
  days_per_week: number | null;
  schedule_days: number[] | null;
  injuries: string | null;
  equipment: string[] | null;
  diet_prefs: string | null;
  sleep_hours: number | null;
  activity_level: string | null;
  current_programme: string | null;
  priority_muscles: string[] | null;
  split: string | null;
  reminders_enabled: boolean | null;
  onboarded: boolean;
  assessment_done: boolean;
}

export interface Exercise {
  id: string;
  name: string;
  primary_muscle: string;
  secondary_muscles: string[] | null;
  equipment: string;
  movement_pattern: string | null;
  is_compound: boolean | null;
  rep_low: number | null;
  rep_high: number | null;
  instructions: string | null;
  technique: string | null;
  common_mistakes: string | null;
  safety: string | null;
  variations: string | null;
  substitutions: string | null;
  /** Dumbbell exercises: 'per_hand' = one dumbbell in each hand (logged weight is per dumbbell), 'single' = one dumbbell held (or one arm at a time). */
  weight_mode?: "total" | "per_hand" | "single";
}

export interface ProgramExercise {
  id: string;
  program_day_id: string;
  exercise_id: string;
  position: number;
  sets: number;
  rep_low: number;
  rep_high: number;
  rir: number | null;
  rest_seconds: number | null;
  rationale: string | null;
  exercises: Exercise;
}

export interface ProgramDay {
  id: string;
  program_id: string;
  day_index: number;
  name: string;
  focus: string | null;
  program_exercises: ProgramExercise[];
}

export interface Program {
  id: string;
  name: string;
  split: string;
  rationale: string | null;
  active: boolean;
  created_at: string;
  program_days: ProgramDay[];
}

export interface Workout {
  id: string;
  program_day_id: string | null;
  name: string;
  scheduled_date: string;
  status: "in_progress" | "completed" | "skipped";
  started_at: string | null;
  completed_at: string | null;
  notes: string | null;
  is_assessment: boolean | null;
  plan_override: import("./adapt").PlanItem[] | null;
  adjustment: string | null;
}

export interface SetRow {
  id: string;
  workout_id: string;
  exercise_id: string;
  set_number: number;
  weight_kg: number;
  reps: number;
  rir: number | null;
  notes: string | null;
  created_at: string;
  workouts?: { scheduled_date: string; status: string; name: string };
}

export interface Measurement {
  id: string;
  measured_on: string;
  weight_kg: number | null;
  chest_cm: number | null;
  upper_arm_cm: number | null;
  forearm_cm: number | null;
  shoulders_cm: number | null;
  waist_cm: number | null;
  thigh_cm: number | null;
  calf_cm: number | null;
  neck_cm: number | null;
}

export interface FoodItem {
  id: string;
  name: string;
  region: string;
  serving: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface FoodLog {
  id: string;
  logged_on: string;
  meal: string;
  name: string;
  quantity: number;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface DailyLog {
  id: string;
  log_date: string;
  water_ml: number | null;
  sleep_hours: number | null;
  sleep_quality: number | null;
  soreness: number | null;
  energy: number | null;
  fatigue: number | null;
  pain_flag: boolean | null;
  notes: string | null;
}

export interface MissedWorkout {
  id: string;
  missed_on: string;
  category: string;
  note: string | null;
}

export interface CoachMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at: string;
}
