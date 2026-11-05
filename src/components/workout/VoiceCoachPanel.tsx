import { useState } from "react";
import { Ear, Mic2, Pause, Play, Settings2, Square, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { MAX_RATE, MIN_RATE } from "@/lib/voice/speechOutput";
import type { VoiceCoach, VoiceStatus } from "@/hooks/useVoiceCoach";
import { showError } from "@/utils/toast";
import CoachChat from "./CoachChat";

interface Props {
  voice: VoiceCoach;
  /** Called on the Start tap (a user gesture) so the workout can announce itself. */
  onStart: () => void;
}

const STATUS: Record<VoiceStatus, { label: string; detail: string; dot: string }> = {
  inactive: { label: "Inactive", detail: "Voice coaching is off.", dot: "bg-muted-foreground" },
  listening: { label: "Listening", detail: "Waiting for your next set or rest. No microphone is used.", dot: "bg-primary animate-pulse" },
  speaking: { label: "Speaking", detail: "Coach is talking.", dot: "bg-primary" },
  paused: { label: "Paused", detail: "Announcements are skipped until you resume.", dot: "bg-amber-400" },
};

export default function VoiceCoachPanel({ voice, onStart }: Props) {
  const [open, setOpen] = useState(false);
  const { speech, status } = voice;
  const info = STATUS[status];

  const test = () => {
    if (!voice.test()) showError(speech.muted ? "Unmute to test the voice." : "Voice is paused or unavailable.");
  };

  return (
    <section className="space-y-3 rounded-3xl border bg-card p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Mic2 className="h-5 w-5 text-primary" />
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Voice coach</div>
            <div className="flex items-center gap-2 text-sm font-bold" role="status" aria-live="polite">
              <span className={cn("h-2.5 w-2.5 rounded-full", info.dot)} />
              {info.label}
              {speech.muted && voice.active && <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] uppercase">muted</span>}
            </div>
          </div>
        </div>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label="Voice settings" onClick={() => setOpen(!open)}>
          <Settings2 className="h-4 w-4" />
        </Button>
      </div>

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <Ear className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {info.detail}
      </p>

      {!voice.active ? (
        <Button
          className="h-12 w-full rounded-2xl font-bold"
          onClick={() => {
            voice.start();
            onStart();
          }}
        >
          <Play className="mr-2 h-4 w-4" /> Start voice coaching
        </Button>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          <Button variant="secondary" className="rounded-xl" onClick={voice.paused ? voice.resume : voice.pause}>
            {voice.paused ? <Play className="mr-1.5 h-4 w-4" /> : <Pause className="mr-1.5 h-4 w-4" />}
            {voice.paused ? "Resume" : "Pause"}
          </Button>
          <Button variant="secondary" className="rounded-xl" onClick={() => voice.setMuted(!speech.muted)}>
            {speech.muted ? <VolumeX className="mr-1.5 h-4 w-4" /> : <Volume2 className="mr-1.5 h-4 w-4" />}
            {speech.muted ? "Unmute" : "Mute"}
          </Button>
          <Button variant="outline" className="rounded-xl" onClick={voice.stop}>
            <Square className="mr-1.5 h-4 w-4" /> Stop
          </Button>
        </div>
      )}

      {!speech.supported && (
        <p className="rounded-xl bg-secondary p-2.5 text-xs text-muted-foreground">
          <span className="font-bold text-foreground">Spoken audio unavailable.</span> This browser doesn't support speech output, so the coach will write its messages here instead. Try Chrome or Safari for voice.
        </p>
      )}

      <CoachChat messages={voice.messages} status={status} />

      {open && (
        <div className="space-y-4 rounded-2xl bg-secondary p-3">
          <div className="space-y-1.5">
            <div className="text-xs text-muted-foreground">Voice</div>
            {speech.voices.length === 0 ? (
              <p className="text-xs text-muted-foreground">No system voices reported yet. The browser's default voice will be used.</p>
            ) : (
              <Select value={speech.voiceURI ?? undefined} onValueChange={(v) => voice.setVoice(v)}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Default voice" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {speech.voices.map((v) => (
                    <SelectItem key={v.uri} value={v.uri}>
                      {v.name} ({v.lang})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <div className="space-y-2">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Speech rate</span>
              <span>{speech.rate.toFixed(1)}×</span>
            </div>
            <Slider min={MIN_RATE} max={MAX_RATE} step={0.1} value={[speech.rate]} onValueChange={([r]) => voice.setRate(r)} />
          </div>
          <Button variant="outline" className="w-full rounded-xl" onClick={test}>
            <Volume2 className="mr-2 h-4 w-4" /> Test voice
          </Button>
        </div>
      )}

      {speech.error && <p className="text-xs text-ember">{speech.error} Coaching continues; check your device volume and Bluetooth connection.</p>}
    </section>
  );
}
