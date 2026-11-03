import { describe, expect, it } from "vitest";
import { SetAnalyzer } from "../analyzer";
import { getExercise } from "../exercises";
import type { Frame } from "../geometry";
import type { LiveState } from "../types";
import { angleTrack, build, curlPts, squatPts, type RepSpec } from "./synth";

// NOTE: all sequences here are synthetic (see synth.ts). They test analyzer logic, not real-world accuracy.

const squat = getExercise("squat")!;
const curl = getExercise("curl")!;

function run(def: typeof squat, frames: Frame[], drop: (i: number) => boolean = () => false) {
  const a = new SetAnalyzer(def, "side");
  const states: LiveState[] = frames.map((f, i) => a.push(drop(i) ? null : f, f.t));
  return { a, states, report: a.finish() };
}

const SQ: RepSpec = { to: 95, outSec: 2, inSec: 1.5 };
const squatFrames = (reps: RepSpec[], o: { vis?: number; leanAtBottom?: number; hide?: (i: number) => number[] | undefined } = {}) => {
  const track = angleTrack(170, reps);
  return build(
    track,
    (ang) => squatPts(ang, 5 + ((170 - ang) / 75) * ((o.leanAtBottom ?? 5) - 5)),
    (i) => ({ vis: o.vis, hide: o.hide?.(i) }),
  );
};

const CU: RepSpec = { to: 50, outSec: 1.2, inSec: 2.5 };
const curlFrames = (reps: RepSpec[], swingAtTop = 0) =>
  build(angleTrack(165, reps), (ang) => curlPts(ang, ((165 - ang) / 115) * swingAtTop + (swingAtTop ? 3 : 0)), undefined, 0.3);

describe("squat – repetition counting", () => {
  it("counts clean full-range reps with no flags", () => {
    const { report } = run(squat, squatFrames([SQ, SQ, SQ, SQ, SQ]));
    expect(report.reps).toBe(5);
    expect(report.partialAttempts).toBe(0);
    expect(report.findings).toEqual([]);
    expect(report.inconclusive).toBe(false);
    expect(report.confidenceLevel).toBe("high");
    expect(report.avgRom).toBeGreaterThan(55);
  });

  it("does not count partial reps that never reach the working range", () => {
    const partial: RepSpec = { to: 135, outSec: 1.5, inSec: 1.5 };
    const { report } = run(squat, squatFrames([partial, partial, partial]));
    expect(report.reps).toBe(0);
    expect(report.partialAttempts).toBe(3);
    expect(report.inconclusive).toBe(true);
  });

  it("counts only full reps in a mixed set", () => {
    const partial: RepSpec = { to: 135, outSec: 1.5, inSec: 1.5 };
    const { report } = run(squat, squatFrames([SQ, partial, SQ, partial, SQ]));
    expect(report.reps).toBe(3);
    expect(report.partialAttempts).toBe(2);
  });

  it("reports the phase as eccentric on the way down and concentric on the way up", () => {
    const { states } = run(squat, squatFrames([SQ]));
    const phases = new Set(states.map((s) => s.phase));
    expect(phases.has("eccentric")).toBe(true);
    expect(phases.has("concentric")).toBe(true);
    expect(phases.has("isometric")).toBe(true); // resting at the top / pause at the bottom
  });
});

describe("squat – technique suggestions", () => {
  it("suggests checking depth on a shallow (but counted) rep, as an observed measurement", () => {
    const shallow: RepSpec = { to: 112, outSec: 2, inSec: 1.5 };
    const { report } = run(squat, squatFrames([shallow, shallow]));
    expect(report.reps).toBe(2);
    const f = report.findings.find((x) => x.id === "shallow-depth");
    expect(f).toBeDefined();
    expect(f!.basis).toBe("observed");
    expect(f!.message.startsWith("Worth checking")).toBe(true);
  });

  it("flags a fast lowering phase", () => {
    const fast: RepSpec = { to: 95, outSec: 0.5, inSec: 1.5 };
    const { report } = run(squat, squatFrames([fast, fast]));
    expect(report.findings.some((x) => x.id === "fast-eccentric")).toBe(true);
  });

  it("offers forward lean only as an inferred 'worth checking' suggestion", () => {
    const { report } = run(squat, squatFrames([SQ, SQ, SQ], { leanAtBottom: 62 }));
    const f = report.findings.find((x) => x.id === "forward-lean");
    expect(f).toBeDefined();
    expect(f!.basis).toBe("inferred");
    expect(f!.message).toMatch(/^Worth checking/);
    expect(f!.message).not.toMatch(/\byou are\b/i);
  });

  it("never states technique conclusions as established faults", () => {
    const fast: RepSpec = { to: 112, outSec: 0.5, inSec: 1.5 };
    const { report } = run(squat, squatFrames([fast, fast, fast], { leanAtBottom: 62 }));
    expect(report.findings.length).toBeGreaterThan(0);
    for (const f of report.findings) expect(f.message).toMatch(/^Worth checking/);
  });
});

