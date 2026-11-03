import { SpeechOutput, type UtteranceLike, type VoiceLike } from "../speechOutput";

export class FakeSynth {
  spoken: UtteranceLike[] = [];
  cancels = 0;
  voices: VoiceLike[] = [];
  throwOnSpeak = false;
  listeners = new Map<string, () => void>();
  speak(u: UtteranceLike) {
    if (this.throwOnSpeak) throw new Error("boom");
    this.spoken.push(u);
  }
  cancel() {
    this.cancels++;
  }
  getVoices() {
    return this.voices;
  }
  addEventListener(t: string, cb: () => void) {
    this.listeners.set(t, cb);
  }
  removeEventListener(t: string) {
    this.listeners.delete(t);
  }
  get texts() {
    return this.spoken.map((u) => u.text);
  }
  last() {
    return this.spoken[this.spoken.length - 1];
  }
}

/** A SpeechOutput wired to a fake synthesiser and a manual clock. */
export function setup() {
  const synth = new FakeSynth();
  const clock = { t: 0 };
  const speech = new SpeechOutput({
    synth,
    createUtterance: (text) => ({ text, rate: 1, lang: "", voice: null, onstart: null, onend: null, onerror: null }),
    now: () => clock.t,
  });
  return { synth, speech, clock };
}
