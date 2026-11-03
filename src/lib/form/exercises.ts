import {
  SIDE,
  bestSide,
  dist2,
  jointSignal,
  mean,
  range,
  torsoLen,
  trunkLean,
  usable,
  type Frame,
  type View,
} from "./geometry";
import type { ExerciseDef, Finding, RepData, Severity } from "./types";

const finite = (xs: number[]) => xs.filter((x) => Number.isFinite(x));
const xs = (rep: RepData, key: string) => finite(rep.samples.map((s) => s.x[key]));
const sec = (ms: number) => (ms / 1000).toFixed(1);

/** All technique flags are unvalidated heuristics, so they are phrased as suggestions to check, not findings. */
const SOFT: Record<string, string> = {
  asymmetry: "Worth checking: your left and right sides may differ (camera angle can cause this).",
  "fast-eccentric": "Worth checking: a slower, more controlled lowering phase.",
  "shallow-depth": "Worth checking: range of motion looked limited on this rep.",
  "forward-lean": "Worth checking: your torso may be leaning forward.",
  "knee-valgus": "Worth checking: knee tracking — the knees may be drifting inward.",
  "no-lockout": "Worth checking: arms may not have fully extended at the top.",
  "hip-sag": "Worth checking: hips may be dropping below the shoulder–ankle line.",
  "hip-pike": "Worth checking: hips may be raised above the shoulder–ankle line.",
  "short-flexion": "Worth checking: the curl may not have reached full range at the top.",
  "no-extension": "Worth checking: the arm may not have fully extended at the bottom.",
  momentum: "Worth checking: possible swinging or momentum.",
  "elbow-drift": "Worth checking: the elbow may be travelling forward.",
  "low-peak": "Worth checking: arms may not have reached shoulder height.",
  "high-peak": "Worth checking: arms may have gone well above shoulder height.",
  shrug: "Worth checking: the shoulders may be shrugging up.",
  "lean-back": "Worth checking: you may be leaning back or arching.",
};

function F(
  rep: RepData,
  id: string,
  message: string,
  severity: Severity,
  basis: "observed" | "inferred",
  detail?: string,
): Finding {
  // Inferred judgements carry less confidence than direct measurements.
  return { id, message: SOFT[id] ?? message, severity, basis, detail, confidence: Math.round(rep.conf * (basis === "inferred" ? 0.8 : 1) * 100) / 100 };
}

function asymmetry(rep: RepData, thresholdDeg: number): Finding[] {
  const { l, r } = rep.peak;
  if (l == null || r == null) return [];
  const d = Math.abs(l - r);
  if (d < thresholdDeg) return [];
  return [
    F(rep, "asymmetry", "Your left and right sides appear asymmetrical.", "caution", "observed",
      `At the end of the rep your left and right joint angles differed by ${Math.round(d)}°. Camera angle can exaggerate this, so recheck your camera is square-on.`),
  ];
}

function slowEccentric(rep: RepData, minMs: number): Finding[] {
  if (rep.eccMs >= minMs) return [];
  return [
    F(rep, "fast-eccentric", "Control the eccentric phase.", "caution", "observed",
      `The lowering phase took ${sec(rep.eccMs)} s. Aim for at least ${sec(minMs)} s so muscles, not momentum, control the weight.`),
  ];
}


