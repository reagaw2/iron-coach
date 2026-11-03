import {
  JOINT_NAMES,
  SIDE,
  bestSide,
  confLabel,
  mean,
  stdev,
  usable,
  vis,
  type Frame,
  type View,
} from "./geometry";
import type {
  AggregatedFinding,
  Coaching,
  ExerciseDef,
  Finding,
  LiveState,
  Phase,
  RepData,
  Sample,
  SetReport,
} from "./types";
import { viewLimitations } from "./viewLimits";

/** Tracking interruption longer than this ends any rep in progress. */
export const GAP_MS = 500;
/** Below this mean confidence no technique conclusion is made. */
export const CONF_MIN = 0.6;
/** Inferred (non-measured) suggestions need at least this confidence. */
export const INFERRED_MIN = 0.75;

const SEV_RANK = { concern: 3, caution: 2, info: 1 } as const;
const MAX_REP_MS = 15000;
const ISOMETRIC_DEG_PER_S = 12;
const MESSAGE_HOLD_MS = 3500;
const REPOSITION = "Reposition the camera for a better assessment";

/** Joint indexes that must be visible for this exercise and view. */
function requiredJoints(def: ExerciseDef, view: View, f: Frame): number[] {
  if (view === "front") return [...def.joints.map((k) => SIDE.L[k]), ...def.joints.map((k) => SIDE.R[k])];
  const { side } = bestSide(f, def.joints);
  return def.joints.map((k) => SIDE[side][k]);
}

export class SetAnalyzer {
  private startedAt = Date.now();
  private lastGoodT: number | null = null;
  private smooth: number | null = null;
  private hist: { t: number; d: number }[] = [];
  private phase: Phase = "idle";

  private state: "start" | "out" = "start";
  /** A rep can only begin after the joint has been seen in the start zone (and again after any interruption). */
  private armed = false;
  private reached = false;
  private buf: Sample[] = [];
  private lastStart: Sample | null = null;
  private gapFrames = 0;

  private reps: RepData[] = [];
  private partial = 0;
  private interrupted = 0;
  private message: (Coaching & { until: number }) | null = null;
  private pain = false;
  private confs: number[] = [];
  private recent: number[] = [];

  private dir: 1 | -1;
  constructor(
    private def: ExerciseDef,
    private view: View,
  ) {
    this.dir = def.workAt < def.startAt ? -1 : 1;
  }

  setPain() {
    this.pain = true;
  }

  /** Abandons the rep in progress. Nothing recorded before an interruption is ever joined to what follows it. */
  private interrupt(now: number) {
    this.state = "start";
    this.buf = [];
    this.reached = false;
    this.gapFrames = 0;
    this.partial++;
    this.interrupted++;
    this.message = {
      text: "Tracking was interrupted — that rep was not counted. Return to the start position.",
      tone: "warn",
      until: now + MESSAGE_HOLD_MS,
    };
  }

  private gapCheck(t: number, now: number) {
    if (this.lastGoodT == null || t - this.lastGoodT <= GAP_MS) return;
    if (this.state === "out") this.interrupt(now);
    this.armed = false;
    this.lastStart = null;
    this.smooth = null;
    this.hist = [];
  }

  push(f: Frame | null, now: number): LiveState {
    if (!f) {
      this.gapCheck(now, now);
      if (this.state === "out") this.gapFrames++;
      return this.live(null, [], 0, false, now);
    }

    const req = requiredJoints(this.def, this.view, f);
    const missing = req.filter((i) => !usable(f, i));
    const frameConf = mean(req.map((i) => vis(f, i)));
    this.confs.push(frameConf);
    this.recent.push(frameConf);
    if (this.recent.length > 20) this.recent.shift();

    const sig = this.def.signal(f, this.view);
    this.gapCheck(f.t, now);
    if (missing.length > 0 || sig.value == null) {
      if (this.state === "out") this.gapFrames++;
      return this.live(null, missing, frameConf, false, now);
    }
    this.lastGoodT = f.t;

    this.smooth = this.smooth == null ? sig.value : this.smooth * 0.5 + sig.value * 0.5;
    const raw = this.smooth;
    const d = this.dir * raw;
    const sd = this.dir * this.def.startAt;
    const wd = this.dir * this.def.workAt;

    this.hist.push({ t: f.t, d });
    while (this.hist.length > 1 && f.t - this.hist[0].t > 350) this.hist.shift();
    const h0 = this.hist[0];
    const vel = f.t > h0.t ? ((d - h0.d) / (f.t - h0.t)) * 1000 : 0;
    const out = this.def.outboundPhase;
    const back = out === "eccentric" ? "concentric" : "eccentric";
    this.phase = Math.abs(vel) < ISOMETRIC_DEG_PER_S ? "isometric" : vel > 0 ? out : back;

    const sample: Sample = {
      t: f.t,
      raw,
      l: sig.left,
      r: sig.right,
      x: this.def.extras(f, this.view),
      conf: frameConf,
    };

    if (this.state === "start") {
      if (d <= sd) {
        this.armed = true;
        this.lastStart = sample;
      } else if (this.armed) {
        this.state = "out";
        this.reached = false;
        this.gapFrames = 0;
        this.buf = this.lastStart ? [this.lastStart, sample] : [sample];
      }
    } else {
      this.buf.push(sample);
      if (d >= wd) this.reached = true;
      const dur = f.t - this.buf[0].t;
      if (d <= sd) {
        this.state = "start";
        this.lastStart = sample;
        this.closeRep(now);
      } else if (dur > MAX_REP_MS) {
        this.state = "start";
        this.armed = false;
        this.partial++;
        this.buf = [];
      }
    }

    return this.live(raw, missing, frameConf, true, now);
  }

