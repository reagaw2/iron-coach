import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoachOrchestrator, durationWords } from "../coachOrchestrator";
import { WorkoutEventBus, type WorkoutEvent } from "../workoutEvents";
import { setup, type FakeSynth } from "./fakes";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function mk() {
  const base = setup();
  const coach = new CoachOrchestrator(base.speech, { now: () => base.clock.t });
  const bus = new WorkoutEventBus();
  const off = coach.attach(bus);
  return { ...base, coach, bus, off };
}

/** Finish every utterance that is currently speaking or queued. */
function drain(synth: FakeSynth) {
  let n = -1;
  while (synth.spoken.length !== n) {
    n = synth.spoken.length;
    synth.last()?.onend?.();
  }
}

const exercise = (over: Partial<Extract<WorkoutEvent, { type: "exercise_changed" }>> = {}): WorkoutEvent => ({
  type: "exercise_changed",
  key: "ex-1",
  exerciseId: "bench",
  exerciseName: "Bench Press",
  sets: 3,
  repLow: 6,
  repHigh: 10,
  rir: 2,
  setsLogged: 0,
  suggestedWeightKg: 62.5,
  establishWeight: false,
  units: "metric",
  ...over,
});

const setLogged = (n: number, over: Partial<Extract<WorkoutEvent, { type: "set_logged" }>> = {}): WorkoutEvent => ({
  type: "set_logged",
  key: `set-${n}`,
  exerciseName: "Bench Press",
  setNumber: n,
  setsPrescribed: 3,
  weightKg: 60,
  reps: 8,
  units: "metric",
  ...over,
});

describe("activation", () => {
  it("ignores events until voice coaching is started by the user", () => {
    const { synth, bus } = mk();
    bus.emit(setLogged(1));
    expect(synth.spoken).toHaveLength(0);
  });

  it("introduces the workout using its real name and exercise count", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit({ type: "workout_started", key: "w", workoutName: "Push Day", exerciseCount: 4, isAssessment: false });
    expect(synth.last().text).toBe("Alright, let's get started. Today is Push Day. You've got 4 exercises on the plan.");
  });

  it("mentions the baseline only for assessment sessions", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit({ type: "workout_started", key: "w", workoutName: "Pull Day", exerciseCount: 1, isAssessment: true });
    expect(synth.last().text).toMatch(/1 exercise on the plan/);
    expect(synth.last().text).toMatch(/baseline/);
  });
});

describe("announcements are grounded in the event data", () => {
  it("announces exercise name, sets, rep range, suggested weight and reps in reserve", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(exercise());
    expect(synth.last().text).toBe("Next up: Bench Press. 3 sets of 6 to 10 reps. Start around 62.5 kilograms. Keep about 2 reps in reserve.");
  });

  it("uses pounds for imperial users", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(exercise({ units: "imperial", suggestedWeightKg: 45.359237 }));
    expect(synth.last().text).toMatch(/Start around 100 pounds/);
  });

  it("does not invent a weight when there is no history", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(exercise({ suggestedWeightKg: null, establishWeight: true }));
    expect(synth.last().text).not.toMatch(/Start around/);
    expect(synth.last().text).toMatch(/Find a working weight/);
  });

  it("says nothing about weight when there is neither a suggestion nor a baseline request", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(exercise({ suggestedWeightKg: null, establishWeight: false, rir: null, repHigh: 6 }));
    expect(synth.last().text).toBe("Next up: Bench Press. 3 sets of 6 reps.");
  });

  it("announces the actual logged weight and reps", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(2, { weightKg: 62.5, reps: 7 }));
    expect(synth.last().text).toBe("Got it. Set 2: 62.5 kilograms for 7 reps.");
  });

  it("handles bodyweight sets and the final prescribed set", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(3, { weightKg: 0, reps: 12 }));
    expect(synth.last().text).toBe("Got it. Set 3: 12 reps, no added weight. That's your last set of Bench Press.");
  });
});

describe("duplicate prevention", () => {
  it("speaks a repeated event once even if the speech-level duplicate window has passed", () => {
    const { synth, bus, coach, clock } = mk();
    coach.start();
    bus.emit(setLogged(1));
    drain(synth);
    clock.t = 5000; // > speech duplicate window (3 s), < event window (10 s)
    bus.emit(setLogged(1));
    drain(synth);
    expect(synth.spoken).toHaveLength(1);
  });

  it("treats the same event as new after the window has passed (e.g. a set deleted and logged again)", () => {
    const { synth, bus, coach, clock } = mk();
    coach.start();
    bus.emit(setLogged(1));
    drain(synth);
    clock.t = 20_000;
    bus.emit(setLogged(1));
    expect(synth.spoken).toHaveLength(2);
  });

  it("does not re-announce the exercise that is already current, but does on a real change", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(exercise({ key: "a1" }));
    drain(synth);
    bus.emit(exercise({ key: "a2" })); // same exercise, new key (e.g. re-render or re-tap)
    expect(synth.spoken).toHaveLength(1);
    bus.emit(exercise({ key: "b1", exerciseId: "row", exerciseName: "Barbell Row" }));
    drain(synth);
    expect(synth.last().text).toMatch(/^Next up: Barbell Row/);
    bus.emit(exercise({ key: "a3" }));
    expect(synth.last().text).toMatch(/^Next up: Bench Press/);
  });
});