/* ---------------- Bodyweight squat ---------------- */
const squat: ExerciseDef = {
  id: "squat",
  name: "Bodyweight Squat",
  libraryNames: ["Bodyweight Squat", "Back Squat", "Goblet Squat", "Front Squat", "Squat"],
  joints: ["H", "K", "A", "S"],
  views: {
    side: {
      label: "Side view",
      instructions: [
        "Place the phone about 2–3 m away, hip height, turned sideways to you (landscape or portrait).",
        "Your whole body from head to feet must be in frame.",
        "Face 90° to the camera so one full side (shoulder, hip, knee, ankle) is clearly visible.",
      ],
    },
    front: {
      label: "Front view",
      instructions: [
        "Place the phone about 2–3 m away at hip height, facing you.",
        "Keep both feet and both shoulders inside the frame.",
        "Use front view to look at knee tracking and left/right balance.",
      ],
    },
  },
  defaultView: "side",
  primaryLabel: "Knee angle",
  signal: (f, v) => jointSignal(f, v, ["H", "K", "A"]),
  startAt: 160,
  workAt: 120,
  outboundPhase: "eccentric",
  minRom: 35,
  extras: (f, v) => {
    const out: Record<string, number> = { lean: trunkLean(f) };
    if (v === "front" && usable(f, 25) && usable(f, 26) && usable(f, 27) && usable(f, 28)) {
      const ankles = dist2(f.lm[27], f.lm[28]);
      if (ankles > 0.04) out.kneeRatio = dist2(f.lm[25], f.lm[26]) / ankles;
    }
    return out;
  },
  analyze: (rep, view) => {
    const out: Finding[] = [];
    if (rep.peak.raw > 105)
      out.push(F(rep, "shallow-depth", "Squat depth looks shallow.", "info", "observed",
        `Deepest knee angle was ${Math.round(rep.peak.raw)}° (about 90–100° is roughly thigh-parallel). Only go as deep as is comfortable and pain-free.`));
    out.push(...slowEccentric(rep, 800));
    if (view === "side") {
      const lean = Math.max(...xs(rep, "lean"));
      if (lean > 50)
        out.push(F(rep, "forward-lean", "Your torso is leaning forward a lot.", "caution", "inferred",
          `Peak trunk lean was about ${Math.round(lean)}° from vertical. Try keeping your chest up and sitting the hips back and down.`));
    } else {
      const ratios = xs(rep, "kneeRatio");
      const atBottom = rep.peak.x.kneeRatio;
      if (ratios.length && Number.isFinite(atBottom) && atBottom < 0.75 && atBottom < Math.max(...ratios) * 0.85)
        out.push(F(rep, "knee-valgus", "Your knees may be drifting inward.", "caution", "inferred",
          "The gap between your knees narrowed relative to your feet at the bottom. This is an estimate from a 2D view — push the knees out in line with your toes and re-check."));
      out.push(...asymmetry(rep, 15));
    }
    return out;
  },
  limits: "Depth and tempo are measured. Knee-valgus and forward-lean are estimates from a single 2D camera.",
};

/* ---------------- Push-up ---------------- */
function sagOf(f: Frame): number | undefined {
  const { side, score } = bestSide(f, ["S", "H", "A"]);
  if (score < 0.5) return undefined;
  const m = SIDE[side];
  const s = f.lm[m.S];
  const h = f.lm[m.H];
  const a = f.lm[m.A];
  const dx = a.x - s.x;
  if (Math.abs(dx) < 0.15) return undefined; // body not horizontal enough in frame
  const lineY = s.y + ((a.y - s.y) * (h.x - s.x)) / dx;
  return (h.y - lineY) / torsoLen(f);
}

const pushup: ExerciseDef = {
  id: "pushup",
  name: "Push-up",
  libraryNames: ["Push-Up", "Push-up", "Push Up", "Pushup", "Incline Push-Up", "Decline Push-Up"],
  joints: ["S", "E", "W", "H", "A"],
  views: {
    side: {
      label: "Side view",
      instructions: [
        "Place the phone on the floor 2 m away, at about hand height, side-on to you.",
        "Your whole body from hands to feet must be inside the frame.",
        "Keep the camera level and still. Wear contrasting clothing against the background.",
      ],
    },
    front: {
      label: "Front view",
      instructions: [
        "Front view is less reliable for push-ups. Prefer side view.",
        "Place the phone on the floor facing you, with both arms and shoulders in frame.",
      ],
    },
  },
  defaultView: "side",
  primaryLabel: "Elbow angle",
  signal: (f, v) => jointSignal(f, v, ["S", "E", "W"]),
  startAt: 155,
  workAt: 105,
  outboundPhase: "eccentric",
  minRom: 30,
  extras: (f) => {
    const sag = sagOf(f);
    return sag === undefined ? {} : { sag };
  },
  analyze: (rep, view) => {
    const out: Finding[] = [];
    if (rep.peak.raw > 95)
      out.push(F(rep, "shallow-depth", "Range of motion was limited — chest did not lower far.", "info", "observed",
        `Lowest elbow angle was ${Math.round(rep.peak.raw)}° (about 90° or less is a full rep).`));
    if (Math.max(rep.startRaw, rep.endRaw) < 160)
      out.push(F(rep, "no-lockout", "Arms did not fully extend at the top.", "info", "observed",
        `Top elbow angle was about ${Math.round(Math.max(rep.startRaw, rep.endRaw))}°.`));
    out.push(...slowEccentric(rep, 700));
    const sag = xs(rep, "sag");
    if (view === "side" && sag.length >= 5) {
      const med = [...sag].sort((a, b) => a - b)[Math.floor(sag.length / 2)];
      if (med > 0.14)
        out.push(F(rep, "hip-sag", "Your hips appear to drop below the shoulder–ankle line.", "caution", "inferred",
          "Brace your core and squeeze your glutes to hold a straight line. Stop the set if your lower back is uncomfortable."));
      else if (med < -0.18)
        out.push(F(rep, "hip-pike", "Your hips appear raised above the shoulder–ankle line.", "info", "inferred",
          "Lower the hips until the body forms one straight line."));
    }
    if (view === "front") out.push(...asymmetry(rep, 15));
    return out;
  },
  limits: "Depth, lockout and tempo are measured. Hip sag/pike is an estimate and works best in a true side view with the full body in frame.",
};

