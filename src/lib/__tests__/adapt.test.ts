import { describe, expect, it } from "vitest";
import { adaptSession, estimateMinutes } from "../adapt";
import type { Exercise, ProgramDay, ProgramExercise } from "../types";

const ex = (id: string, name: string, muscle: string, equipment: string, compound: boolean, secondary: string[] = [], reps: [number, number] = [8, 12]): Exercise => ({
  id, name, primary_muscle: muscle, secondary_muscles: secondary, equipment, movement_pattern: null, is_compound: compound,
  rep_low: reps[0], rep_high: reps[1], instructions: null, technique: null, common_mistakes: null, safety: null, variations: null, substitutions: null,
});

const library: Exercise[] = [
  ex("bench", "Bench Press", "chest", "barbell,bench", true, ["triceps", "shoulders"]),
  ex("row", "Barbell Row", "back", "barbell", true, ["biceps"]),
  ex("ohp", "Overhead Press", "shoulders", "barbell", true, ["triceps"]),
  ex("lat", "Lateral Raise", "shoulders", "dumbbells", false),
  ex("tri", "Triceps Pushdown", "triceps", "pushdown", false),
  ex("curl", "Barbell Curl", "biceps", "barbell", false),
  ex("pushup", "Push-Up", "chest", "bodyweight", true, ["triceps"], [10, 25]),
  ex("pike", "Pike Push-Up", "shoulders", "bodyweight", true, ["triceps"], [6, 15]),
];
const byId = new Map(library.map((e) => [e.id, e]));
const pe = (id: string, sets: number, rest: number, i: number): ProgramExercise => ({
  id: `pe${i}`, program_day_id: "d", exercise_id: id, position: i, sets, rep_low: 8, rep_high: 12, rir: 2, rest_seconds: rest, rationale: null, exercises: byId.get(id)!,
});
const day: ProgramDay = {
  id: "d", program_id: "p", day_index: 0, name: "Upper A", focus: "x",
  program_exercises: [pe("bench", 4, 150, 0), pe("row", 3, 150, 1), pe("ohp", 3, 150, 2), pe("lat", 3, 90, 3), pe("tri", 3, 90, 4), pe("curl", 3, 90, 5)],
};
const opts = { exercises: library };

describe("express", () => {
  it("fits the time limit, keeps the big lifts first and drops the small ones", () => {
    const s = adaptSession(day, "express", { ...opts, maxMinutes: 30 });
    expect(s.minutes).toBeLessThanOrEqual(30);
    expect(s.items.length).toBeLessThan(day.program_exercises.length);
    expect(s.items[0].name).toBe("Bench Press");
    expect(s.items.every((i) => i.sets <= 3)).toBe(true);
  });
  it("estimates minutes from sets and rest", () => expect(estimateMinutes([{ sets: 2, rest_seconds: 75 }])).toBe(4));
});

describe("light and re-entry", () => {
  it("light removes a set and adds a rep in reserve, never below 2 sets", () => {
    const s = adaptSession(day, "light", opts);
    expect(s.items[0].sets).toBe(3);
    expect(s.items[0].rir).toBe(3);
    expect(s.items.every((i) => i.sets >= 2)).toBe(true);
  });
  it("re-entry after two weeks roughly halves the volume", () => {
    const s = adaptSession(day, "reentry", { ...opts, daysAway: 16 });
    expect(s.items[0].sets).toBe(2);
    expect(s.items[0].rir).toBe(4);
    expect(s.notes[0]).toMatch(/16 days/);
  });
});

describe("injury", () => {
  it("removes exercises that load the affected muscle, including as a secondary", () => {
    const s = adaptSession(day, "injury", { ...opts, avoid: ["shoulders"] });
    const names = s.items.map((i) => i.name);
    expect(names).not.toContain("Overhead Press");
    expect(names).not.toContain("Lateral Raise");
    expect(names).not.toContain("Bench Press"); // shoulders are secondary
    expect(names).toContain("Barbell Curl");
  });
  it("can leave nothing, so the caller can suggest rest", () => {
    const s = adaptSession(day, "injury", { ...opts, avoid: ["chest", "back", "shoulders", "triceps", "biceps"] });
    expect(s.items).toHaveLength(0);
  });
});

describe("travel", () => {
  it("swaps to bodyweight versions of the same muscle and drops what has none", () => {
    const s = adaptSession(day, "travel", opts);
    const names = s.items.map((i) => i.name);
    expect(names).toContain("Push-Up");
    expect(names).toContain("Pike Push-Up");
    expect(names).not.toContain("Barbell Row"); // no bodyweight back exercise in this library
    expect(new Set(names).size).toBe(names.length);
    expect(s.notes[0]).toMatch(/dropped/);
  });
});
