import type { Frame, JointKey, Signal, View } from "./geometry";

export type Phase = "eccentric" | "concentric" | "isometric" | "idle";
export type Severity = "info" | "caution" | "concern";

export interface Finding {
  id: string;
  message: string;
  severity: Severity;
  /** "observed" = measured directly; "inferred" = a technique interpretation of the measurement. */
  basis: "observed" | "inferred";
  detail?: string;
  confidence: number; // 0..1
}

export interface Sample {
  t: number;
  raw: number; // primary joint angle (deg)
  l: number | null;
  r: number | null;
  x: Record<string, number>;
  conf: number;
}

export interface RepData {
  index: number;
  samples: Sample[];
  peak: Sample;
  startRaw: number;
  endRaw: number;
  rom: number; // deg between extremes
  outMs: number;
  inMs: number;
  pauseMs: number;
  eccMs: number;
  conMs: number;
  conf: number;
  findings: Finding[];
}

export interface CameraSetup {
  label: string;
  instructions: string[];
}

export interface ExerciseDef {
  id: string;
  name: string;
  /** Names in the exercise library this definition applies to. */
  libraryNames: string[];
  /** Joints needed. Front view requires both sides; side view requires one full side. */
  joints: JointKey[];
  views: Record<View, CameraSetup>;
  defaultView: View;
  primaryLabel: string;
  signal: (f: Frame, view: View) => Signal;
  /** Raw angle in the rest/start position and at the working extreme. */
  startAt: number;
  workAt: number;
  /** Phase on the way from start toward the work extreme. */
  outboundPhase: "eccentric" | "concentric";
  minRom: number;
  extras: (f: Frame, view: View) => Record<string, number>;
  analyze: (rep: RepData, view: View) => Finding[];
  /** What this analysis can and cannot tell the user. */
  limits: string;
}

export interface Coaching {
  text: string;
  tone: "good" | "info" | "caution" | "warn";
}

export interface LiveState {
  angle: number | null;
  phase: Phase;
  reps: number;
  missing: number[];
  conf: number;
  tracking: boolean;
  message: Coaching | null;
  lastRep: RepData | null;
}

export interface AggregatedFinding {
  id: string;
  message: string;
  severity: Severity;
  basis: "observed" | "inferred";
  reps: number[];
  detail?: string;
  confidence: number;
}

export interface SetReport {
  exerciseId: string;
  exerciseName: string;
  view: View;
  startedAt: string;
  durationSec: number;
  reps: number;
  partialAttempts: number;
  stoppedForPain: boolean;
  confidence: number;
  confidenceLevel: "high" | "medium" | "low";
  inconclusive: boolean;
  avgRom: number;
  romConsistencyPct: number | null; // 100 = identical ROM on every rep
  avgEccSec: number;
  avgConSec: number;
  romTrend: { drop: boolean; firstAvg: number; lastAvg: number } | null;
  findings: AggregatedFinding[];
  perRep: { index: number; rom: number; eccSec: number; conSec: number; conf: number; issues: number }[];
  /** What this camera view cannot tell the user. */
  viewLimits: string[];
  limits: string;
}