/* ---------------- Dumbbell curl ---------------- */
const curl: ExerciseDef = {
  id: "curl",
  name: "Dumbbell Curl",
  libraryNames: ["Dumbbell Curl", "Biceps Curl", "Bicep Curl", "Hammer Curl", "Barbell Curl", "Incline Dumbbell Curl"],
  joints: ["S", "E", "W", "H"],
  views: {
    side: {
      label: "Side view",
      instructions: [
        "Place the phone 2 m away at chest height, side-on to you.",
        "Keep your working arm, shoulder and hip visible (not hidden behind your body).",
        "Best for spotting swinging and elbows drifting forward.",
      ],
    },
    front: {
      label: "Front view",
      instructions: [
        "Place the phone 2 m away at chest height, facing you.",
        "Both arms, shoulders and hips must be in frame.",
        "Best for comparing left and right arms.",
      ],
    },
  },
  defaultView: "side",
  primaryLabel: "Elbow angle",
  signal: (f, v) => jointSignal(f, v, ["S", "E", "W"]),
  startAt: 150,
  workAt: 75,
  outboundPhase: "concentric",
  minRom: 45,
  extras: (f, v) => {
    const out: Record<string, number> = { lean: trunkLean(f) };
    if (v === "side") {
      const { side } = bestSide(f, ["S", "E"]);
      out.drift = (f.lm[SIDE[side].E].x - f.lm[SIDE[side].S].x) / torsoLen(f);
    }
    return out;
  },
  analyze: (rep, view) => {
    const out: Finding[] = [];
    if (rep.peak.raw > 65)
      out.push(F(rep, "short-flexion", "You did not curl through the full range at the top.", "info", "observed",
        `Smallest elbow angle was ${Math.round(rep.peak.raw)}°.`));
    if (Math.max(rep.startRaw, rep.endRaw) < 150)
      out.push(F(rep, "no-extension", "Arm did not fully extend at the bottom.", "info", "observed",
        `Bottom elbow angle was about ${Math.round(Math.max(rep.startRaw, rep.endRaw))}°.`));
    out.push(...slowEccentric(rep, 1000));
    const lean = range(xs(rep, "lean"));
    if (lean > 12)
      out.push(F(rep, "momentum", "You are using excessive momentum.", "caution", "inferred",
        `Your torso angle changed by about ${Math.round(lean)}° during the rep, which suggests swinging. Lighten the weight and keep the torso still.`));
    if (view === "side") {
      const drift = range(xs(rep, "drift"));
      if (drift > 0.3)
        out.push(F(rep, "elbow-drift", "Your elbow is travelling forward during the curl.", "info", "inferred",
          "Pin the elbow beside your ribs so the biceps do the work."));
    } else out.push(...asymmetry(rep, 15));
    return out;
  },
  limits: "Range and tempo are measured. Swinging and elbow drift are inferred from torso and elbow position.",
};

