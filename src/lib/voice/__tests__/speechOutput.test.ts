import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SpeechOutput, pickDefaultVoice, MAX_RATE, MIN_RATE, type VoiceLike } from "../speechOutput";
import { setup } from "./fakes";

const voice = (name: string, lang: string, local: boolean): VoiceLike => ({ voiceURI: name, name, lang, localService: local });

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("speech queue", () => {
  it("speaks one message at a time and never overlaps", () => {
    const { synth, speech } = setup();
    speech.speak("First");
    speech.speak("Second");
    speech.speak("Third");
    expect(synth.texts).toEqual(["First"]); // others wait
    expect(speech.getSnapshot().queued).toBe(2);
    synth.last().onend!();
    expect(synth.texts).toEqual(["First", "Second"]);
    synth.last().onend!();
    synth.last().onend!();
    expect(synth.texts).toEqual(["First", "Second", "Third"]);
    expect(speech.getSnapshot().speaking).toBe(false);
  });

  it("lets a safety warning jump the queue and interrupt normal speech, without replaying the interrupted message", () => {
    const { synth, speech } = setup();
    speech.speak("Normal A");
    speech.speak("Normal B");
    speech.speak("Stop now", { priority: "safety" });
    expect(synth.cancels).toBeGreaterThan(0);
    vi.advanceTimersByTime(100);
    expect(synth.last().text).toBe("Stop now");
    synth.last().onend!();
    expect(synth.last().text).toBe("Normal B");
    expect(synth.texts.filter((t) => t === "Normal A")).toHaveLength(1);
  });

  it("does not interrupt an in-progress safety message with another normal one", () => {
    const { synth, speech } = setup();
    speech.speak("Safety one", { priority: "safety" });
    speech.speak("Chatter");
    expect(synth.cancels).toBe(0);
    expect(synth.texts).toEqual(["Safety one"]);
  });

  it("ignores late events from a cancelled utterance", () => {
    const { synth, speech } = setup();
    speech.speak("Old");
    const old = synth.last();
    speech.speak("Urgent", { priority: "safety" });
    vi.advanceTimersByTime(100);
    expect(synth.last().text).toBe("Urgent");
    old.onerror!({ error: "canceled" });
    old.onend!();
    expect(speech.getSnapshot().speaking).toBe(true); // Urgent still current
    expect(speech.getSnapshot().error).toBeNull();
  });
});

describe("duplicate suppression", () => {
  it("drops identical text that is already queued or speaking", () => {
    const { synth, speech } = setup();
    expect(speech.speak("Hello")).toBe(true);
    expect(speech.speak("Hello")).toBe(false);
    speech.speak("Other");
    expect(speech.speak("Other")).toBe(false);
    expect(synth.texts).toEqual(["Hello"]);
  });

  it("drops identical text spoken moments ago but allows it later, and force bypasses", () => {
    const { synth, speech, clock } = setup();
    speech.speak("Rest over");
    synth.last().onend!();
    clock.t = 1000;
    expect(speech.speak("Rest over")).toBe(false);
    expect(speech.speak("Rest over", { force: true })).toBe(true);
    synth.last().onend!();
    clock.t = 10_000;
    expect(speech.speak("Rest over")).toBe(true);
  });

  it("replaceGroup removes queued messages of the same group", () => {
    const { synth, speech } = setup();
    speech.speak("Long intro");
    speech.speak("warn", { group: "rest" });
    speech.speak("done", { group: "rest", replaceGroup: true });
    synth.last().onend!();
    expect(synth.texts).toEqual(["Long intro", "done"]);
  });

  it("drops queued messages whose time-to-live has expired", () => {
    const { synth, speech, clock } = setup();
    speech.speak("Busy");
    speech.speak("Stale", { ttlMs: 1000 });
    clock.t = 5000;
    synth.last().onend!();
    expect(synth.texts).toEqual(["Busy"]);
  });
});