  private closeRep(now: number) {
    const samples = this.buf;
    this.buf = [];
    if (!this.reached || samples.length < 4) {
      this.partial++;
      this.message = { text: "Partial rep not counted — move through a fuller range.", tone: "info", until: now + MESSAGE_HOLD_MS };
      return;
    }
    const raws = samples.map((s) => s.raw);
    const rom = Math.max(...raws) - Math.min(...raws);
    if (rom < this.def.minRom) {
      this.partial++;
      return;
    }
    let pi = 0;
    samples.forEach((s, i) => {
      if (this.dir * s.raw > this.dir * samples[pi].raw) pi = i;
    });
    const peak = samples[pi];
    const t0 = samples[0].t;
    const outMs = peak.t - t0;
    const inMs = samples[samples.length - 1].t - peak.t;
    let pauseMs = 0;
    for (let i = 1; i < samples.length; i++)
      if (Math.abs(samples[i].raw - peak.raw) < 4) pauseMs += samples[i].t - samples[i - 1].t;
    const gapFrac = this.gapFrames / (this.gapFrames + samples.length);
    const conf = Math.max(0, mean(samples.map((s) => s.conf)) * (1 - gapFrac));
    const outIsEcc = this.def.outboundPhase === "eccentric";
    const rep: RepData = {
      index: this.reps.length + 1,
      samples,
      peak,
      startRaw: samples[0].raw,
      endRaw: samples[samples.length - 1].raw,
      rom,
      outMs,
      inMs,
      pauseMs,
      eccMs: outIsEcc ? outMs : inMs,
      conMs: outIsEcc ? inMs : outMs,
      conf,
      findings: [],
    };
    rep.findings =
      conf < CONF_MIN
        ? [
            {
              id: "inconclusive",
              message: `${REPOSITION}. Technique conclusions are suppressed for this rep.`,
              severity: "info",
              basis: "observed",
              detail: "Joints were poorly visible or intermittently lost during this rep, so no technique judgement was made.",
              confidence: conf,
            },
          ]
        : this.def
            .analyze(rep, this.view)
            // Interpretations (not direct measurements) are only offered when tracking was good.
            .filter((fd) => fd.basis === "observed" || conf >= INFERRED_MIN)
            .sort((a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity]);
    this.gapFrames = 0;
    this.reps.push(rep);
    this.message = this.coach(rep, now);
  }

  private coach(rep: RepData, now: number): Coaching & { until: number } {
    const until = now + MESSAGE_HOLD_MS;
    const top = rep.findings[0];
    if (top?.id === "inconclusive")
      return { text: `${REPOSITION} — technique feedback is paused.`, tone: "warn", until };

    if (this.reps.length >= 3) {
      const prev = this.reps.slice(0, -1);
      const best = Math.max(...prev.map((r) => r.rom));
      if (rep.rom < best * 0.8)
        return { text: "Worth checking: your range of motion looks lower than on earlier reps.", tone: "caution", until };
    }
    if (top) return { text: top.message, tone: "caution", until };
    return { text: `Rep ${rep.index} counted.`, tone: "good", until };
  }