/* ---------------- Lateral raise ---------------- */
const lateral: ExerciseDef = {
  id: "lateral",
  name: "Lateral Raise",
  libraryNames: ["Lateral Raise", "Dumbbell Lateral Raise", "Side Lateral Raise", "Cable Lateral Raise"],
  joints: ["H", "S", "E", "W"],
  views: {
    front: {
      label: "Front view",
      instructions: [
        "Place the phone 2–3 m away at chest height, facing you.",
        "Both arms must stay in frame at full height, with shoulders and hips visible.",
        "Wear clothing that contrasts with the background so wrists stay detected.",
      ],
    },
    side: {
      label: "Side view",
      instructions: [
        "Side view cannot judge shoulder height accurately for lateral raises. Prefer front view.",
        "Place the phone 2 m away, side-on, with the working arm in view.",
      ],
    },
  },
  defaultView: "front",
  primaryLabel: "Shoulder abduction",
  signal: (f, v) => jointSignal(f, v, ["H", "S", "E"]),
  startAt: 40,
  workAt: 70,
  outboundPhase: "concentric",
  minRom: 30,
  extras: (f) => {
    const out: Record<string, number> = { lean: trunkLean(f) };
    if (usable(f, 11) && usable(f, 12) && usable(f, 23) && usable(f, 24)) {
      const t = torsoLen(f);
      out.shrug = (mean([f.lm[23].y, f.lm[24].y]) - mean([f.lm[11].y, f.lm[12].y])) / t;
    }
    return out;
  },
  analyze: (rep, view) => {
    const out: Finding[] = [];
    if (rep.peak.raw < 75)
      out.push(F(rep, "low-peak", "Raise the arms closer to shoulder height.", "info", "observed",
        `Peak arm elevation was ${Math.round(rep.peak.raw)}° (shoulder height is about 85–95°).`));
    else if (rep.peak.raw > 110)
      out.push(F(rep, "high-peak", "Arms went well above shoulder height.", "info", "observed",
        `Peak arm elevation was ${Math.round(rep.peak.raw)}°. Stopping near shoulder height keeps tension on the side delts.`));
    out.push(...slowEccentric(rep, 900));
    const lean = range(xs(rep, "lean"));
    if (lean > 10)
      out.push(F(rep, "momentum", "You are using excessive momentum.", "caution", "inferred",
        `Your torso moved by about ${Math.round(lean)}° during the rep. Use a lighter weight and stay upright.`));
    const sh = xs(rep, "shrug");
    if (view === "front" && sh.length > 5 && Math.max(...sh) - sh[0] > 0.06)
      out.push(F(rep, "shrug", "Your shoulders may be shrugging up.", "info", "inferred",
        "The shoulder–hip distance grew during the lift. Think 'shoulders down, lead with the elbows'."));
    if (view === "front") out.push(...asymmetry(rep, 12));
    return out;
  },
  limits: "Arm height and tempo are measured from the camera. Shrugging and swinging are estimates.",
};

