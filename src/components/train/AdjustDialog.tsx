import { useEffect, useMemo, useState } from "react";
import { BatteryLow, Clock, HeartPulse, Loader2, Luggage, Play, Undo2 } from "lucide-react";
import { adaptSession, type AdaptMode } from "@/lib/adapt";
import { cap } from "@/lib/engine";
import type { Exercise, ProgramDay } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const OPTIONS: { mode: AdaptMode; title: string; sub: string; icon: React.ElementType }[] = [
  { mode: "express", title: "Short on time", sub: "The key lifts, done fast", icon: Clock },
  { mode: "light", title: "Tired or low energy", sub: "Same session, a bit easier", icon: BatteryLow },
  { mode: "injury", title: "Sore, sick or in pain", sub: "Train around the problem area", icon: HeartPulse },
  { mode: "travel", title: "No gym or equipment", sub: "Bodyweight version", icon: Luggage },
  { mode: "reentry", title: "Back after a break", sub: "Ease in at reduced volume", icon: Undo2 },
];
const MUSCLES = ["chest", "back", "shoulders", "biceps", "triceps", "quads", "hamstrings", "calves", "abs", "neck"];
const TIMES = [20, 30, 45];

interface Props {
  open: boolean;
  onClose: () => void;
  day: ProgramDay | null;
  exercises: Exercise[];
  daysAway: number | null;
  initialMode?: AdaptMode | null;
  busy: boolean;
  onConfirm: (session: ReturnType<typeof adaptSession>) => void;
}

export default function AdjustDialog({ open, onClose, day, exercises, daysAway, initialMode, busy, onConfirm }: Props) {
  const [mode, setMode] = useState<AdaptMode | null>(null);
  const [minutes, setMinutes] = useState(30);
  const [avoid, setAvoid] = useState<string[]>([]);

  useEffect(() => {
    if (open) {
      setMode(initialMode ?? null);
      setAvoid([]);
      setMinutes(30);
    }
  }, [open, initialMode]);

  const needsAvoid = mode === "injury";
  const ready = !!mode && (!needsAvoid || avoid.length > 0);
  const session = useMemo(
    () => (day && mode && ready ? adaptSession(day, mode, { exercises, avoid, daysAway, maxMinutes: minutes }) : null),
    [day, mode, ready, exercises, avoid, daysAway, minutes],
  );
  const names = new Map(exercises.map((e) => [e.id, e]));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto rounded-3xl">
        <DialogHeader>
          <DialogTitle className="text-3xl font-extrabold uppercase">Something came up?</DialogTitle>
          <DialogDescription>Tell me what's going on and I'll adjust today's session. Nothing changes until you confirm.</DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          {OPTIONS.map((o) => (
            <button
              key={o.mode}
              onClick={() => setMode(o.mode)}
              className={cn("flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition-colors", mode === o.mode ? "border-primary bg-primary/10" : "bg-secondary hover:border-primary/50")}
            >
              <o.icon className="h-5 w-5 shrink-0 text-primary" />
              <span>
                <span className="block font-bold">{o.title}</span>
                <span className="block text-xs text-muted-foreground">{o.sub}</span>
              </span>
            </button>
          ))}
        </div>

        {mode === "express" && (
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">How long do you have?</div>
            <div className="flex gap-2">
              {TIMES.map((t) => (
                <button key={t} onClick={() => setMinutes(t)} className={cn("flex-1 rounded-xl border p-2.5 text-sm font-bold", minutes === t ? "border-primary bg-primary/10" : "bg-secondary")}>
                  {t} min
                </button>
              ))}
            </div>
          </div>
        )}

        {needsAvoid && (
          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Which area is the problem?</div>
            <div className="flex flex-wrap gap-2">
              {MUSCLES.map((m) => (
                <button
                  key={m}
                  onClick={() => setAvoid(avoid.includes(m) ? avoid.filter((x) => x !== m) : [...avoid, m])}
                  className={cn("rounded-full border px-3 py-1.5 text-sm", avoid.includes(m) ? "border-primary bg-primary/10 font-bold" : "bg-secondary")}
                >
                  {cap(m)}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">Feeling properly ill, with a fever or chest symptoms? Rest instead. Skip the session and log it as missed.</p>
          </div>
        )}

        {session && (
          <div className="space-y-3 rounded-2xl border border-primary/40 p-4">
            <div className="flex items-baseline justify-between">
              <div className="font-display text-2xl font-bold uppercase">{session.label} session</div>
              <div className="text-sm text-muted-foreground">
                {session.items.length} exercises · ~{session.minutes} min
              </div>
            </div>
            {session.items.length === 0 ? (
              <p className="text-sm">Nothing in today's session is safe to do around that area. Rest today and I'll bring the session back when you're ready.</p>
            ) : (
              <ul className="divide-y divide-border text-sm">
                {session.items.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      <span className="font-medium">{i.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {cap(names.get(i.exercise_id)?.primary_muscle ?? i.muscle)} · {i.rep_low}-{i.rep_high} reps
                      </span>
                    </span>
                    <span className="font-display text-lg font-bold text-primary">{i.sets} sets</span>
                  </li>
                ))}
              </ul>
            )}
            {session.notes.map((n) => (
              <p key={n} className="text-xs leading-relaxed text-muted-foreground">
                {n}
              </p>
            ))}
            <Button className="h-12 w-full rounded-xl font-bold" disabled={busy || session.items.length === 0} onClick={() => onConfirm(session)}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
              Confirm and start
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