describe("confidence gating", () => {
  it("drops inferred suggestions at medium confidence but keeps counting", () => {
    const { report } = run(squat, squatFrames([SQ, SQ, SQ], { vis: 0.7, leanAtBottom: 62 }));
    expect(report.reps).toBe(3);
    expect(report.confidenceLevel).toBe("medium");
    expect(report.findings.some((x) => x.basis === "inferred")).toBe(false);
    expect(report.findings.some((x) => x.id === "forward-lean")).toBe(false);
  });

  it("suppresses all technique conclusions at low confidence and says to reposition the camera", () => {
    const fast: RepSpec = { to: 112, outSec: 0.5, inSec: 1.5 };
    const { report, states } = run(squat, squatFrames([fast, fast, fast], { vis: 0.55, leanAtBottom: 62 }));
    expect(report.inconclusive).toBe(true);
    expect(report.confidenceLevel).toBe("low");
    expect(report.findings.length).toBeGreaterThan(0);
    expect(report.findings.every((f) => f.id === "inconclusive")).toBe(true);
    expect(report.findings[0].message).toMatch(/Reposition the camera/);
    expect(states.some((s) => s.message?.text.match(/Reposition the camera/))).toBe(true);
  });
});

describe("missing landmarks and tracking gaps", () => {
  const ankle = [27];

  it("keeps a rep when a joint is lost for well under 500 ms", () => {
    const frames = squatFrames([SQ], { hide: (i) => (i >= 50 && i <= 55 ? ankle : undefined) }); // 6 frames ≈ 200 ms
    const { a, report } = run(squat, frames);
    expect(report.reps).toBe(1);
    expect(a.interruptedCount).toBe(0);
  });

  it("abandons the rep when a joint is lost for more than 500 ms, then counts the next full rep", () => {
    // Descent starts at frame 30 and the knee has left the start zone by ~frame 46, so frames 55-80 are mid-rep.
    const frames = squatFrames([SQ, SQ], { hide: (i) => (i >= 55 && i <= 80 ? ankle : undefined) }); // 26 frames ≈ 870 ms
    const { a, states, report } = run(squat, frames);
    expect(a.interruptedCount).toBe(1);
    expect(report.reps).toBe(1); // only the second rep
    expect(report.partialAttempts).toBe(1);
    expect(states[60].message?.text).toMatch(/Reposition the camera/);
    expect(states[60].tracking).toBe(false);
    expect(states[81].message?.text).toMatch(/interrupted/);
  });

  it("treats whole-pose loss (no person detected) the same way", () => {
    const frames = squatFrames([SQ, SQ]);
    const { a, report } = run(squat, frames, (i) => i >= 55 && i <= 80);
    expect(a.interruptedCount).toBe(1);
    expect(report.reps).toBe(1);
  });

  it("never counts a rep when tracking returns near the top of a movement that was interrupted", () => {
    const frames = squatFrames([SQ], { hide: (i) => (i >= 60 && i <= 130 ? ankle : undefined) });
    const { report } = run(squat, frames);
    expect(report.reps).toBe(0);
    expect(report.partialAttempts).toBeGreaterThanOrEqual(1);
  });

  it("does not stitch the bottom half of a rep onto a later ascent", () => {
    // Lost during the descent, found again at the bottom and during the whole ascent.
    const frames = squatFrames([SQ], { hide: (i) => (i >= 40 && i <= 80 ? ankle : undefined) });
    const { report } = run(squat, frames);
    expect(report.reps).toBe(0);
  });
});

describe("pain stop", () => {
  it("records that the set was stopped for pain", () => {
    const a = new SetAnalyzer(squat, "side");
    squatFrames([SQ]).forEach((f) => a.push(f, f.t));
    a.setPain();
    expect(a.finish().stoppedForPain).toBe(true);
  });
});

describe("dumbbell curl", () => {
  it("counts clean reps with no flags", () => {
    const { report } = run(curl, curlFrames([CU, CU, CU, CU]));
    expect(report.reps).toBe(4);
    expect(report.findings).toEqual([]);
  });

  it("does not count half-range curls", () => {
    const half: RepSpec = { to: 95, outSec: 1.2, inSec: 2 };
    const { report } = run(curl, curlFrames([half, half, half]));
    expect(report.reps).toBe(0);
    expect(report.partialAttempts).toBe(3);
  });

  it("suggests checking the top of the range when the curl stops a little short", () => {
    const short: RepSpec = { to: 70, outSec: 1.2, inSec: 2.5 };
    const { report } = run(curl, curlFrames([short, short]));
    expect(report.reps).toBe(2);
    const f = report.findings.find((x) => x.id === "short-flexion");
    expect(f?.basis).toBe("observed");
  });

  it("offers swinging as an inferred suggestion when the torso moves during the rep", () => {
    const { report } = run(curl, curlFrames([CU, CU, CU], 22));
    const f = report.findings.find((x) => x.id === "momentum");
    expect(f).toBeDefined();
    expect(f!.basis).toBe("inferred");
    expect(f!.message).toMatch(/^Worth checking/);
  });

  it("flags a fast lowering phase (eccentric is the way back down for a curl)", () => {
    const fast: RepSpec = { to: 50, outSec: 1.2, inSec: 0.6 };
    const { report } = run(curl, curlFrames([fast, fast]));
    expect(report.findings.some((x) => x.id === "fast-eccentric")).toBe(true);
  });
});

describe("camera view limitations are carried into the report", () => {
  it("includes view-specific limits", () => {
    const { report } = run(squat, squatFrames([SQ]));
    expect(report.viewLimits.length).toBeGreaterThan(0);
    expect(report.viewLimits.join(" ")).toMatch(/knees moving inward|Back rounding/);
  });
});
