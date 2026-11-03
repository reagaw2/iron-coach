/**
 * Browser SpeechSynthesis wrapper: one message at a time, priority queue, de-duplication,
 * expiry of stale messages, mute/pause, and graceful failure. No audio is recorded or stored.
 */

export type SpeechPriority = "safety" | "normal" | "low";

export interface SpeakOptions {
  priority?: SpeechPriority;
  /** Messages in the same group can replace each other (see replaceGroup). */
  group?: string;
  /** Drop any queued (not yet speaking) messages of this group before queueing this one. */
  replaceGroup?: boolean;
  /** Drop the message if it has not started speaking within this many ms. */
  ttlMs?: number;
  /** Bypass duplicate suppression (used for the explicit "test voice" button). */
  force?: boolean;
}

export interface VoiceLike {
  voiceURI: string;
  name: string;
  lang: string;
  localService: boolean;
}

export interface VoiceInfo {
  uri: string;
  name: string;
  lang: string;
  local: boolean;
}

export interface UtteranceLike {
  text: string;
  rate: number;
  lang: string;
  voice: VoiceLike | null;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
}

export interface SynthLike {
  speak(u: UtteranceLike): void;
  cancel(): void;
  getVoices(): VoiceLike[];
  addEventListener?(type: string, cb: () => void): void;
  removeEventListener?(type: string, cb: () => void): void;
}

export interface SpeechDeps {
  synth: SynthLike;
  createUtterance: (text: string) => UtteranceLike;
  now?: () => number;
}

export interface SpeechSnapshot {
  supported: boolean;
  speaking: boolean;
  paused: boolean;
  muted: boolean;
  queued: number;
  rate: number;
  voiceURI: string | null;
  voices: VoiceInfo[];
  error: string | null;
}

export const MIN_RATE = 0.6;
export const MAX_RATE = 1.6;
const DEDUPE_MS = 3000;
const POST_CANCEL_DELAY_MS = 60;
const RANK: Record<SpeechPriority, number> = { safety: 0, normal: 1, low: 2 };

/** Prefer a local voice in the user's language, then any voice in that language, else the browser default. */
export function pickDefaultVoice(voices: VoiceLike[], lang = "en"): VoiceLike | null {
  const prefix = lang.toLowerCase().split("-")[0];
  const same = voices.filter((v) => v.lang.toLowerCase().startsWith(prefix));
  return same.find((v) => v.localService) ?? same[0] ?? voices.find((v) => v.lang.toLowerCase().startsWith("en")) ?? null;
}

function browserDeps(): SpeechDeps | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || typeof SpeechSynthesisUtterance === "undefined") return null;
  return {
    synth: window.speechSynthesis as unknown as SynthLike,
    createUtterance: (text) => new SpeechSynthesisUtterance(text) as unknown as UtteranceLike,
  };
}

interface Item {
  text: string;
  priority: SpeechPriority;
  group?: string;
  expiresAt: number | null;
}

interface Current {
  id: number;
  text: string;
  priority: SpeechPriority;
  timer: ReturnType<typeof setTimeout> | null;
}

export class SpeechOutput {
  private deps: SpeechDeps | null;
  private now: () => number;
  private queue: Item[] = [];
  private current: Current | null = null;
  private nextId = 1;
  private muted = false;
  private paused = false;
  private rate = 1;
  private voiceURI: string | null = null;
  private voices: VoiceLike[] = [];
  private lastSpoken = new Map<string, number>();
  private error: string | null = null;
  private pumpTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private snap: SpeechSnapshot;
  private destroyed = false;
  private onVoices = () => this.refreshVoices();

  /** Pass `null` to simulate a browser without speech support; omit to use the real browser API. */
  constructor(deps?: SpeechDeps | null) {
    this.deps = deps === undefined ? browserDeps() : deps;
    this.now = this.deps?.now ?? (() => Date.now());
    this.snap = this.buildSnapshot();
    if (this.deps) {
      this.deps.synth.addEventListener?.("voiceschanged", this.onVoices);
      this.refreshVoices();
    }
  }