describe("mute, pause and cancel", () => {
  it("muting silences immediately, clears the queue and drops new messages until unmuted", () => {
    const { synth, speech } = setup();
    speech.speak("One");
    speech.speak("Two");
    speech.setMuted(true);
    expect(synth.cancels).toBeGreaterThan(0);
    expect(speech.getSnapshot()).toMatchObject({ speaking: false, queued: 0, muted: true });
    expect(speech.speak("While muted")).toBe(false);
    speech.setMuted(false);
    expect(speech.speak("Back")).toBe(true);
    expect(synth.last().text).toBe("Back");
  });

  it("pausing clears pending speech and skips messages; resuming allows them again", () => {
    const { synth, speech } = setup();
    speech.speak("One");
    speech.speak("Two");
    speech.setPaused(true);
    expect(speech.getSnapshot()).toMatchObject({ speaking: false, queued: 0, paused: true });
    expect(speech.speak("Skipped")).toBe(false);
    speech.setPaused(false);
    expect(speech.speak("After resume")).toBe(true);
    expect(synth.texts).toEqual(["One", "After resume"]);
  });

  it("cancel() stops the current message and empties the queue", () => {
    const { synth, speech } = setup();
    speech.speak("One");
    speech.speak("Two");
    speech.cancel();
    expect(speech.getSnapshot()).toMatchObject({ speaking: false, queued: 0 });
    synth.spoken[0].onend!(); // late event
    expect(synth.texts).toEqual(["One"]);
  });

  it("destroy() cancels speech, removes listeners and rejects further messages", () => {
    const { synth, speech } = setup();
    speech.speak("One");
    speech.destroy();
    expect(synth.listeners.size).toBe(0);
    expect(speech.speak("Two")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("failure handling", () => {
  it("records a speech error and carries on with the next message", () => {
    const { synth, speech } = setup();
    speech.speak("One");
    speech.speak("Two");
    synth.last().onerror!({ error: "synthesis-failed" });
    expect(speech.getSnapshot().error).toMatch(/failed/i);
    expect(synth.last().text).toBe("Two");
  });

  it("does not throw when the browser throws on speak()", () => {
    const { synth, speech } = setup();
    synth.throwOnSpeak = true;
    expect(() => speech.speak("One")).not.toThrow();
    expect(speech.getSnapshot().error).toBeTruthy();
    expect(speech.getSnapshot().speaking).toBe(false);
  });

  it("recovers if the browser never fires onend", () => {
    const { synth, speech } = setup();
    speech.speak("One");
    speech.speak("Two");
    vi.advanceTimersByTime(10_000);
    expect(synth.texts).toEqual(["One", "Two"]);
    expect(speech.getSnapshot().error).toMatch(/timed out/i);
  });

  it("reports unsupported browsers without throwing", () => {
    const speech = new SpeechOutput(null);
    expect(speech.speak("Hello")).toBe(false);
    expect(speech.getSnapshot().supported).toBe(false);
    expect(() => speech.cancel()).not.toThrow();
  });
});

describe("voice and rate", () => {
  const voices = [voice("Remote EN", "en-GB", false), voice("Local FR", "fr-FR", true), voice("Local EN", "en-US", true)];

  it("prefers a local voice in the right language", () => {
    expect(pickDefaultVoice(voices, "en-US")?.name).toBe("Local EN");
    expect(pickDefaultVoice(voices, "fr-CA")?.name).toBe("Local FR");
    expect(pickDefaultVoice([], "en")).toBeNull();
  });

  it("applies the chosen voice and rate", () => {
    const { synth, speech } = setup();
    synth.voices = voices;
    speech.refreshVoices();
    speech.setVoice("Remote EN");
    speech.setRate(1.3);
    speech.speak("Hi");
    expect(synth.last().voice?.name).toBe("Remote EN");
    expect(synth.last().rate).toBeCloseTo(1.3);
  });

  it("falls back to a default voice when the chosen voice is unavailable", () => {
    const { synth, speech } = setup();
    synth.voices = voices;
    speech.refreshVoices();
    speech.setVoice("Gone");
    speech.speak("Hi");
    expect(synth.last().voice).not.toBeNull();
    expect(synth.last().voice?.name).not.toBe("Gone");
  });

  it("works with no voices reported (browser default)", () => {
    const { synth, speech } = setup();
    speech.speak("Hi");
    expect(synth.last().voice).toBeNull();
  });

  it("clamps the speech rate", () => {
    const { speech } = setup();
    speech.setRate(10);
    expect(speech.getSnapshot().rate).toBe(MAX_RATE);
    speech.setRate(0);
    expect(speech.getSnapshot().rate).toBe(MIN_RATE);
  });

  it("picks up voices that load late (voiceschanged)", () => {
    const { synth, speech } = setup();
    expect(speech.getSnapshot().voices).toHaveLength(0);
    synth.voices = voices;
    synth.listeners.get("voiceschanged")!();
    expect(speech.getSnapshot().voices).toHaveLength(3);
  });
});