  private live(angle: number | null, missing: number[], conf: number, tracking: boolean, now: number): LiveState {
    let message: Coaching | null = null;
    if (!tracking) {
      if (missing.length) {
        const names = [...new Set(missing.map((i) => JOINT_NAMES[i]).filter(Boolean))].slice(0, 3).join(", ");
        message = { text: `${REPOSITION}. Can't see: ${names || "your full body"}.`, tone: "warn" };
      } else message = { text: "Step into view so the camera can find you.", tone: "info" };
    } else if (this.message && this.message.until > now) message = this.message;
    else if (this.recent.length >= 5 && mean(this.recent) < CONF_MIN)
      message = { text: `Tracking is weak. ${REPOSITION} or improve the lighting — technique feedback is paused.`, tone: "warn" };
    else if (!this.armed && this.state === "start")
      message = { text: "Move to the starting position to begin counting.", tone: "info" };

    return {
      angle,
      phase: tracking ? this.phase : "idle",
      reps: this.reps.length,
      missing,
      conf,
      tracking,
      message,
      lastRep: this.reps[this.reps.length - 1] ?? null,
    };
  }

  finish(): SetReport {
    const reps = this.reps;
    const confidence = reps.length ? mean(reps.map((r) => r.conf)) : mean(this.confs);
    const roms = reps.map((r) => r.rom);
    const avgRom = mean(roms);
    const cv = roms.length >= 3 && avgRom > 0 ? stdev(roms) / avgRom : null;
    const level = confLabel(confidence);
    const lowReps = reps.filter((r) => r.conf < CONF_MIN).length;
    const inconclusive = reps.length === 0 || level === "low" || lowReps / reps.length > 0.5;

    const map = new Map<string, AggregatedFinding>();
    if (!inconclusive)
      for (const r of reps)
        for (const fd of r.findings) {
          if (fd.id === "inconclusive") continue;
          const cur = map.get(fd.id);
          if (cur) {
            cur.reps.push(r.index);
            cur.confidence = mean([cur.confidence, fd.confidence]);
            if (SEV_RANK[fd.severity] > SEV_RANK[cur.severity]) cur.severity = fd.severity;
          } else map.set(fd.id, { ...fd, reps: [r.index] } as AggregatedFinding);
        }

    let romTrend: SetReport["romTrend"] = null;
    if (!inconclusive && reps.length >= 5) {
      const first = mean(roms.slice(0, 2));
      const last = mean(roms.slice(-2));
      romTrend = { drop: last < first * 0.85, firstAvg: first, lastAvg: last };
    }
    const findings = [...map.values()].sort(
      (a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity] || b.reps.length - a.reps.length,
    );
    if (romTrend?.drop)
      findings.unshift({
        id: "rom-drop",
        message: "Worth checking: your range of motion appears to have decreased across the set.",
        severity: "info",
        basis: "observed",
        reps: [],
        detail: `Average range fell from ${Math.round(romTrend.firstAvg)}° (first reps) to ${Math.round(romTrend.lastAvg)}° (last reps). This is often fatigue, but the camera cannot tell why.`,
        confidence,
      });
    if (inconclusive)
      findings.push({
        id: "inconclusive",
        message: `${REPOSITION}. Technique conclusions are suppressed because tracking was not reliable enough.`,
        severity: "info",
        basis: "observed",
        reps: [],
        detail:
          reps.length === 0
            ? "No complete repetitions were detected."
            : "Joints were poorly visible or intermittently lost, so any technique notes would be unreliable. Rep counts and range are shown as measured but may be off.",
        confidence,
      });

    return {
      exerciseId: this.def.id,
      exerciseName: this.def.name,
      view: this.view,
      startedAt: new Date(this.startedAt).toISOString(),
      durationSec: Math.round((Date.now() - this.startedAt) / 1000),
      reps: reps.length,
      partialAttempts: this.partial,
      stoppedForPain: this.pain,
      confidence: Math.round(confidence * 100) / 100,
      confidenceLevel: level,
      inconclusive,
      avgRom: Math.round(avgRom),
      romConsistencyPct: cv == null ? null : Math.max(0, Math.round((1 - cv) * 100)),
      avgEccSec: Math.round(mean(reps.map((r) => r.eccMs)) / 100) / 10,
      avgConSec: Math.round(mean(reps.map((r) => r.conMs)) / 100) / 10,
      romTrend,
      findings,
      perRep: reps.map((r) => ({
        index: r.index,
        rom: Math.round(r.rom),
        eccSec: Math.round(r.eccMs / 100) / 10,
        conSec: Math.round(r.conMs / 100) / 10,
        conf: Math.round(r.conf * 100) / 100,
        issues: r.findings.filter((f: Finding) => f.id !== "inconclusive").length,
      })),
      limits: this.def.limits,
      viewLimits: viewLimitations(this.def.id, this.view),
    };
  }

  /** Number of repetitions abandoned because tracking was lost for more than GAP_MS. */
  get interruptedCount() {
    return this.interrupted;
  }
}
