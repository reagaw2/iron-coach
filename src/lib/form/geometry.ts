export interface LM {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

/** One processed camera frame: image-space landmarks (overlay, 2D checks) and metric world landmarks (angles). */
export interface Frame {
  t: number; // ms
  lm: LM[];
  wl: LM[];
}

export const J = {
  NOSE: 0,
  LS: 11,
  RS: 12,
  LE: 13,
  RE: 14,
  LW: 15,
  RW: 16,
  LH: 23,
  RH: 24,
  LK: 25,
  RK: 26,
  LA: 27,
  RA: 28,
} as const;

export const SIDE = {
  L: { S: 11, E: 13, W: 15, H: 23, K: 25, A: 27 },
  R: { S: 12, E: 14, W: 16, H: 24, K: 26, A: 28 },
} as const;
export type Side = "L" | "R";
export type JointKey = keyof (typeof SIDE)["L"];

export const JOINT_NAMES: Record<number, string> = {
  11: "left shoulder",
  12: "right shoulder",
  13: "left elbow",
  14: "right elbow",
  15: "left wrist",
  16: "right wrist",
  23: "left hip",
  24: "right hip",
  25: "left knee",
  26: "right knee",
  27: "left ankle",
  28: "right ankle",
};

export const VIS_MIN = 0.5;

export const vis = (f: Frame, i: number) => f.lm[i]?.visibility ?? 0;
export const inFrame = (f: Frame, i: number) => {
  const p = f.lm[i];
  return !!p && p.x > 0.01 && p.x < 0.99 && p.y > 0.01 && p.y < 0.99;
};
export const usable = (f: Frame, i: number) => vis(f, i) >= VIS_MIN && inFrame(f, i);

function ang(a: LM, b: LM, c: LM, use3d: boolean) {
  const v1 = [a.x - b.x, a.y - b.y, use3d ? a.z - b.z : 0];
  const v2 = [c.x - b.x, c.y - b.y, use3d ? c.z - b.z : 0];
  const dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
  const m = Math.hypot(...v1) * Math.hypot(...v2);
  if (m === 0) return NaN;
  return (Math.acos(Math.max(-1, Math.min(1, dot / m))) * 180) / Math.PI;
}
/** Joint angle at b in degrees using metric 3D world landmarks. */
export const angle3 = (a: LM, b: LM, c: LM) => ang(a, b, c, true);
/** Joint angle at b in degrees in the image plane. */
export const angle2 = (a: LM, b: LM, c: LM) => ang(a, b, c, false);

export const dist2 = (a: LM, b: LM) => Math.hypot(a.x - b.x, a.y - b.y);
export const mid = (a: LM, b: LM): LM => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const range = (xs: number[]) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0);
export const stdev = (xs: number[]) => {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
};

/** Which body side is better visible for the given joints. */
export function bestSide(f: Frame, keys: JointKey[]): { side: Side; score: number } {
  const score = (s: Side) => mean(keys.map((k) => (usable(f, SIDE[s][k]) ? vis(f, SIDE[s][k]) : 0)));
  const l = score("L");
  const r = score("R");
  return l >= r ? { side: "L", score: l } : { side: "R", score: r };
}

/** Torso inclination from vertical in degrees (3D, sign independent). Uses the better-visible side. */
export function trunkLean(f: Frame): number {
  const { side } = bestSide(f, ["S", "H"]);
  const s = f.wl[SIDE[side].S];
  const h = f.wl[SIDE[side].H];
  const horiz = Math.hypot(s.x - h.x, s.z - h.z);
  const vert = Math.abs(s.y - h.y);
  return (Math.atan2(horiz, vert) * 180) / Math.PI;
}

/** Torso length in image space, used to normalise 2D displacements. */
export function torsoLen(f: Frame): number {
  const { side } = bestSide(f, ["S", "H"]);
  return Math.max(dist2(f.lm[SIDE[side].S], f.lm[SIDE[side].H]), 0.05);
}

/** Result of a joint-angle signal for each side plus a combined value. */
export interface Signal {
  value: number | null;
  left: number | null;
  right: number | null;
}

export type View = "side" | "front";

/**
 * Joint angle a-b-c per side. Front view needs both sides (combined = mean);
 * side view uses only the better-visible side.
 */
export function jointSignal(f: Frame, view: View, keys: [JointKey, JointKey, JointKey]): Signal {
  const compute = (s: Side) => {
    const m = SIDE[s];
    if (!keys.every((k) => usable(f, m[k]))) return null;
    const v = angle3(f.wl[m[keys[0]]], f.wl[m[keys[1]]], f.wl[m[keys[2]]]);
    return Number.isFinite(v) ? v : null;
  };
  const l = compute("L");
  const r = compute("R");
  if (view === "front") {
    if (l == null || r == null) return { value: null, left: l, right: r };
    return { value: (l + r) / 2, left: l, right: r };
  }
  const { side } = bestSide(f, keys);
  const v = side === "L" ? l : r;
  return { value: v, left: side === "L" ? v : null, right: side === "R" ? v : null };
}

export const confLabel = (c: number): "high" | "medium" | "low" => (c >= 0.8 ? "high" : c >= 0.6 ? "medium" : "low");
