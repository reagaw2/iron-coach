import type { View } from "./geometry";

/** What each camera view of each exercise can NOT reliably tell you. Shown before and after a set. */
const LIMITS: Record<string, string[]> = {
  "squat:side": [
    "Cannot see knees moving inward or left/right differences.",
    "Back rounding cannot be assessed — only overall forward lean of the torso.",
    "Depth is judged from knee angle only, not from hip height or thigh position.",
  ],
  "squat:front": [
    "Depth and forward lean cannot be judged from the front.",
    "The knee-inward estimate needs a perfectly square-on camera and is unreliable with a wide or toes-out stance.",
  ],
  "pushup:side": [
    "Hip sag/pike is a 2D estimate and needs a true side-on camera with the whole body in frame.",
    "Hands and wrists close to the floor are often lost, so many sets may be inconclusive.",
    "Elbow flare and head position cannot be assessed.",
  ],
  "pushup:front": [
    "Hip sag/pike cannot be assessed from the front.",
    "Depth is foreshortened; side view is strongly preferred.",
  ],
  "curl:side": [
    "Only the arm facing the camera is assessed; left and right cannot be compared.",
    "Swinging is inferred from torso angle. Hip drive with a still torso can be missed.",
  ],
  "curl:front": [
    "Elbows drifting forward or back, and swinging toward the camera, cannot be seen.",
    "Angles are foreshortened when the forearms point toward the camera.",
  ],
  "lateral:front": [
    "Arm height is foreshortened if the arms travel in front of the body.",
    "Shrugging is estimated from shoulder–hip distance and is low reliability.",
    "Dumbbells and sleeves can disturb wrist detection.",
  ],
  "lateral:side": [
    "Shoulder height cannot be judged accurately from the side — front view is recommended.",
    "Only the arm facing the camera is assessed.",
  ],
  "press:front": [
    "Wrists may leave the frame at lockout; no lockout verdict is made if they are lost.",
    "Back arching and leaning cannot be seen from the front.",
  ],
  "press:side": [
    "Only the arm facing the camera is assessed; left and right cannot be compared.",
    "Arching is inferred from torso angle only.",
  ],
  "lunge:side": [
    "Cannot tell which leg is in front; the more bent knee is treated as the working leg.",
    "Knee tracking and left/right balance cannot be assessed.",
    "Walking lunges leave the frame — use in-place lunges.",
  ],
  "lunge:front": [
    "Depth is foreshortened and unreliable from the front.",
    "Forward lean is not assessed. Cannot tell which leg is in front.",
  ],
};

export const viewLimitations = (exerciseId: string, view: View): string[] => LIMITS[`${exerciseId}:${view}`] ?? [];