/* ---------------- Dumbbell shoulder press ---------------- */
const press: ExerciseDef = {
  id: "press",
  name: "Dumbbell Shoulder Press",
  libraryNames: [
    "Dumbbell Shoulder Press",
    "Shoulder Press",
    "Overhead Press",
    "Seated Dumbbell Shoulder Press",
    "Military Press",
    "Arnold Press",
  ],
  joints: ["S", "E", "W", "H"],
  views: {
    front: {
      label: "Front view",
      instructions: [
        "Place the phone 2–3 m away at chest height, facing you.",
        "Leave headroom: wrists must stay in frame at full lockout overhead.",
        "Both arms, shoulders and hips visible.",
      ],
    },
    side: {
      label: "Side view",
      instructions: [
        "Place the phone 2–3 m away at chest height, side-on.",
        "Wrists must remain in frame overhead. Best for spotting back-arching and leaning.",
      ],
    },
  },
  defaultView: "front",
  primaryLabel: "Elbow angle",
  signal: (f, v) => jointSignal(f, v, ["S", "E", "W"]),
  startAt: 105,
  workAt: 155,
  outboundPhase: "concentric",
  minRom: 35,
  extras: (f) => {
    const out: Record<string, number> = { lean: trunkLean(f) };
    const hips = [23, 24].filter((i) => usable(f, i));
    if (hips.length) {
      const t = torsoLen(f);
      out.hipY = mean(hips.map((i) => f.lm[i].y)) / t;
    }
    return out;
  },
  analyze: (rep, view) => {
    const out: Finding[] = [];
    if (rep.peak.raw < 165)
      out.push(F(rep, "no-lockout", "Press to full extension overhead.", "info", "observed",
        `Top elbow angle was ${Math.round(rep.peak.raw)}° (about 165°+ is near lockout).`));
    out.push(...slowEccentric(rep, 800));
    const lean = xs(rep, "lean");
    if (lean.length > 5 && Math.max(...lean) - lean[0] > 15)
      out.push(F(rep, "lean-back", "You may be leaning back or arching to press.", "caution", "inferred",
        "Your torso tilted during the press. Brace your core and squeeze your glutes; lighten the load if this continues."));
    const hip = range(xs(rep, "hipY"));
    if (hip > 0.18)
      out.push(F(rep, "momentum", "You are using excessive momentum.", "caution", "inferred",
        "Your hips moved vertically during the press, suggesting leg drive or bounce. Keep the lower body still for a strict press."));
    if (view === "front") out.push(...asymmetry(rep, 15));
    return out;
  },
  limits: "Lockout and tempo are measured. Leaning and leg drive are inferred from torso and hip movement.",
};

/* ---------------- Lunge ---------------- */
const lunge: ExerciseDef = {
  id: "lunge",
  name: "Lunge",
  libraryNames: ["Lunge", "Walking Lunge", "Reverse Lunge", "Dumbbell Lunge", "Split Squat", "Bulgarian Split Squat"],
  joints: ["H", "K", "A", "S"],
  views: {
    side: {
      label: "Side view",
      instructions: [
        "Place the phone 3 m away at hip height, side-on to you.",
        "Leave room for the full lunge step; both legs must stay in frame.",
        "Do the lunges in place (reverse or split lunges) so you do not leave the frame.",
      ],
    },
    front: {
      label: "Front view",
      instructions: [
        "Place the phone 3 m away at hip height, facing you.",
        "Both legs and feet in frame. Depth measures are less accurate from the front.",
      ],
    },
  },
  defaultView: "side",
  primaryLabel: "Front knee angle",
  signal: (f) => {
    // Working leg = the more bent knee when both are visible; otherwise the visible side.
    const both = jointSignal(f, "front", ["H", "K", "A"]);
    if (both.left != null && both.right != null)
      return { value: Math.min(both.left, both.right), left: both.left, right: both.right };
    return jointSignal(f, "side", ["H", "K", "A"]);
  },
  startAt: 150,
  workAt: 115,
  outboundPhase: "eccentric",
  minRom: 30,
  extras: (f) => ({ lean: trunkLean(f) }),
  analyze: (rep, view) => {
    const out: Finding[] = [];
    if (rep.peak.raw > 105)
      out.push(F(rep, "shallow-depth", "Lunge depth looks shallow.", "info", "observed",
        `Smallest knee angle was ${Math.round(rep.peak.raw)}° (about 90° is a full lunge). Only go as deep as is comfortable.`));
    out.push(...slowEccentric(rep, 800));
    const lean = Math.max(...xs(rep, "lean"));
    if (view === "side" && lean > 35)
      out.push(F(rep, "forward-lean", "Your torso is leaning forward a lot.", "caution", "inferred",
        `Peak trunk lean was about ${Math.round(lean)}°. Keep the chest tall unless the variation calls for a lean.`));
    return out;
  },
  limits: "The lunge uses the more bent knee as the working leg, so it cannot tell which leg is front. Depth and tempo are measured; lean is an estimate.",
};

export const EXERCISES: ExerciseDef[] = [squat, pushup, curl, lateral, press, lunge];

export const getExercise = (id: string) => EXERCISES.find((e) => e.id === id);

export function exerciseForLibraryName(name: string): ExerciseDef | undefined {
  const n = name.trim().toLowerCase();
  return EXERCISES.find((e) => e.libraryNames.some((l) => l.toLowerCase() === n));
}

export type { View };