describe("rest announcements", () => {
  it("formats rest durations", () => {
    expect(durationWords(45)).toBe("45 seconds");
    expect(durationWords(60)).toBe("1 minute");
    expect(durationWords(75)).toBe("1 minute 15 seconds");
    expect(durationWords(120)).toBe("2 minutes");
    expect(durationWords(1)).toBe("1 second");
  });

  it("announces the rest duration and the 15 second warning", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit({ type: "rest_started", key: "r", seconds: 90 });
    expect(synth.last().text).toBe("Rest for 1 minute 30 seconds. Breathe.");
    drain(synth);
    bus.emit({ type: "rest_warning", key: "rw", secondsRemaining: 15 });
    expect(synth.last().text).toBe("15 seconds left. Start getting set up.");
  });

  it("tells the user which set is next when rest completes", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(2));
    drain(synth);
    bus.emit({ type: "rest_completed", key: "rc" });
    expect(synth.last().text).toBe("Time's up. Get ready for set 3 of 3 on Bench Press.");
  });

  it("points to the next exercise after the last prescribed set", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(3));
    drain(synth);
    bus.emit({ type: "rest_completed", key: "rc" });
    expect(synth.last().text).toBe("Time's up. Move on to your next exercise when you're ready.");
  });

  it("falls back to a generic message when no exercise context exists", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit({ type: "rest_completed", key: "rc" });
    expect(synth.last().text).toBe("Time's up. Get ready for your next set.");
  });

  it("uses the exercise context from the most recent exercise change", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(exercise({ setsLogged: 1 }));
    drain(synth);
    bus.emit({ type: "rest_completed", key: "rc" });
    expect(synth.last().text).toBe("Time's up. Get ready for set 2 of 3 on Bench Press.");
  });

  it("replaces a queued countdown warning with the rest-over message", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(1)); // speaking
    bus.emit({ type: "rest_warning", key: "rw", secondsRemaining: 15 }); // queued
    bus.emit({ type: "rest_completed", key: "rc" }); // replaces the warning
    drain(synth);
    expect(synth.texts.some((t) => t.includes("15 seconds left"))).toBe(false);
    expect(synth.texts.some((t) => t.startsWith("Time's up"))).toBe(true);
  });

  it("drops a stale countdown warning that could not be spoken in time", () => {
    const { synth, bus, coach, clock } = mk();
    coach.start();
    bus.emit(setLogged(1));
    bus.emit({ type: "rest_warning", key: "rw", secondsRemaining: 15 });
    clock.t = 7000;
    drain(synth);
    expect(synth.texts.some((t) => t.includes("left"))).toBe(false);
  });
});

describe("pause, resume, mute", () => {
  it("skips events while paused and speaks again after resume", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    coach.pause();
    bus.emit({ type: "rest_completed", key: "rc" });
    expect(synth.spoken).toHaveLength(0);
    expect(coach.getSnapshot().paused).toBe(true);
    coach.resume();
    bus.emit({ type: "rest_completed", key: "rc" });
    expect(synth.spoken).toHaveLength(1);
    expect(coach.getSnapshot().paused).toBe(false);
  });

  it("pausing silences speech that is already playing or queued", () => {
    const { synth, speech, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(1));
    bus.emit({ type: "rest_started", key: "r", seconds: 60 });
    coach.pause();
    expect(speech.getSnapshot()).toMatchObject({ speaking: false, queued: 0 });
    expect(synth.cancels).toBeGreaterThan(0);
  });

  it("muting silences immediately and unmuting restores speech", () => {
    const { synth, speech, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(1));
    coach.setMuted(true);
    expect(speech.getSnapshot()).toMatchObject({ speaking: false, muted: true });
    bus.emit(setLogged(2));
    expect(synth.spoken).toHaveLength(1);
    coach.setMuted(false);
    bus.emit(setLogged(3));
    expect(synth.spoken).toHaveLength(2);
  });

  it("test voice speaks a sample without needing a workout event, and reports failure when muted", () => {
    const { synth, coach } = mk();
    expect(coach.testVoice()).toBe(true);
    expect(synth.last().text).toMatch(/it's your coach/);
    coach.setMuted(true);
    expect(coach.testVoice()).toBe(false);
  });
});

