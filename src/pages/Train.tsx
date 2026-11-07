import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { BookOpen, Camera, CheckCircle2, ChevronDown, Droplets, History, Loader2, Minus, Moon, Pencil, Play, Plus, Settings2, Trash2, Utensils } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { generateAndSaveProgram, useDailyLogs, useExercises, useFoodLogs, useProgram, useSets, useWorkouts } from "@/lib/api";
import { SPLITS, cap, hasEquipment, nutritionTargets, todayStr } from "@/lib/engine";
import { INTENSITY_LABEL, recoveryAdvice } from "@/lib/recovery";
import { nextDayIndex, startWorkout } from "@/lib/schedule";
import type { ProgramDay } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { showError, showSuccess } from "@/utils/toast";

export default function Train() {
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: program, isLoading } = useProgram();
  const { data: exercises } = useExercises();
  const { data: workouts } = useWorkouts(120);
  const { data: sets } = useSets(120);
  const { data: daily } = useDailyLogs(14);
  const { data: food } = useFoodLogs(14);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<ProgramDay | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [showProgramme, setShowProgramme] = useState(false);

  const nextIdx = program && workouts ? nextDayIndex(program, workouts) : 0;
  const inProgress = workouts?.find((w) => w.status === "in_progress");
  const today = todayStr();
  const schedule = profile?.schedule_days ?? [];
  const scheduledToday = schedule.includes(new Date().getDay());
  const doneToday = (workouts ?? []).some((w) => w.status === "completed" && w.scheduled_date === today);
  const upNext = program?.program_days[nextIdx] ?? null;

  // Recovery advice from today's logged sets, recorded sleep and water.
  const advice = (() => {
    if (!doneToday || !profile) return null;
    const todaysIds = new Set((workouts ?? []).filter((w) => w.status === "completed" && w.scheduled_date === today).map((w) => w.id));
    const log = (daily ?? []).find((l) => l.log_date === today);
    const t = nutritionTargets(profile);
    const protein = (food ?? []).filter((f) => f.logged_on === today).reduce((a, f) => a + f.protein, 0);
    return recoveryAdvice({
      sets: (sets ?? []).filter((x) => todaysIds.has(x.workout_id)),
      sleepHours: log?.sleep_hours ?? null,
      waterMl: log?.water_ml ?? 0,
      waterTargetMl: t.water,
      proteinLeftG: Math.max(0, t.protein - protein),
    });
  })();
  // Days until the next scheduled training day (1 = tomorrow). Null when no schedule is set.
  const daysUntilNext = (() => {
    for (let i = 1; i <= 7; i++) if (schedule.includes(new Date(Date.now() + i * 864e5).getDay())) return i;
    return null;
  })();

  const setCounts = useMemo(() => {
    const m = new Map<string, number>();
    (sets ?? []).forEach((s) => m.set(s.workout_id, (m.get(s.workout_id) ?? 0) + 1));
    return m;
  }, [sets]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["program"] });

  const start = async (day: ProgramDay) => {
    if (!user || !profile) return;
    setBusy(day.id);
    try {
      const id = await startWorkout(user.id, day, !profile.assessment_done);
      await qc.invalidateQueries({ queryKey: ["workouts"] });
      navigate(`/workout/${id}`);
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not start workout");
    } finally {
      setBusy(null);
    }
  };

  const regenerate = async (split?: string) => {
    if (!user || !profile || !exercises) return;
    setBusy("gen");
    try {
      const p = { ...profile, ...(split ? { split } : {}) };
      if (split) await supabase.from("profiles").update({ split }).eq("id", user.id);
      await generateAndSaveProgram(user.id, p, exercises);
      await Promise.all([refresh(), refreshProfile()]);
      showSuccess("New programme generated");
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not generate programme");
    } finally {
      setBusy(null);
    }
  };

  const changeSets = async (id: string, sets: number) => {
    if (sets < 1 || sets > 8) return;
    const { error } = await supabase.from("program_exercises").update({ sets }).eq("id", id);
    if (error) return showError(error.message);
    refresh();
  };
  const remove = async (id: string) => {
    const { error } = await supabase.from("program_exercises").delete().eq("id", id);
    if (error) return showError(error.message);
    refresh();
  };
  const addExercise = async (day: ProgramDay, exId: string) => {
    if (!user || !exercises) return;
    const ex = exercises.find((e) => e.id === exId);
    if (!ex) return;
    const { error } = await supabase.from("program_exercises").insert({
      user_id: user.id,
      program_day_id: day.id,
      exercise_id: ex.id,
      position: day.program_exercises.length,
      sets: 3,
      rep_low: ex.rep_low ?? 8,
      rep_high: ex.rep_high ?? 12,
      rir: 2,
      rest_seconds: ex.is_compound ? 150 : 90,
      rationale: "Added by you. Check it fits your weekly volume for this muscle.",
    });
    if (error) return showError(error.message);
    setAdding(null);
    refresh();
  };

  if (isLoading) return <Skeleton className="h-64 rounded-3xl" />;

  return (
    <div className="animate-fade-up space-y-6">
      <div className="flex items-end justify-between gap-3">
        <h1 className="text-5xl font-extrabold uppercase leading-none">Train</h1>
        <div className="flex gap-2">
          <Link to="/form-check" className="inline-flex items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground">
            <Camera className="h-4 w-4" /> Form coach
          </Link>
          <Link to="/library" className="inline-flex items-center gap-2 rounded-full bg-secondary px-4 py-2 text-sm font-medium hover:text-primary">
            <BookOpen className="h-4 w-4" /> Library
          </Link>
        </div>
      </div>

      {inProgress && (
        <div className="flex items-center justify-between gap-3 rounded-3xl border border-primary bg-primary/10 p-4">
          <div>
            <div className="font-display text-xl font-bold uppercase">{inProgress.name} in progress</div>
            <div className="text-sm text-muted-foreground">Started {format(parseISO(inProgress.scheduled_date), "EEE d MMM")}</div>
          </div>
          <Button className="rounded-xl font-bold" onClick={() => navigate(`/workout/${inProgress.id}`)}>
            Resume
          </Button>
        </div>
      )}

      {program && upNext && !doneToday && (
        <section className="space-y-4 rounded-3xl border border-primary/40 bg-card p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-bold uppercase tracking-widest text-primary">{inProgress ? "In progress" : scheduledToday ? "Today's workout" : "Next session"}</div>
              <h2 className="text-4xl font-extrabold uppercase leading-none">{upNext.name}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {upNext.focus} · {upNext.program_exercises.length} exercises · {upNext.program_exercises.reduce((a, p) => a + p.sets, 0)} sets
              </p>
            </div>
          </div>
          {!scheduledToday && <p className="text-sm text-muted-foreground">Today isn't a scheduled training day. You can still train if you're fresh, but recovery matters too.</p>}
          {!profile?.assessment_done && (
            <p className="rounded-2xl bg-ember/15 p-3 text-sm text-foreground">
              <span className="font-bold text-ember">Assessment phase:</span> find a weight for each exercise that lands in the rep range with about 2-3 reps in reserve. Those sets become your baseline.
            </p>
          )}
          <ul className="divide-y divide-border">
            {upNext.program_exercises.map((pe) => (
              <li key={pe.id} className="flex items-center justify-between gap-3 py-2.5">
                <div>
                  <div className="font-medium">{pe.exercises.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {cap(pe.exercises.primary_muscle)} · {pe.rep_low}-{pe.rep_high} reps · RIR {pe.rir}
                  </div>
                </div>
                <span className="font-display text-xl font-bold text-primary">{pe.sets} sets</span>
              </li>
            ))}
          </ul>
          <Button
            className="h-14 w-full rounded-2xl text-lg font-bold"
            disabled={busy === upNext.id || upNext.program_exercises.length === 0}
            onClick={() => (inProgress ? navigate(`/workout/${inProgress.id}`) : start(upNext))}
          >
            {busy === upNext.id ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Play className="mr-2 h-5 w-5" />}
            {inProgress ? "Resume workout" : "Start workout"}
          </Button>
        </section>
      )}

      {program && doneToday && (
        <section className="space-y-3 rounded-3xl border border-primary/40 bg-card p-5">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-9 w-9 shrink-0 text-primary" />
            <h2 className="text-3xl font-extrabold uppercase leading-none">You are done with today's workout</h2>
          </div>
          {upNext && (
            <div className="rounded-2xl bg-secondary p-4 text-sm">
              <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">What to expect next</div>
              <p className="mt-1">
                {daysUntilNext === 1 || daysUntilNext === null ? "Tomorrow: " : `Tomorrow is a rest day. Next up on ${format(new Date(Date.now() + (daysUntilNext ?? 1) * 864e5), "EEEE")}: `}
                <span className="font-bold">{upNext.name}</span> ({upNext.focus}), {upNext.program_exercises.length} exercises and {upNext.program_exercises.reduce((a, p) => a + p.sets, 0)} sets.
              </p>
            </div>
          )}
          {advice && (
            <div className="space-y-2 rounded-2xl bg-secondary p-4 text-sm">
              <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Recovery tonight · {INTENSITY_LABEL[advice.intensity]} session</div>
              {advice.lines.map((l) => {
                const Icon = l.icon === "sleep" ? Moon : l.icon === "water" ? Droplets : Utensils;
                return (
                  <p key={l.icon} className="flex gap-2">
                    <Icon className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                    <span>{l.text}</span>
                  </p>
                );
              })}
              <p className="text-xs text-muted-foreground">Intensity is estimated from your logged sets (how many, and how close to failure). Sleep and water minimums are general guidelines, not medical advice.</p>
            </div>
          )}
        </section>
      )}

      {!program && (
        <div className="space-y-4 rounded-3xl border bg-card p-6 text-center">
          <p className="text-muted-foreground">No active programme yet.</p>
          <Button className="h-12 rounded-xl font-bold" disabled={busy === "gen"} onClick={() => regenerate()}>
            {busy === "gen" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Generate my programme
          </Button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Button variant={showHistory ? "default" : "secondary"} className="h-12 rounded-2xl font-bold" onClick={() => setShowHistory(!showHistory)}>
          <History className="mr-2 h-4 w-4" /> {showHistory ? "Hide history" : "History"}
        </Button>
        {program && (
          <Button variant={showProgramme ? "default" : "secondary"} className="h-12 rounded-2xl font-bold" onClick={() => setShowProgramme(!showProgramme)}>
            <Settings2 className="mr-2 h-4 w-4" /> {showProgramme ? "Hide programme" : "Programme"}
          </Button>
        )}
      </div>

      {program && showProgramme && (
        <>
          <section className="space-y-3 rounded-3xl border bg-card p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-3xl font-bold uppercase">{program.name}</h2>
              <div className="flex items-center gap-2">
                <Select value={program.split} onValueChange={(v) => regenerate(v)} disabled={busy === "gen"}>
                  <SelectTrigger className="h-10 w-44 rounded-xl">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.entries(SPLITS).map(([k, s]) => (
                      <SelectItem key={k} value={k}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant={editing ? "default" : "secondary"} size="icon" className="rounded-xl" onClick={() => setEditing(!editing)} aria-label="Edit programme">
                  <Pencil className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">{program.rationale}</p>
            {!profile?.assessment_done && (
              <p className="rounded-2xl bg-ember/15 p-3 text-sm text-foreground">
                <span className="font-bold text-ember">Assessment phase:</span> I don't know your strength yet. In your first sessions, find a weight for each exercise that lands in the rep range with about 2-3 reps in reserve. Those sets become your baseline.
              </p>
            )}
          </section>

          <div className="space-y-4">
            {program.program_days.map((d) => (
              <section key={d.id} className={`rounded-3xl border bg-card p-5 ${d.day_index === nextIdx ? "border-primary" : ""}`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-3xl font-bold uppercase leading-none">{d.name}</h3>
                      {d.day_index === nextIdx && <span className="rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">NEXT</span>}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{d.focus}</p>
                  </div>
                  <Button className="rounded-xl font-bold" disabled={busy === d.id || d.program_exercises.length === 0} onClick={() => start(d)}>
                    {busy === d.id ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Play className="mr-2 h-4 w-4" />}
                    Start
                  </Button>
                </div>
                <ul className="mt-4 divide-y divide-border">
                  {d.program_exercises.map((pe) => (
                    <li key={pe.id} className="py-2.5">
                      <Collapsible>
                        <div className="flex items-center justify-between gap-2">
                          <CollapsibleTrigger className="group flex flex-1 items-center gap-2 text-left">
                            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                            <div>
                              <div className="font-medium">{pe.exercises.name}</div>
                              <div className="text-xs text-muted-foreground">
                                {cap(pe.exercises.primary_muscle)} · {pe.rep_low}-{pe.rep_high} reps · RIR {pe.rir} · rest {Math.round((pe.rest_seconds ?? 90) / 30) / 2} min
                              </div>
                            </div>
                          </CollapsibleTrigger>
                          {editing ? (
                            <div className="flex items-center gap-1">
                              <Button size="icon" variant="secondary" className="h-8 w-8 rounded-full" onClick={() => changeSets(pe.id, pe.sets - 1)} aria-label="Fewer sets">
                                <Minus className="h-3.5 w-3.5" />
                              </Button>
                              <span className="w-8 text-center font-display text-xl font-bold">{pe.sets}</span>
                              <Button size="icon" variant="secondary" className="h-8 w-8 rounded-full" onClick={() => changeSets(pe.id, pe.sets + 1)} aria-label="More sets">
                                <Plus className="h-3.5 w-3.5" />
                              </Button>
                              <Button size="icon" variant="ghost" className="h-8 w-8 rounded-full text-destructive" onClick={() => remove(pe.id)} aria-label="Remove exercise">
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          ) : (
                            <span className="font-display text-xl font-bold text-primary">{pe.sets} sets</span>
                          )}
                        </div>
                        <CollapsibleContent className="mt-2 pl-6 text-sm leading-relaxed text-muted-foreground">
                          <span className="font-medium text-foreground">Why: </span>
                          {pe.rationale}
                        </CollapsibleContent>
                      </Collapsible>
                    </li>
                  ))}
                </ul>
                {editing && (
                  <Button variant="outline" className="mt-3 w-full rounded-xl" onClick={() => setAdding(d)}>
                    <Plus className="mr-2 h-4 w-4" /> Add exercise
                  </Button>
                )}
              </section>
            ))}
          </div>
        </>
      )}

      {showHistory && (
        <section className="space-y-3">
          <h2 className="text-3xl font-bold uppercase">History</h2>
        {(workouts ?? []).filter((w) => w.status === "completed").length === 0 ? (
          <p className="rounded-2xl border p-5 text-sm text-muted-foreground">No completed workouts yet. Your first session starts the record.</p>
        ) : (
          <ul className="space-y-2">
            {(workouts ?? [])
              .filter((w) => w.status === "completed")
              .slice(0, 12)
              .map((w) => (
                <li key={w.id}>
                  <Link to={`/workout/${w.id}`} className="flex items-center justify-between rounded-2xl border bg-card p-4 hover:border-primary">
                    <div>
                      <div className="font-display text-xl font-bold uppercase">{w.name}</div>
                      <div className="text-xs text-muted-foreground">{format(parseISO(w.scheduled_date), "EEE d MMM yyyy")}</div>
                    </div>
                    <div className="text-sm text-muted-foreground">{setCounts.get(w.id) ?? 0} sets</div>
                  </Link>
                </li>
              ))}
          </ul>
        )}
        </section>
      )}

      <Dialog open={!!adding} onOpenChange={(o) => !o && setAdding(null)}>
        <DialogContent className="max-h-[80vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-2xl font-bold uppercase">Add to {adding?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2">
            {(exercises ?? [])
              .filter((e) => hasEquipment(e, profile?.equipment ?? []))
              .filter((e) => !adding?.program_exercises.some((p) => p.exercise_id === e.id))
              .map((e) => (
                <button key={e.id} className="flex w-full items-center justify-between rounded-2xl border p-3 text-left hover:border-primary" onClick={() => adding && addExercise(adding, e.id)}>
                  <span className="font-medium">{e.name}</span>
                  <span className="text-xs text-muted-foreground">{cap(e.primary_muscle)}</span>
                </button>
              ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
