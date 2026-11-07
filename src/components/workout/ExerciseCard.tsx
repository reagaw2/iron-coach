import { useEffect, useState } from "react";
import { Camera, Check, ChevronDown, Info, Loader2, Minus, Plus, Repeat, StickyNote, Timer, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { cap, type Session, type Suggestion } from "@/lib/engine";
import { displayToKg, kgToDisplay, wLabel, type Units } from "@/lib/units";
import type { Exercise, ProgramExercise, SetRow } from "@/lib/types";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import FormCoach from "@/components/form/FormCoach";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { exerciseForLibraryName } from "@/lib/form/exercises";

interface Props {
  workoutId?: string;
  pe: ProgramExercise;
  exercise: Exercise;
  logged: SetRow[];
  prev: Session | null;
  suggestion: Suggestion;
  units: Units;
  active: boolean;
  done: boolean;
  canSubstitute: boolean;
  onActivate: () => void;
  onLog: (v: { weight_kg: number; reps: number; rir: number | null; notes: string | null }) => Promise<void>;
  onDelete: (id: string) => void;
  onInfo: () => void;
  onSubstitute: () => void;
  onToggleDone: () => void;
  onRest: () => void;
}

const fmtSets = (sets: SetRow[], units: Units) =>
  sets.map((s) => `${kgToDisplay(s.weight_kg, units)}×${s.reps}`).join("  ·  ");

function delta(cur: SetRow, prev: SetRow | undefined, units: Units) {
  if (!prev) return null;
  const dw = kgToDisplay(cur.weight_kg, units) - kgToDisplay(prev.weight_kg, units);
  if (Math.abs(dw) > 0.05) return { text: `${dw > 0 ? "+" : ""}${Math.round(dw * 10) / 10} ${wLabel(units)}`, up: dw > 0 };
  const dr = cur.reps - prev.reps;
  if (dr === 0) return { text: "same", up: null as boolean | null };
  return { text: `${dr > 0 ? "+" : ""}${dr} rep${Math.abs(dr) > 1 ? "s" : ""}`, up: dr > 0 };
}

export default function ExerciseCard(p: Props) {
  const { pe, exercise, logged, prev, suggestion, units, active, done } = p;
  const nextNo = logged.length + 1;
  const lastLogged = logged[logged.length - 1];
  const startWeightKg = lastLogged?.weight_kg ?? (suggestion.weightKg || 0);
  const targetReps = suggestion.targetReps[nextNo - 1] ?? suggestion.targetReps[suggestion.targetReps.length - 1] ?? pe.rep_low;

  const [weight, setWeight] = useState(startWeightKg ? String(kgToDisplay(startWeightKg, units)) : "");
  const [reps, setReps] = useState(String(targetReps));
  const [rir, setRir] = useState<number | null>(pe.rir ?? 2);
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [formBusy, setFormBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const formDef = exerciseForLibraryName(exercise.name);

  useEffect(() => {
    setWeight(startWeightKg ? String(kgToDisplay(startWeightKg, units)) : "");
    setReps(String(targetReps));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [logged.length, suggestion.weightKg, units]);

  const stepW = units === "imperial" ? 5 : exercise.equipment.includes("dumbbells") ? 1 : 2.5;
  const bump = (d: number) => setWeight(String(Math.max(0, Math.round(((Number(weight) || 0) + d) * 10) / 10)));

  const log = async () => {
    const r = Number(reps);
    const w = weight === "" ? 0 : Number(weight);
    if (!Number.isFinite(r) || r < 1 || r > 100 || !Number.isFinite(w) || w < 0) return;
    setBusy(true);
    try {
      await p.onLog({ weight_kg: displayToKg(w, units), reps: Math.round(r), rir, notes: note.trim() || null });
      setNote("");
      setShowNote(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={cn("rounded-3xl border bg-card transition-colors", active ? "border-primary" : "", done && "opacity-70")}>
      <button className="flex w-full items-center justify-between gap-3 p-4 text-left" onClick={p.onActivate}>
        <div className="flex items-center gap-3">
          <div className={cn("flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold", done ? "bg-primary text-primary-foreground" : "bg-secondary")}>
            {done ? <Check className="h-5 w-5" /> : logged.length}
          </div>
          <div>
            <div className="font-display text-2xl font-bold uppercase leading-tight">{exercise.name}</div>
            <div className="text-xs text-muted-foreground">
              {cap(exercise.primary_muscle)} · {pe.sets} × {pe.rep_low}-{pe.rep_high} · RIR {pe.rir}
            </div>
          </div>
        </div>
        <ChevronDown className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", active && "rotate-180")} />
      </button>

      {active && (
        <div className="space-y-4 px-4 pb-4">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" className="rounded-full" onClick={p.onInfo}>
              <Info className="mr-1.5 h-4 w-4" /> How to
            </Button>
            <Button size="sm" variant="secondary" className="rounded-full" onClick={p.onRest}>
              <Timer className="mr-1.5 h-4 w-4" /> Rest {Math.round((pe.rest_seconds ?? 90) / 6) / 10} min
            </Button>
            <Button size="sm" variant="secondary" className="rounded-full" disabled={!p.canSubstitute} onClick={p.onSubstitute}>
              <Repeat className="mr-1.5 h-4 w-4" /> Substitute
            </Button>
            {formDef && !done && (
              <Button size="sm" className="rounded-full font-bold" onClick={() => setFormOpen(true)}>
                <Camera className="mr-1.5 h-4 w-4" /> Form check
              </Button>
            )}
          </div>

          <div className="space-y-1.5 rounded-2xl bg-secondary p-3 text-sm">
            <div>
              <span className="text-muted-foreground">Previous: </span>
              {prev ? (
                <span className="font-medium">
                  {fmtSets(prev.sets, units)} <span className="text-xs text-muted-foreground">({prev.date})</span>
                </span>
              ) : (
                <span className="text-muted-foreground">none yet</span>
              )}
            </div>
            <div className="text-primary">
              <span className="font-bold">Target: </span>
              {suggestion.action === "establish"
                ? "find your working weight"
                : `${kgToDisplay(suggestion.weightKg, units)} ${wLabel(units)}${exercise.weight_mode === "per_hand" ? " per dumbbell" : ""} × ${suggestion.targetReps.join(", ")}`}
            </div>
            <p className="text-xs text-muted-foreground">{suggestion.message}</p>
          </div>

          {logged.length > 0 && (
            <ul className="space-y-1.5">
              {logged.map((s, i) => {
                const d = delta(s, prev?.sets[i], units);
                return (
                  <li key={s.id} className="flex items-center justify-between rounded-xl bg-background px-3 py-2">
                    <div className="flex items-center gap-3">
                      <span className="font-display text-lg font-bold text-muted-foreground">{i + 1}</span>
                      <span className="font-display text-2xl font-bold">
                        {kgToDisplay(s.weight_kg, units)} {wLabel(units)} × {s.reps}
                      </span>
                      {s.rir != null && <span className="text-xs text-muted-foreground">RIR {s.rir}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      {d && <span className={cn("text-xs font-medium", d.up === true && "text-primary", d.up === false && "text-ember", d.up === null && "text-muted-foreground")}>{d.text}</span>}
                      {!done && (
                        <button className="text-muted-foreground hover:text-destructive" onClick={() => p.onDelete(s.id)} aria-label="Delete set">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {!done && (
            <div className="space-y-3 rounded-2xl border border-dashed p-3">
              <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Set {nextNo}</div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">
                    {exercise.weight_mode === "per_hand" ? "Per dumbbell" : exercise.weight_mode === "single" ? "Dumbbell weight" : "Weight"} ({wLabel(units)})
                  </div>
                  <div className="flex items-center gap-1">
                    <Button type="button" size="icon" variant="secondary" className="h-14 w-10 shrink-0 rounded-xl" onClick={() => bump(-stepW)} aria-label="Decrease weight">
                      <Minus className="h-4 w-4" />
                    </Button>
                    <Input type="number" inputMode="decimal" value={weight} onChange={(e) => setWeight(e.target.value)} className="h-14 rounded-xl px-1 text-center font-display text-2xl font-bold" />
                    <Button type="button" size="icon" variant="secondary" className="h-14 w-10 shrink-0 rounded-xl" onClick={() => bump(stepW)} aria-label="Increase weight">
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="text-xs text-muted-foreground">Reps</div>
                  <div className="flex items-center gap-1">
                    <Button type="button" size="icon" variant="secondary" className="h-14 w-10 shrink-0 rounded-xl" onClick={() => setReps(String(Math.max(1, (Number(reps) || 1) - 1)))} aria-label="Fewer reps">
                      <Minus className="h-4 w-4" />
                    </Button>
                    <Input type="number" inputMode="numeric" value={reps} onChange={(e) => setReps(e.target.value)} className="h-14 rounded-xl px-1 text-center font-display text-2xl font-bold" />
                    <Button type="button" size="icon" variant="secondary" className="h-14 w-10 shrink-0 rounded-xl" onClick={() => setReps(String((Number(reps) || 0) + 1))} aria-label="More reps">
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
              {exercise.weight_mode === "per_hand" && Number(weight) > 0 && (
                <p className="text-xs text-muted-foreground">
                  Enter the weight of <span className="font-bold text-foreground">one</span> dumbbell. 2 × {weight} {wLabel(units)} = {Math.round(Number(weight) * 20) / 10} {wLabel(units)} total.
                </p>
              )}
              {exercise.weight_mode === "per_hand" && !(Number(weight) > 0) && <p className="text-xs text-muted-foreground">Enter the weight of one dumbbell, not both added together.</p>}
              <div className="space-y-1">
                <div className="text-xs text-muted-foreground">Reps in reserve (how many more could you have done?)</div>
                <div className="grid grid-cols-5 gap-2">
                  {[0, 1, 2, 3, 4].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRir(rir === r ? null : r)}
                      className={cn("h-11 rounded-xl border text-sm font-bold", rir === r ? "border-primary bg-primary text-primary-foreground" : "bg-secondary")}
                    >
                      {r === 4 ? "4+" : r}
                    </button>
                  ))}
                </div>
              </div>
              {showNote && <Input placeholder="Note for this set (form, pain, equipment…)" value={note} onChange={(e) => setNote(e.target.value)} className="rounded-xl" maxLength={300} />}
              <div className="flex gap-2">
                <Button type="button" variant="secondary" size="icon" className="h-14 w-14 shrink-0 rounded-xl" onClick={() => setShowNote(!showNote)} aria-label="Add note">
                  <StickyNote className="h-5 w-5" />
                </Button>
                <Button className="h-14 flex-1 rounded-xl text-lg font-bold" disabled={busy} onClick={log}>
                  {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : `Log set ${nextNo}`}
                </Button>
              </div>
            </div>
          )}

          <Button variant={done ? "outline" : "secondary"} className="w-full rounded-xl" onClick={p.onToggleDone}>
            {done ? "Reopen exercise" : logged.length < pe.sets ? `Mark exercise complete (${logged.length}/${pe.sets} sets)` : "Mark exercise complete"}
          </Button>
        </div>
      )}
      {formDef && formOpen && (
        <>
          <Dialog
            open
            onOpenChange={(o) => {
              if (o) return;
              // Never close silently while a set is being recorded.
              if (formBusy) setConfirmClose(true);
              else setFormOpen(false);
            }}
          >
            <DialogContent
              className="max-h-[92vh] overflow-y-auto rounded-3xl"
              onInteractOutside={(e) => formBusy && e.preventDefault()}
              onEscapeKeyDown={(e) => formBusy && e.preventDefault()}
            >
              <DialogHeader>
                <DialogTitle className="text-2xl font-bold uppercase">Form check · {formDef.name}</DialogTitle>
              </DialogHeader>
              <FormCoach
                def={formDef}
                workoutId={p.workoutId}
                onRunningChange={setFormBusy}
                onUseReps={(n) => {
                  setReps(String(n));
                  setFormOpen(false);
                }}
              />
            </DialogContent>
          </Dialog>
          <AlertDialog open={confirmClose} onOpenChange={setConfirmClose}>
            <AlertDialogContent className="rounded-3xl">
              <AlertDialogHeader>
                <AlertDialogTitle>Discard this set?</AlertDialogTitle>
                <AlertDialogDescription>
                  A set is being recorded. Leaving now stops the camera and throws away the reps and technique report for this set.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel className="rounded-xl">Keep recording</AlertDialogCancel>
                <AlertDialogAction
                  className="rounded-xl"
                  onClick={() => {
                    setConfirmClose(false);
                    setFormBusy(false);
                    setFormOpen(false);
                  }}
                >
                  Discard set
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </section>
  );
}
