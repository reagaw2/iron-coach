import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.0/wasm";
const MODEL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

let cached: Promise<{ landmarker: PoseLandmarker; delegate: "GPU" | "CPU" }> | null = null;

/** Loads MediaPipe Pose Landmarker (runs fully on-device in the browser; video never leaves the phone). */
export function loadPose() {
  if (!cached) {
    cached = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(WASM);
      const make = (delegate: "GPU" | "CPU") =>
        PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: MODEL, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      try {
        return { landmarker: await make("GPU"), delegate: "GPU" as const };
      } catch {
        return { landmarker: await make("CPU"), delegate: "CPU" as const };
      }
    })().catch((e) => {
      cached = null;
      throw e;
    });
  }
  return cached;
}

export const POSE_CONNECTIONS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
];
export const TRACKED_JOINTS = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