  get supported() {
    return !!this.deps;
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  getSnapshot() {
    return this.snap;
  }

  private notify() {
    this.snap = this.buildSnapshot();
    this.listeners.forEach((l) => l());
  }

  private effectiveVoice(): VoiceLike | null {
    const chosen = this.voiceURI ? this.voices.find((v) => v.voiceURI === this.voiceURI) : undefined;
    if (chosen) return chosen;
    // Chosen voice missing (or none chosen): fall back to a sensible default, else the browser's own default.
    const lang = typeof navigator !== "undefined" ? navigator.language : "en";
    return pickDefaultVoice(this.voices, lang);
  }

  private buildSnapshot(): SpeechSnapshot {
    return {
      supported: this.supported,
      speaking: this.current !== null,
      paused: this.paused,
      muted: this.muted,
      queued: this.queue.length,
      rate: this.rate,
      voiceURI: this.effectiveVoice()?.voiceURI ?? null,
      voices: this.voices.map((v) => ({ uri: v.voiceURI, name: v.name, lang: v.lang, local: v.localService })),
      error: this.error,
    };
  }

  refreshVoices() {
    if (!this.deps || this.destroyed) return;
    try {
      this.voices = [...this.deps.synth.getVoices()];
    } catch {
      this.voices = [];
    }
    this.notify();
  }

  setVoice(uri: string | null) {
    this.voiceURI = uri;
    this.notify();
  }

  setRate(rate: number) {
    this.rate = Math.min(MAX_RATE, Math.max(MIN_RATE, rate));
    this.notify();
  }

  /** Muting silences and clears everything; messages sent while muted are dropped, not saved for later. */
  setMuted(muted: boolean) {
    this.muted = muted;
    if (muted) this.cancel();
    else this.notify();
  }

  /** Pausing also clears the queue: stale coaching instructions should not play after resuming. */
  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) this.cancel();
    else this.notify();
  }

  /** Returns true if the message was accepted (queued or started). */
  speak(text: string, opts: SpeakOptions = {}): boolean {
    const t = text.trim();
    if (!t || this.destroyed || !this.deps || this.muted || this.paused) return false;
    const now = this.now();
    if (!opts.force) {
      if (this.current?.text === t || this.queue.some((i) => i.text === t)) return false;
      const last = this.lastSpoken.get(t);
      if (last != null && now - last < DEDUPE_MS) return false;
    }
    if (opts.group && opts.replaceGroup) this.queue = this.queue.filter((i) => i.group !== opts.group);

    const priority = opts.priority ?? "normal";
    const item: Item = { text: t, priority, group: opts.group, expiresAt: opts.ttlMs != null ? now + opts.ttlMs : null };
    let idx = this.queue.findIndex((i) => RANK[i.priority] > RANK[priority]);
    if (idx < 0) idx = this.queue.length;
    this.queue.splice(idx, 0, item);

    if (priority === "safety" && this.current && this.current.priority !== "safety") {
      this.stopCurrent();
      this.schedulePump();
    } else this.pump();
    this.notify();
    return true;
  }

  /** Stops the current message and clears everything queued. */
  cancel() {
    this.queue = [];
    this.stopCurrent();
    if (this.pumpTimer) {
      clearTimeout(this.pumpTimer);
      this.pumpTimer = null;
    }
    try {
      this.deps?.synth.cancel();
    } catch {
      /* ignore */
    }
    this.notify();
  }

  destroy() {
    if (this.destroyed) return;
    this.cancel();
    this.destroyed = true;
    this.deps?.synth.removeEventListener?.("voiceschanged", this.onVoices);
    this.listeners.clear();
  }

  /** Clears the current utterance first so its late end/error events are ignored. */
  private stopCurrent() {
    const c = this.current;
    if (!c) return;
    if (c.timer) clearTimeout(c.timer);
    this.current = null;
    try {
      this.deps?.synth.cancel();
    } catch {
      /* ignore */
    }
  }

  // Some browsers drop an utterance spoken immediately after cancel(), so wait briefly.
  private schedulePump() {
    if (this.pumpTimer) return;
    this.pumpTimer = setTimeout(() => {
      this.pumpTimer = null;
      this.pump();
      this.notify();
    }, POST_CANCEL_DELAY_MS);
  }

  private pump() {
    if (this.current || this.pumpTimer || this.paused || this.muted || this.destroyed || !this.deps) return;
    const now = this.now();
    let item: Item | undefined;
    while ((item = this.queue.shift())) {
      if (item.expiresAt == null || now <= item.expiresAt) break;
      item = undefined;
    }
    if (!item) return;
    this.speakItem(item);
  }

  private speakItem(item: Item) {
    const deps = this.deps!;
    const id = this.nextId++;
    const u = deps.createUtterance(item.text);
    u.rate = this.rate;
    const voice = this.effectiveVoice();
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
    const cur: Current = { id, text: item.text, priority: item.priority, timer: null };
    this.current = cur;

    const done = (err?: string) => {
      if (this.current?.id !== id) return; // cancelled or superseded
      if (cur.timer) clearTimeout(cur.timer);
      this.current = null;
      this.lastSpoken.set(item.text, this.now());
      this.error = err ?? null;
      this.pump();
      this.notify();
    };
    u.onend = () => done();
    u.onerror = (e) => {
      const code = e?.error;
      done(code === "canceled" || code === "interrupted" ? undefined : `Speech failed (${code ?? "unknown error"}).`);
    };
    // Some browsers never fire onend; don't let one lost event silence the whole workout.
    cur.timer = setTimeout(() => {
      try {
        deps.synth.cancel();
      } catch {
        /* ignore */
      }
      done("Speech timed out.");
    }, 4000 + item.text.length * 130);

    try {
      deps.synth.speak(u);
    } catch {
      done("Speech could not start.");
    }
  }
}