describe("stop, completion and abandonment", () => {
  it("stop cancels speech, ignores later events, and a restart begins clean", () => {
    const { synth, bus, coach, clock } = mk();
    coach.start();
    bus.emit(setLogged(1));
    coach.stop();
    expect(synth.cancels).toBeGreaterThan(0);
    expect(coach.getSnapshot().active).toBe(false);
    bus.emit(setLogged(2));
    expect(synth.spoken).toHaveLength(1);

    clock.t = 5000;
    coach.start();
    bus.emit(setLogged(1)); // same key as before stop: dedupe history was cleared
    expect(synth.spoken).toHaveLength(2);
  });

  it("completion discards pending speech, speaks a short closing message, then ignores further events", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(1));
    bus.emit({ type: "rest_started", key: "r", seconds: 90 }); // queued
    bus.emit({ type: "workout_completed", key: "done", workoutName: "Push Day", setsLogged: 9 });
    expect(synth.last().text).toBe("That's the session done. You logged 9 sets. Eat, drink some water, and get a good night's sleep.");
    expect(synth.texts.some((t) => t.startsWith("Rest for 1 minute"))).toBe(false);
    expect(coach.getSnapshot().finished).toBe(true);
    drain(synth);
    const n = synth.spoken.length;
    bus.emit(setLogged(2));
    expect(synth.spoken).toHaveLength(n);
  });

  it("abandoning the workout silences everything and deactivates the coach", () => {
    const { synth, speech, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(1));
    bus.emit({ type: "rest_started", key: "r", seconds: 90 });
    bus.emit({ type: "workout_abandoned", key: "x" });
    expect(speech.getSnapshot()).toMatchObject({ speaking: false, queued: 0 });
    expect(coach.getSnapshot()).toMatchObject({ active: false, finished: true });
    bus.emit(setLogged(2));
    expect(synth.spoken).toHaveLength(1);
  });

  it("safety warnings interrupt routine coaching", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(1));
    bus.emit({ type: "safety_warning", key: "s", text: "Stop the set if you feel pain." });
    vi.advanceTimersByTime(100);
    expect(synth.last().text).toBe("Stop the set if you feel pain.");
  });
});

describe("cleanup", () => {
  it("leaves no timers or subscriptions behind when the workout screen goes away", () => {
    const { synth, speech, bus, coach, off } = mk();
    const changes = vi.fn();
    const unsub = coach.subscribe(changes);
    coach.start();
    bus.emit(setLogged(1));
    bus.emit({ type: "rest_started", key: "r", seconds: 90 });
    expect(bus.size).toBe(1);

    // What useVoiceCoach does on unmount:
    unsub();
    off();
    coach.stop();
    speech.destroy();

    expect(bus.size).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
    expect(synth.listeners.size).toBe(0);
    bus.emit(setLogged(2));
    expect(synth.texts).toEqual(["Got it. Set 1: 60 kilograms for 8 reps."]);
  });

  it("notifies subscribers when its state changes", () => {
    const { coach } = mk();
    const fn = vi.fn();
    coach.subscribe(fn);
    coach.start();
    coach.pause();
    coach.resume();
    coach.stop();
    expect(fn).toHaveBeenCalledTimes(4);
  });
});

describe("coach transcript", () => {
  it("records what the coach said, rotates openers, and keeps messages while muted", () => {
    const { synth, bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(1));
    drain(synth);
    bus.emit(setLogged(2));
    drain(synth);
    coach.setMuted(true);
    bus.emit(setLogged(3));
    const texts = coach.getSnapshot().messages.map((m) => m.text);
    expect(texts).toHaveLength(3);
    expect(texts[0]).toMatch(/^Got it\./);
    expect(texts[1]).toMatch(/^Logged\./);
    expect(texts[2]).toMatch(/^Noted\./);
    expect(synth.spoken).toHaveLength(2);
  });

  it("does not record duplicates or events ignored while paused, and flags safety messages", () => {
    const { bus, coach } = mk();
    coach.start();
    bus.emit(setLogged(1));
    bus.emit(setLogged(1));
    coach.pause();
    bus.emit({ type: "rest_completed", key: "rc" });
    coach.resume();
    bus.emit({ type: "safety_warning", key: "s", text: "Stop the set if you feel pain." });
    const msgs = coach.getSnapshot().messages;
    expect(msgs).toHaveLength(2);
    expect(msgs[1].kind).toBe("safety");
  });
});

describe("event bus", () => {
  it("keeps delivering to other listeners if one throws", () => {
    const bus = new WorkoutEventBus();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const ok = vi.fn();
    bus.subscribe(() => {
      throw new Error("bad listener");
    });
    bus.subscribe(ok);
    bus.emit({ type: "rest_completed", key: "k" });
    expect(ok).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
