import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Camera, Loader2, Lock, Octagon, Square, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { loadPose, POSE_CONNECTIONS, TRACKED_JOINTS } from "@/lib/form/pose";
import { SetAnalyzer } from "@/lib/form/analyzer";
import { CameraSession } from "@/lib/form/cameraSession";
import { viewLimitations } from "@/lib/form/viewLimits";
import { confLabel, VIS_MIN, type Frame, type View } from "@/lib/form/geometry";
import type { ExerciseDef, LiveState, SetReport } from "@/lib/form/types";
import { showError } from "@/utils/toast";
import SetReportView from "./SetReportView";

interface Props {
  def: ExerciseDef;
  workoutId?: string;
  onUseReps?: (reps: number) => void;
  /** True while a set is being recorded, so the parent can block accidental closing. */
  onRunningChange?: (running: boolean) => void;
}

type Stage = "setup" | "loading" | "live" | "report";

const TONE: Record<string, string> = {
  good: "bg-primary text-primary-foreground",
  info: "bg-secondary text-foreground",
  caution: "bg-amber-400 text-black",
  warn: "bg-ember text-black",
};

export default function FormCoach({ def, workoutId, onUseReps, onRunningChange }: Props) {
  const [stage, setStage] = useState<Stage>("setup");
  const [view, setView] = useState<View>(def.defaultView);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);
  const [voice, setVoice] = useState(false);
  const [live, setLive] = useState<LiveState | null>(null);
  const [fps, setFps] = useState(0);
  const [delegate, setDelegate] = useState<string>("");
  const [report, setReport] = useState<SetReport | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const session = useRef(new CameraSession());
  const startToken = useRef(0);
  const analyzer = useRef<SetAnalyzer | null>(null);
  const runningRef = useRef(false);
  const voiceRef = useRef(false);
  const lastSpoken = useRef({ text: "", at: 0 });
  const haltRef = useRef<(msg: string) => void>(() => {});
  const runningCb = useRef(onRunningChange);
  runningCb.current = onRunningChange;
  const mirror = facing === "user";

  useEffect(() => {
    voiceRef.current = voice;
    if (!voice && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, [voice]);

  useEffect(() => {
    runningCb.current?.(running);
  }, [running]);

  /** Releases the camera and the animation loop, and invalidates any start() still awaiting. Idempotent. */
  const stopCamera = useCallback(() => {
    startToken.current++;
    session.current.stop();
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  // Exit path: unmount (dialog closed, navigation away).
  useEffect(
    () => () => {
      stopCamera();
      runningCb.current?.(false);
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    },
    [stopCamera],
  );

  // Exit path: app backgrounded or page being hidden/closed.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") haltRef.current("Camera stopped because the app moved to the background.");
    };
    const onPageHide = () => haltRef.current("Camera stopped because the page was closed.");
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  const draw = (lm: Frame["lm"] | null, vw: number, vh: number) => {
    const c = canvasRef.current;
    if (!c) return;
    if (c.width !== vw || c.height !== vh) {
      c.width = vw;
      c.height = vh;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, vw, vh);
    if (!lm) return;
    const px = (i: number) => ({ x: (mirror ? 1 - lm[i].x : lm[i].x) * vw, y: lm[i].y * vh });
    const ok = (i: number) => (lm[i].visibility ?? 0) >= VIS_MIN;
    const lw = Math.max(3, vw / 180);
    ctx.lineCap = "round";
    for (const [a, b] of POSE_CONNECTIONS) {
      const good = ok(a) && ok(b);
      ctx.strokeStyle = good ? "rgba(182,242,60,0.95)" : "rgba(255,120,60,0.45)";
      ctx.setLineDash(good ? [] : [lw * 2, lw * 2]);
      ctx.lineWidth = lw;
      const pa = px(a);
      const pb = px(b);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const i of TRACKED_JOINTS) {
      const p = px(i);
      ctx.fillStyle = ok(i) ? "#B6F23C" : "#FF7A3C";
      ctx.strokeStyle = "#0b0b0b";
      ctx.lineWidth = lw / 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, lw * 1.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  };

  const speak = (text: string) => {
    if (!voiceRef.current || !("speechSynthesis" in window)) return;
    const now = Date.now();
    if (text === lastSpoken.current.text && now - lastSpoken.current.at < 6000) return;
    if (now - lastSpoken.current.at < 1800) return;
    lastSpoken.current = { text, at: now };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(text));
  };

  const endSet = (pain: boolean) => {
    const a = analyzer.current;
    if (!a) return;
    if (pain) a.setPain();
    runningRef.current = false;
    setRunning(false);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    const r = a.finish();
    stopCamera();
    setReport(r);
    setStage("report");
  };

  /** Stops everything because the camera can no longer be trusted (background, revoked, crashed). */
  haltRef.current = (msg: string) => {
    if (stage !== "live" && stage !== "loading") return;
    if (runningRef.current && analyzer.current) {
      endSet(false);
      showError(`${msg} Your set was ended early.`);
    } else {
      stopCamera();
      setStage("setup");
      setError(msg);
    }
  };

  const start = async () => {
    if (session.current.isActive || stage === "loading") return;
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("This browser can't access the camera. Use a recent Chrome or Safari over HTTPS.");
      return;
    }
    setStage("loading");
    const token = ++startToken.current;
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing, width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      });
      if (token !== startToken.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      session.current.attach(stream, () =>
        haltRef.current("The camera stopped (permission revoked or another app is using it)."),
      );
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play();
      const { landmarker, delegate: d } = await loadPose();
      if (token !== startToken.current) return; // stopCamera() already released everything
      setDelegate(d);

      analyzer.current = new SetAnalyzer(def, view);
      setStage("live");
      let lastVideoTime = -1;
      let lastUi = 0;
      let frames = 0;
      let fpsT = performance.now();

      session.current.run(() => {
        try {
          if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
          lastVideoTime = video.currentTime;
          const nowMs = performance.now();
          const res = landmarker.detectForVideo(video, nowMs);
          const lm = res.landmarks[0];
          const wl = res.worldLandmarks[0];
          draw(lm ?? null, video.videoWidth, video.videoHeight);
          const state = analyzer.current!.push(lm && wl ? { t: nowMs, lm, wl } : null, nowMs);
          frames++;
          if (nowMs - fpsT > 1000) {
            setFps(Math.round((frames * 1000) / (nowMs - fpsT)));
            frames = 0;
            fpsT = nowMs;
          }
          if (nowMs - lastUi > 90) {
            lastUi = nowMs;
            setLive(state);
            if (runningRef.current && state.message) speak(state.message.text);
          }
        } catch (e) {
          haltRef.current(`Pose tracking failed: ${(e as Error)?.message ?? "unknown error"}`);
        }
      });
    } catch (e) {
      if (token !== startToken.current) {
        stream?.getTracks().forEach((t) => t.stop());
        return;
      }
      stopCamera();
      setStage("setup");
      const name = (e as Error)?.name;
      setError(
        name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser settings and try again."
          : name === "NotFoundError"
            ? "No camera was found on this device."
            : `Could not start pose tracking: ${(e as Error)?.message ?? "unknown error"}`,
      );
    }
  };

  const beginSet = () => {
    analyzer.current = new SetAnalyzer(def, view);
    runningRef.current = true;
    setRunning(true);
  };

  const again = () => {
    setReport(null);
    setLive(null);
    setStage("setup");
  };

  if (stage === "report" && report)
    return <SetReportView report={report} workoutId={workoutId} onUseReps={onUseReps} onAgain={again} />;

  const setup = def.views[view];
  const limits = viewLimitations(def.id, view);
  const conf = live?.conf ?? 0;

  return (
    <div className="space-y-4">
      <div className={cn("space-y-4", stage !== "setup" && "hidden")}>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(def.views) as View[]).map((v) => (
            <button
              key={v}
              onClick={() => setView(v)}
              className={cn(
                "rounded-2xl border p-3 text-left text-sm font-bold",
                view === v ? "border-primary bg-primary text-primary-foreground" : "bg-secondary",
              )}
            >
              {def.views[v].label}
              {v === def.defaultView && <span className="block text-xs font-normal opacity-80">recommended</span>}
            </button>
          ))}
        </div>
        <div className="rounded-2xl bg-secondary p-4">
          <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-primary">
            <Camera className="h-4 w-4" /> Camera position
          </div>
          <ul className="list-disc space-y-1.5 pl-5 text-sm">
            {setup.instructions.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
        {limits.length > 0 && (
          <div className="rounded-2xl border border-ember/60 p-4">
            <div className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-ember">
              <AlertTriangle className="h-4 w-4" /> What this view can't tell you
            </div>
            <ul className="list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">
              {limits.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {(["user", "environment"] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFacing(f)}
              className={cn("rounded-xl border px-3 py-2 text-sm", facing === f ? "border-primary text-primary" : "text-muted-foreground")}
            >
              {f === "user" ? "Front camera (see screen)" : "Rear camera"}
            </button>
          ))}
        </div>
        <p className="flex gap-2 rounded-2xl border p-3 text-xs text-muted-foreground">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          Pose detection runs on this device. Video is never recorded, stored or uploaded. Only the text report is saved if you choose to save it.
        </p>
        {error && <p className="rounded-2xl bg-destructive/15 p-3 text-sm text-destructive">{error}</p>}
        <Button className="h-14 w-full rounded-2xl text-lg font-bold" onClick={start}>
          <Camera className="mr-2 h-5 w-5" /> Start camera
        </Button>
      </div>

      <div className={cn("space-y-3", stage === "setup" && "hidden")}>
        <div className="relative overflow-hidden rounded-3xl bg-black" style={{ aspectRatio: "3 / 4" }}>
          <video
            ref={videoRef}
            playsInline
            muted
            className={cn("absolute inset-0 h-full w-full object-contain", mirror && "-scale-x-100")}
          />
          <canvas ref={canvasRef} className="absolute inset-0 h-full w-full object-contain" />

          {stage === "loading" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/80 text-sm">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
              Loading on-device pose model…
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => {
                  stopCamera();
                  setStage("setup");
                }}
              >
                Cancel
              </Button>
            </div>
          )}

          {stage === "live" && (
            <>
              <div className="absolute left-3 top-3 flex gap-2 text-xs font-bold">
                <span className="rounded-full bg-black/70 px-2.5 py-1 text-primary">{fps} FPS · {delegate}</span>
                <span className="rounded-full bg-black/70 px-2.5 py-1">
                  Tracking {live?.tracking ? confLabel(conf) : "lost"}
                </span>
              </div>
              {running && (
                <div className="absolute right-3 top-3 rounded-2xl bg-black/70 px-4 py-2 text-center">
                  <div className="font-display text-5xl font-extrabold leading-none text-primary">{live?.reps ?? 0}</div>
                  <div className="text-[10px] uppercase tracking-widest text-muted-foreground">reps</div>
                </div>
              )}
              <div className="absolute inset-x-3 bottom-3 space-y-2">
                {live?.message && (
                  <div className={cn("rounded-2xl px-4 py-3 text-center text-sm font-bold", TONE[live.message.tone])}>
                    {live.message.text}
                  </div>
                )}
                <div className="flex items-center justify-between rounded-2xl bg-black/70 px-4 py-2 text-sm">
                  <span className="text-muted-foreground">
                    {def.primaryLabel}{" "}
                    <span className="font-display text-xl font-bold text-foreground">
                      {live?.angle != null ? `${Math.round(live.angle)}°` : "—"}
                    </span>
                  </span>
                  <span className="font-bold uppercase text-primary">{live?.phase ?? "idle"}</span>
                </div>
              </div>
            </>
          )}
        </div>

        {stage === "live" && (
          <div className="space-y-2">
            {!running ? (
              <>
                <p className="text-sm text-muted-foreground">
                  Preview: green joints are tracked, orange are not. Get all required joints green, then start your set.
                </p>
                <Button className="h-14 w-full rounded-2xl text-lg font-bold" onClick={beginSet} disabled={!live?.tracking}>
                  Start set
                </Button>
                <Button
                  variant="outline"
                  className="w-full rounded-xl"
                  onClick={() => {
                    stopCamera();
                    setStage("setup");
                  }}
                >
                  Back to setup
                </Button>
              </>
            ) : (
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <Button className="h-14 rounded-2xl text-lg font-bold" onClick={() => endSet(false)}>
                  <Square className="mr-2 h-5 w-5" /> End set
                </Button>
                <Button variant="outline" size="icon" className="h-14 w-14 rounded-2xl" onClick={() => setVoice(!voice)} aria-label="Toggle voice cues">
                  {voice ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}
                </Button>
                <Button variant="destructive" className="col-span-2 h-14 rounded-2xl text-base font-bold" onClick={() => endSet(true)}>
                  <Octagon className="mr-2 h-5 w-5" /> Pain or something feels wrong — STOP
                </Button>
              </div>
            )}
            <p className="flex gap-2 text-xs text-muted-foreground">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Never push through pain. Feedback is an automated, unvalidated estimate from one camera, not medical advice.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
