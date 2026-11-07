import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { ArrowLeft, Loader2, Timer, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useExercises, useSets, useWorkouts } from "@/lib/api";
import { cap, groupSessions, hasEquipment, suggestNext } from "@/lib/engine";
import { fmtWeight, kgToDisplay, wLabel } from "@/lib/units";
import type { Exercise, ProgramDay, SetRow, Workout as WorkoutT } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ExerciseCard from "@/components/workout/ExerciseCard";
import ExerciseDetail from "@/components/ExerciseDetail";
import VoiceCoachPanel from "@/components/workout/VoiceCoachPanel";
import { useVoiceCoach } from "@/hooks/useVoiceCoach";
import type { ProgramExercise } from "@/lib/types";
import { showError, showSuccess } from "@/utils/toast";

const loadLocal = <T,>(key: string, fallback: T): T => {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};

export default function Workout() {
  const { id } = useParams();
  const { user, profile, refreshProfile } = useAuth();
  const units = profile?.units ?? "metric";
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: allEx } = useExercises();
  const { data: hist } = useSets(120);
  const { data: workouts } = useWorkouts(120);

  const wq = useQuery({
    queryKey: ["workout", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from("workouts").select("*").eq("id", id!).maybeSingle();
      if (error) throw new Error(error.message);
      return data as WorkoutT | null;
    },
  });
  const workout = wq.data;

  const dayq = useQuery({
    queryKey: ["day", workout?.program_day_id],
    enabled: !!workout?.program_day_id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("program_days")
        .select("*, program_exercises(*, exercises(*))")
        .eq("id", workout!.program_day_id!)
        .single();
      if (error) throw new Error(error.message);
      const d = data as ProgramDay;
      d.program_exercises.sort((a, b) => a.position - b.position);
      return d;
    },
  });

  const setsq = useQuery({
    queryKey: ["wsets", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase.from("workout_sets").select("*").eq("workout_id", id!).order("created_at");
      if (error) throw new Error(error.message);
      return data as SetRow[];
    },
  });

  const [subs, setSubs] = useState<Record<string, string>>(() => loadLocal(`subs:${id}`, {}));
  const [done, setDone] = useState<Record<string, boolean>>(() => loadLocal(`done:${id}`, {}));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [info, setInfo] = useState<Exercise | null>(null);
  const [subFor, setSubFor] = useState<string | null>(null);
  const [notes, setNotes] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [summary, setSummary] = useState<{ volume: number; sets: number; prevVolume: number | null } | null>(null);
  const [rest, setRest] = useState<{ end: number } | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => localStorage.setItem(`subs:${id}`, JSON.stringify(subs)), [subs, id]);
  useEffect(() => localStorage.setItem(`done:${id}`, JSON.stringify(done)), [done, id]);
  useEffect(() => {
    if (!rest) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [rest]);
  const remaining = rest ? Math.max(0, Math.ceil((rest.end - now) / 1000)) : 0;

  // Voice coach: events are emitted from handlers and timer transitions (never from plain renders).
  const voice = useVoiceCoach();
  const emitVoice = voice.emit;
  const prevRemaining = useRef(0);
  useEffect(() => {
    if (rest && remaining === 0) {
      navigator.vibrate?.([200, 100, 200]);
      emitVoice({ type: "rest_completed", key: `rest_completed:${rest.end}` });
    }
  }, [rest, remaining, emitVoice]);
  useEffect(() => {
    // Warn once as the countdown crosses 15 s; rests that start at 15 s or less are not warned.
    if (rest && prevRemaining.current > 15 && remaining <= 15 && remaining > 0)
      emitVoice({ type: "rest_warning", key: `rest_warning:${rest.end}`, secondsRemaining: remaining });
    prevRemaining.current = rest ? remaining : 0;
  }, [rest, remaining, emitVoice]);

  const startRest = (seconds: number) => {
    const end = Date.now() + seconds * 1000;
    setRest({ end });
    setNow(Date.now());
    emitVoice({ type: "rest_started", key: `rest_started:${end}`, seconds });
  };

  const pes: ProgramExercise[] = workout?.plan_override
    ? workout.plan_override.flatMap((it) => {
        const exercises = allEx?.find((e) => e.id === it.exercise_id);
        return exercises ? [{ ...it, program_day_id: workout.program_day_id ?? "", exercises }] : [];
      })
    : dayq.data?.program_exercises ?? [];
  const resolved = (peId: string, def: Exercise) => (subs[peId] ? allEx?.find((e) => e.id === subs[peId]) ?? def : def);
  const mySets = setsq.data ?? [];

  useEffect(() => {
    if (activeId === null && pes.length) {
      setActiveId((pes.find((p) => !done[p.id]) ?? pes[0]).id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pes.length]);

  const history = useMemo(() => groupSessions((hist ?? []).filter((s) => s.workout_id !== id)), [hist, id]);
  const prevFor = (exId: string) => {
    const ss = history.get(exId) ?? [];
    return ss.length ? ss[ss.length - 1] : null;
  };

  const invalidate = () =>
    Promise.all([qc.invalidateQueries({ queryKey: ["wsets", id] }), qc.invalidateQueries({ queryKey: ["sets"] })]);

  const logSet = async (ex: Exercise, pe: { rest_seconds: number | null; sets: number }, v: { weight_kg: number; reps: number; rir: number | null; notes: string | null }) => {
    if (!user || !id) return;
    const n = mySets.filter((s) => s.exercise_id === ex.id).reduce((m, s) => Math.max(m, s.set_number), 0) + 1;
    const { error } = await supabase.from("workout_sets").insert({ user_id: user.id, workout_id: id, exercise_id: ex.id, set_number: n, ...v });
    if (error) return showError(error.message);
    await invalidate();
    // Announce only what was actually saved.
    emitVoice({
      type: "set_logged",
      key: `set_logged:${id}:${ex.id}:${n}`,
      exerciseName: ex.name,
      setNumber: n,
      setsPrescribed: pe.sets,
      weightKg: v.weight_kg,
      reps: v.reps,
      units,
    });
    startRest(pe.rest_seconds ?? 90);
  };

  const deleteSet = async (setId: string) => {
    const { error } = await supabase.from("workout_sets").delete().eq("id", setId);
    if (error) return showError(error.message);
    invalidate();
  };

  const finish = async () => {
    if (!user || !workout) return;
    const untouched = pes.filter((p) => mySets.filter((s) => s.exercise_id === resolved(p.id, p.exercises).id).length === 0).length;
    if (mySets.length === 0) return showError("Log at least one set before finishing, or discard the workout.");
    if (untouched > 0 && !window.confirm(`${untouched} exercise(s) have no sets logged. Finish anyway?`)) return;
    setFinishing(true);
    try {
      const { error } = await supabase
        .from("workouts")
        .update({ status: "completed", completed_at: new Date().toISOString(), notes: notes ?? workout.notes })
        .eq("id", workout.id);
      if (error) throw error;
      if (profile && !profile.assessment_done) {
        await supabase.from("profiles").update({ assessment_done: true }).eq("id", user.id);
        await refreshProfile();
      }
      const load = (s: SetRow) => s.weight_kg * s.reps * (exById.get(s.exercise_id)?.weight_mode === "per_hand" ? 2 : 1);
      const volume = mySets.reduce((a, s) => a + load(s), 0);
      const prevW = (workouts ?? [])
        .filter((w) => w.id !== workout.id && w.status === "completed" && !w.adjustment && !workout.adjustment && w.program_day_id === workout.program_day_id)
        .sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date))[0];
      const prevVolume = prevW
        ? (hist ?? []).filter((s) => s.workout_id === prevW.id).reduce((a, s) => a + load(s), 0)
        : null;
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["workouts"] }),
        qc.invalidateQueries({ queryKey: ["workout", id] }),
        qc.invalidateQueries({ queryKey: ["sets"] }),
      ]);
      emitVoice({ type: "workout_completed", key: `workout_completed:${workout.id}`, workoutName: workout.name, setsLogged: mySets.length });
      setSummary({ volume, sets: mySets.length, prevVolume });
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not finish workout");
    } finally {
      setFinishing(false);
    }
  };

  const discard = async () => {
    if (!workout || !window.confirm("Discard this workout and all its logged sets?")) return;
    const { error } = await supabase.from("workouts").delete().eq("id", workout.id);
    if (error) return showError(error.message);
    emitVoice({ type: "workout_abandoned", key: `workout_abandoned:${workout.id}` });
    await qc.invalidateQueries({ queryKey: ["workouts"] });
    await qc.invalidateQueries({ queryKey: ["sets"] });
    navigate("/train");
  };

  if (wq.isLoading || dayq.isLoading || setsq.isLoading || !allEx) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-4">
        <Skeleton className="h-20 rounded-3xl" />
        <Skeleton className="h-64 rounded-3xl" />
      </div>
    );
  }
  if (!workout) {
    return (
      <div className="mx-auto max-w-2xl p-6 text-center">
        <p className="text-muted-foreground">Workout not found.</p>
        <Link to="/train" className="text-primary">
          Back to Train
        </Link>
      </div>
    );
  }

  const readOnly = workout.status !== "in_progress";
  const exById = new Map(allEx.map((e) => [e.id, e]));
  const loggedGroups = new Map<string, SetRow[]>();
  mySets.forEach((s) => loggedGroups.set(s.exercise_id, [...(loggedGroups.get(s.exercise_id) ?? []), s]));

  const announceExercise = (pe: ProgramExercise) => {
    const ex = resolved(pe.id, pe.exercises);
    const s = suggestNext(prevFor(ex.id)?.sets ?? [], pe.rep_low, pe.rep_high, pe.sets, units, ex.equipment.includes("dumbbells"));
    emitVoice({
      type: "exercise_changed",
      key: `exercise_changed:${pe.id}:${Date.now()}`,
      exerciseId: ex.id,
      exerciseName: ex.name,
      sets: pe.sets,
      repLow: pe.rep_low,
      repHigh: pe.rep_high,
      rir: pe.rir ?? null,
      setsLogged: (loggedGroups.get(ex.id) ?? []).length,
      suggestedWeightKg: s.action === "establish" || !s.weightKg ? null : s.weightKg,
      establishWeight: s.action === "establish",
      units,
    });
  };
  const startVoice = () => {
    emitVoice({
      type: "workout_started",
      key: `workout_started:${workout.id}`,
      workoutName: workout.name,
      exerciseCount: pes.length,
      isAssessment: !!workout.is_assessment,
    });
    const first = pes.find((p) => p.id === activeId) ?? pes.find((p) => !done[p.id]) ?? pes[0];
    if (first) announceExercise(first);
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4 px-4 pb-40 pt-4">
      <div className="flex items-center justify-between gap-3">
        <button
          onClick={() => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/train"))}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <span className="text-xs uppercase tracking-widest text-muted-foreground">{format(parseISO(workout.scheduled_date), "EEE d MMM")}</span>
      </div>
      <div>
        <h1 className="text-5xl font-extrabold uppercase leading-none">{workout.name}</h1>
        {workout.adjustment && (
          <p className="mt-2 rounded-2xl bg-secondary p-3 text-sm">
            <span className="font-bold text-primary">{workout.adjustment} session:</span> adjusted to fit your day. It still counts.
          </p>
        )}
        {workout.is_assessment && !readOnly && (
          <p className="mt-2 rounded-2xl bg-ember/15 p-3 text-sm">
            <span className="font-bold text-ember">Baseline session:</span> choose weights that land in the rep range with 2-3 reps in reserve. Don't ego-lift. This is the data I'll build on.
          </p>
        )}
      </div>

      {!readOnly && <VoiceCoachPanel voice={voice} onStart={startVoice} />}

      {readOnly ? (
        <div className="space-y-3">
          {[...loggedGroups.entries()].map(([exId, ss]) => (
            <div key={exId} className="rounded-2xl border bg-card p-4">
              <div className="font-display text-2xl font-bold uppercase">{exById.get(exId)?.name}</div>
              <div className="mt-1 text-sm text-muted-foreground">{exById.get(exId)?.weight_mode === "per_hand" ? "Per dumbbell: " : ""}{ss.map((s) => `${kgToDisplay(s.weight_kg, units)}${wLabel(units)} × ${s.reps}${s.rir != null ? ` (RIR ${s.rir})` : ""}`).join("  ·  ")}</div>
            </div>
          ))}
          {loggedGroups.size === 0 && <p className="text-muted-foreground">No sets were logged.</p>}
          {workout.notes && <p className="rounded-2xl bg-secondary p-4 text-sm">{workout.notes}</p>}
        </div>
      ) : (
        <>
          {pes.length === 0 && <p className="rounded-2xl border p-5 text-muted-foreground">This session has no exercises in its programme day.</p>}
          {pes.map((pe) => {
            const ex = resolved(pe.id, pe.exercises);
            const logged = loggedGroups.get(ex.id) ?? [];
            const prev = prevFor(ex.id);
            const suggestion = suggestNext(prev?.sets ?? [], pe.rep_low, pe.rep_high, pe.sets, units, ex.equipment.includes("dumbbells"));
            return (
              <ExerciseCard
                key={pe.id}
                workoutId={workout.id}
                pe={pe}
                exercise={ex}
                logged={logged}
                prev={prev}
                suggestion={suggestion}
                units={units}
                active={activeId === pe.id}
                done={!!done[pe.id]}
                canSubstitute={logged.length === 0}
                onActivate={() => {
                  const opening = activeId !== pe.id;
                  setActiveId(opening ? pe.id : null);
                  if (opening) announceExercise(pe);
                }}
                onLog={(v) => logSet(ex, pe, v)}
                onDelete={deleteSet}
                onInfo={() => setInfo(ex)}
                onSubstitute={() => setSubFor(pe.id)}
                onToggleDone={() => {
                  const nowDone = !done[pe.id];
                  setDone({ ...done, [pe.id]: nowDone });
                  if (nowDone) {
                    const next = pes.find((p) => p.id !== pe.id && !done[p.id]);
                    setActiveId((next ?? pe).id);
                    if (next) announceExercise(next);
                  }
                }}
                onRest={() => startRest(pe.rest_seconds ?? 90)}
              />
            );
          })}

          <div className="space-y-2">
            <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Session notes</div>
            <Textarea className="rounded-2xl" rows={3} placeholder="How did it feel? Any pain, equipment issues, sleep…" value={notes ?? workout.notes ?? ""} onChange={(e) => setNotes(e.target.value)} maxLength={1000} />
          </div>

          <Button className="h-14 w-full rounded-2xl text-lg font-bold" disabled={finishing} onClick={finish}>
            {finishing && <Loader2 className="mr-2 h-5 w-5 animate-spin" />}
            Finish workout
          </Button>
          <Button variant="ghost" className="w-full text-muted-foreground" onClick={discard}>
            Discard workout
          </Button>
        </>
      )}

      {rest && !readOnly && (
        <div className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-2xl items-center justify-between rounded-2xl border border-primary bg-card p-3 shadow-xl">
          <div className="flex items-center gap-3">
            <Timer className="h-6 w-6 text-primary" />
            <div>
              <div className="font-display text-4xl font-extrabold leading-none tabular-nums">
                {remaining === 0 ? "GO" : `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, "0")}`}
              </div>
              <div className="text-xs text-muted-foreground">{remaining === 0 ? "Rest over. Next set." : "Resting"}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" className="rounded-xl" onClick={() => setRest({ end: Math.max(rest.end, Date.now()) + 15000 })}>
              +15s
            </Button>
            <Button size="icon" variant="outline" className="rounded-xl" onClick={() => setRest(null)} aria-label="Stop timer">
              <X className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}

      <ExerciseDetail exercise={info} onClose={() => setInfo(null)} />

      <Dialog open={!!subFor} onOpenChange={(o) => !o && setSubFor(null)}>
        <DialogContent className="max-h-[80vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold uppercase">Substitute exercise</DialogTitle>
          </DialogHeader>
          {(() => {
            const pe = pes.find((p) => p.id === subFor);
            if (!pe) return null;
            const cur = resolved(pe.id, pe.exercises);
            const options = allEx.filter((e) => e.id !== cur.id && e.primary_muscle === cur.primary_muscle && hasEquipment(e, profile?.equipment ?? []));
            return (
              <div className="space-y-2">
                <p className="text-sm text-muted-foreground">Same muscle ({cap(cur.primary_muscle)}), equipment you own. Suggested: {cur.substitutions ?? "n/a"}.</p>
                {pe.exercise_id !== cur.id && (
                  <Button variant="outline" className="w-full rounded-xl" onClick={() => { const n = { ...subs }; delete n[pe.id]; setSubs(n); setSubFor(null); }}>
                    Restore {pe.exercises.name}
                  </Button>
                )}
                {options.length === 0 && <p className="text-sm text-muted-foreground">No other exercise matches your equipment.</p>}
                {options.map((e) => (
                  <button key={e.id} className="flex w-full items-center justify-between rounded-2xl border p-3 text-left hover:border-primary" onClick={() => { setSubs({ ...subs, [pe.id]: e.id }); setSubFor(null); showSuccess(`Swapped to ${e.name}`); }}>
                    <span className="font-medium">{e.name}</span>
                    <span className="text-xs text-muted-foreground">{e.equipment.replace(/_/g, " ").replace(/,/g, " + ")}</span>
                  </button>
                ))}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={!!summary} onOpenChange={() => navigate("/")}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-4xl font-extrabold uppercase">Session logged</DialogTitle>
          </DialogHeader>
          {summary && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-2xl bg-secondary p-4">
                  <div className="text-xs uppercase text-muted-foreground">Working sets</div>
                  <div className="font-display text-4xl font-bold">{summary.sets}</div>
                </div>
                <div className="rounded-2xl bg-secondary p-4">
                  <div className="text-xs uppercase text-muted-foreground">Total volume</div>
                  <div className="font-display text-4xl font-bold">{fmtWeight(summary.volume, units)}</div>
                </div>
              </div>
              <p className="text-sm text-muted-foreground">
                {summary.prevVolume == null
                  ? "First time doing this session, so this is your baseline."
                  : summary.volume >= summary.prevVolume
                    ? `Up ${Math.round(((summary.volume - summary.prevVolume) / Math.max(summary.prevVolume, 1)) * 100)}% on the last ${workout.name} session. That's the direction.`
                    : `Down ${Math.round(((summary.prevVolume - summary.volume) / Math.max(summary.prevVolume, 1)) * 100)}% vs the last ${workout.name}. Fine if intentional; if not, check sleep, food and effort.`}
              </p>
              <Button className="h-12 w-full rounded-xl font-bold" onClick={() => navigate("/")}>
                Back to home
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
