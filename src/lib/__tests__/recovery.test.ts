import { describe, expect, it } from "vitest";
import { recoveryAdvice, sessionIntensity } from "../recovery";

const sets = (n: number, rir: number | null) => Array.from({ length: n }, () => ({ rir }));
const base = { sleepHours: 7, waterMl: 1000, waterTargetMl: 2800, proteinLeftG: 0 };

describe("sessionIntensity", () => {
  it("returns null when no sets were logged", () => expect(sessionIntensity([])).toBeNull());
  it("is light for a short, easy session", () => expect(sessionIntensity(sets(8, 3))).toBe("light"));
  it("is moderate for a longer session", () => expect(sessionIntensity(sets(14, 3))).toBe("moderate"));
  it("is moderate when many sets are near failure", () => expect(sessionIntensity(sets(8, 1))).toBe("moderate"));
  it("is high for a big session taken close to failure", () => expect(sessionIntensity(sets(14, 0))).toBe("high"));
  it("is high for very many sets", () => expect(sessionIntensity(sets(24, 3))).toBe("high"));
});

describe("recoveryAdvice", () => {
  it("gives nothing without a session", () => expect(recoveryAdvice({ ...base, sets: [] })).toBeNull());

  it("scales the minimum sleep and water with intensity", () => {
    const light = recoveryAdvice({ ...base, sets: sets(8, 3) })!;
    const high = recoveryAdvice({ ...base, sets: sets(14, 0) })!;
    expect(light.sleepMinHours).toBe(7);
    expect(high.sleepMinHours).toBe(8);
    expect(light.waterMinMl).toBe(2800);
    expect(high.waterMinMl).toBe(3300);
  });

  it("uses the recorded sleep to say how far under the minimum it was", () => {
    const a = recoveryAdvice({ ...base, sleepHours: 5.5, sets: sets(14, 0) })!;
    expect(a.lines[0].text).toMatch(/5\.5 h/);
    expect(a.lines[0].text).toMatch(/2\.5 h under/);
    expect(a.lines[0].text).toMatch(/at least 8 h/);
  });

  it("does not invent sleep when none is recorded", () => {
    const a = recoveryAdvice({ ...base, sleepHours: null, sets: sets(14, 0) })!;
    expect(a.lines[0].text).toMatch(/haven't recorded/);
  });

  it("reports water still to go, and when the minimum is already met", () => {
    const short = recoveryAdvice({ ...base, waterMl: 1000, sets: sets(14, 0) })!;
    expect(short.lines[1].text).toMatch(/2\.3 L to go/);
    const met = recoveryAdvice({ ...base, waterMl: 3500, sets: sets(14, 0) })!;
    expect(met.lines[1].text).toMatch(/meets today's minimum/);
  });
});
