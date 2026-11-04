import { useCallback, useEffect, useRef, useState } from "react";
import { CoachOrchestrator, type CoachSnapshot } from "@/lib/voice/coachOrchestrator";
import { SpeechOutput, type SpeechSnapshot } from "@/lib/voice/speechOutput";
import { WorkoutEventBus, type WorkoutEvent } from "@/lib/voice/workoutEvents";

export type VoiceStatus = "inactive" | "listening" | "speaking" | "paused";

const PREFS_KEY = "voicecoach:prefs";

function loadPrefs(): { rate: number; voiceURI: string | null } {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
    return { rate: typeof p.rate === "number" ? p.rate : 1, voiceURI: typeof p.voiceURI === "string" ? p.voiceURI : null };
  } catch {
    return { rate: 1, voiceURI: null };
  }
}
function savePrefs(patch: Partial<{ rate: number; voiceURI: string | null }>) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch }));
  } catch {
    /* storage unavailable */
  }
}

interface Engine {
  speech: SpeechOutput;
  coach: CoachOrchestrator;
  bus: WorkoutEventBus;
}

const EMPTY_SPEECH: SpeechSnapshot = {
  supported: true,
  speaking: false,
  paused: false,
  muted: false,
  queued: 0,
  rate: 1,
  voiceURI: null,
  voices: [],
  error: null,
};

/**
 * Owns the speech service and coach for one workout screen. Everything is created in an effect and torn down
 * on unmount, so leaving the workout (or React StrictMode remounting) never leaves speech running.
 */
export function useVoiceCoach() {
  const engine = useRef<Engine | null>(null);
  const [speech, setSpeech] = useState<SpeechSnapshot>(EMPTY_SPEECH);
  const [coach, setCoach] = useState<CoachSnapshot>({ active: false, paused: false, finished: false, messages: [] });

  useEffect(() => {
    const s = new SpeechOutput();
    const prefs = loadPrefs();
    s.setRate(prefs.rate);
    if (prefs.voiceURI) s.setVoice(prefs.voiceURI);
    const c = new CoachOrchestrator(s);
    const bus = new WorkoutEventBus();
    const detach = c.attach(bus);
    engine.current = { speech: s, coach: c, bus };
    const u1 = s.subscribe(() => setSpeech(s.getSnapshot()));
    const u2 = c.subscribe(() => setCoach(c.getSnapshot()));
    setSpeech(s.getSnapshot());
    setCoach(c.getSnapshot());
    return () => {
      u1();
      u2();
      detach();
      c.stop();
      s.destroy();
      engine.current = null;
    };
  }, []);

  const start = useCallback(() => engine.current?.coach.start(), []);
  const stop = useCallback(() => engine.current?.coach.stop(), []);
  const pause = useCallback(() => engine.current?.coach.pause(), []);
  const resume = useCallback(() => engine.current?.coach.resume(), []);
  const setMuted = useCallback((m: boolean) => engine.current?.coach.setMuted(m), []);
  const test = useCallback(() => engine.current?.coach.testVoice() ?? false, []);
  const emit = useCallback((e: WorkoutEvent) => engine.current?.bus.emit(e), []);
  const setVoice = useCallback((uri: string | null) => {
    engine.current?.speech.setVoice(uri);
    savePrefs({ voiceURI: uri });
  }, []);
  const setRate = useCallback((r: number) => {
    engine.current?.speech.setRate(r);
    savePrefs({ rate: r });
  }, []);

  const status: VoiceStatus = !coach.active ? "inactive" : coach.paused ? "paused" : speech.speaking ? "speaking" : "listening";

  return { status, active: coach.active, paused: coach.paused, messages: coach.messages, speech, start, stop, pause, resume, setMuted, test, emit, setVoice, setRate };
}

export type VoiceCoach = ReturnType<typeof useVoiceCoach>;
