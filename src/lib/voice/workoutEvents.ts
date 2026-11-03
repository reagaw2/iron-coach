import type { Units } from "../units";

/** Everything the voice coach can react to. Values come straight from the workout's own data. */
export type WorkoutEvent =
  | { type: "workout_started"; key: string; workoutName: string; exerciseCount: number; isAssessment: boolean }
  | {
      type: "exercise_changed";
      key: string;
      exerciseId: string;
      exerciseName: string;
      sets: number;
      repLow: number;
      repHigh: number;
      rir: number | null;
      setsLogged: number;
      /** Suggested working weight in kg, or null when there is no history to base one on. */
      suggestedWeightKg: number | null;
      /** True when the app has no baseline yet and asks the user to find a working weight. */
      establishWeight: boolean;
      units: Units;
    }
  | {
      type: "set_logged";
      key: string;
      exerciseName: string;
      setNumber: number;
      setsPrescribed: number;
      weightKg: number;
      reps: number;
      units: Units;
    }
  | { type: "rest_started"; key: string; seconds: number }
  | { type: "rest_warning"; key: string; secondsRemaining: number }
  | { type: "rest_completed"; key: string }
  | { type: "workout_completed"; key: string; workoutName: string; setsLogged: number }
  | { type: "workout_abandoned"; key: string }
  | { type: "safety_warning"; key: string; text: string };

export type WorkoutEventType = WorkoutEvent["type"];
type Listener = (e: WorkoutEvent) => void;

export class WorkoutEventBus {
  private listeners = new Set<Listener>();

  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  emit(e: WorkoutEvent) {
    for (const l of [...this.listeners]) {
      try {
        l(e);
      } catch (err) {
        console.error("[voice] event listener failed", err);
      }
    }
  }

  get size() {
    return this.listeners.size;
  }
}
