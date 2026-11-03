/**
 * SYNTHETIC landmark generator for analyzer tests.
 *
 * These sequences are NOT recordings from MediaPipe. They are produced from a simple
 * kinematic model (rigid limbs, cosine-eased joint angles, 30 fps) and are used to check the
 * analyzer's logic: rep counting, gap handling, confidence gating and which rules fire.
 * They say nothing about how accurate the pose model or the thresholds are on real people.
 */
import type { Frame, LM } from "../geometry";

export const FPS = 30;
export const DT = 1000 / FPS;

export interface Pt {
  x: number;
  y: number;
}
export type Pts = Record<number, Pt>;
export interface FrameOpts {
  vis?: number;
  /** Landmark indexes to report with zero visibility (lost). */
  hide?: number[];
}

/** Metres in the model plane → MediaPipe-style normalised image (0.5 m ≈ 0.25 image units) and metric world coordinates. */
export function makeFrame(t: number, pts: Pts, o: FrameOpts = {}, yOff = 0.9): Frame {
  const lm: LM[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  const wl: LM[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
  for (const [k, p] of Object.entries(pts)) {
    const i = Number(k);
    const v = o.hide?.includes(i) ? 0 : (o.vis ?? 0.95);
    lm[i] = { x: 0.5 + p.x * 0.5, y: yOff + p.y * 0.5, z: 0, visibility: v };
    wl[i] = { x: p.x, y: p.y, z: 0, visibility: v };
  }
  return { t, lm, wl };
}

export interface RepSpec {
  to: number;
  outSec: number;
  holdSec?: number;
  inSec: number;
}

const ease = (u: number) => 0.5 - 0.5 * Math.cos(Math.PI * u);

/** Joint-angle time series: rest, then each rep (out, hold, back) separated by short rests. */
export function angleTrack(from: number, reps: RepSpec[], restSec = 1, betweenSec = 0.5): number[] {
  const out: number[] = [];
  const push = (n: number, v: number) => {
    for (let i = 0; i < n; i++) out.push(v);
  };
  push(Math.round(restSec * FPS), from);
  for (const r of reps) {
    const n = Math.max(2, Math.round(r.outSec * FPS));
    for (let i = 1; i <= n; i++) out.push(from + (r.to - from) * ease(i / n));
    push(Math.round((r.holdSec ?? 0.3) * FPS), r.to);
    const m = Math.max(2, Math.round(r.inSec * FPS));
    for (let i = 1; i <= m; i++) out.push(r.to + (from - r.to) * ease(i / m));
    push(Math.round(betweenSec * FPS), from);
  }
  push(Math.round(restSec * FPS), from);
  return out;
}

export function build(
  angles: number[],
  pose: (angle: number, i: number) => Pts,
  opts?: (i: number) => FrameOpts | undefined,
  yOff = 0.9,
): Frame[] {
  return angles.map((a, i) => makeFrame(i * DT, pose(a, i), opts?.(i) ?? {}, yOff));
}

/** Side-view squat (left side visible). Knee angle in degrees, trunk lean from vertical in degrees. */
export function squatPts(knee: number, lean = 5): Pts {
  const a = ((180 - knee) / 2) * (Math.PI / 180);
  const L = 0.45;
  const hip = { x: 0, y: -2 * L * Math.cos(a) };
  const l = (lean * Math.PI) / 180;
  return {
    11: { x: hip.x + 0.5 * Math.sin(l), y: hip.y - 0.5 * Math.cos(l) },
    23: hip,
    25: { x: L * Math.sin(a), y: -L * Math.cos(a) },
    27: { x: 0, y: 0 },
  };
}

/** Side-view dumbbell curl (left arm). Elbow angle in degrees, torso swing from vertical in degrees. */
export function curlPts(elbow: number, swing = 0): Pts {
  const l = (swing * Math.PI) / 180;
  const hip = { x: 0, y: 0.5 };
  const sh = { x: 0.5 * Math.sin(l), y: 0.5 - 0.5 * Math.cos(l) };
  const el = { x: sh.x, y: sh.y + 0.3 };
  const th = (elbow * Math.PI) / 180;
  return {
    11: sh,
    13: el,
    15: { x: el.x + 0.28 * Math.sin(th), y: el.y - 0.28 * Math.cos(th) },
    23: hip,
  };
}
