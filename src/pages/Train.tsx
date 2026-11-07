import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, format, parseISO } from "date-fns";
import { BedDouble, BookOpen, Camera, CheckCircle2, CalendarClock, Droplets, History, Loader2, Moon, Play, Utensils, Wrench } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { generateAndSaveProgram, useDailyLogs, useExercises, useFoodLogs, useMissed, useProgram, useSets, useWorkouts } from "@/lib/api";
import { cap, nutritionTargets, readiness, todayStr } from "@/lib/engine";
import { daysUntilNext as calcDaysUntilNext, planFor } from "@/lib/flex";
import { INTENSITY_LABEL, recoveryAdvice } from "@/lib/recovery";
import { nextDayIndex, startWorkout, type WorkoutAdjustment } from "@/lib/schedule";
import type { AdaptMode } from "@/lib/adapt";
import type { ProgramDay } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import AdjustDialog from "@/components/train/AdjustDialog";
import MissedDialog from "@/components/MissedDialog";
import { showError, showSuccess } from "@/utils/toast";

const sessionLine = (d: ProgramDay) => `${d.focus} · ${d.program_exercises.length} exercises · ${d.program_exercises.reduce((a, p) => a + p.sets, 0)} sets`;

export default function Train() {
  const { user, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: program, isLoading } = useProgram();
  const { data: exercises } = useExercises();
  const { data: workouts } = useWorkouts(120);
  const { data: missed } = useMissed();
  const { data: sets } = useSets(120);
  const { data: daily } = useDailyLogs(14);
  const { data: food } = useFoodLogs(14);
  const [busy, setBusy] = useState<string | null>(null);
  const [adjust, setAdjust] = useState<{ mode: AdaptMode | null } | null>(null);
  const [cantTrain, setCantTrain] = useState(false);
  const [params, setParams] = useSearchParams();
  // Kept in the URL so coming back from a past workout reopens the list.
  const showHistory = params.get("history") === "1";
  const setShowHistory = (open: boolean) =>
    setParams((p) => {
      const n = new URLSearchParams(p);
      if (open) n.set("history", "1");
      else n.delete("history");
      return n;
    }, { replace: true });

  // The coach can suggest an adjustment in chat; it only opens the preview here, nothing changes until confirmed.
  useEffect(() => {
    const m = params.get("adjust");
    if (!m) return;
    if (["express", "light", "injury", "travel", "reentry"].includes(m)) setAdjust({ mode: m as AdaptMode });
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.delete("adjust");
      return n;
    }, { replace: true });
  }, [params, setParams]);

  const inProgress = workouts?.find((w) => w.status === "in_progress");
  const today = todayStr();
  const plan = planFor(new Date(), workouts ?? [], missed ?? [], profile?.days_per_week);
  const upNext = program && workouts ? program.program_days[nextDayIndex(program, workouts)] ?? null : null;
  const doneToday = plan.status === "done";
  const todayLog = (daily ?? []).find((l) => l.log_date === today);
  const ready = readiness(todayLog);
  const tired = !doneToday && ((todayLog?.sleep_hours != null && todayLog.sleep_hours < 6) || (ready != null && ready < 50));
  const untilNext = calcDaysUntilNext(workouts ?? [], missed ?? [], profile?.days_per_week);

  const advice = (() => {
    if (!doneToday || !profile) return null;
    const todaysIds = new Set((workouts ?? []).filter((w) => w.status === "completed" && w.scheduled_date === today).map((w) => w.id));
    const t = nutritionTargets(profile);
    const protein = (food ?? []).filter((f) => f.logged_on === today).reduce((a, f) => a + f.protein, 0);
    return recoveryAdvice({
      sets: (sets ?? []).filter((x) => todaysIds.has(x.workout_id)),
      sleepHours: todayLog?.sleep_hours ?? null,
      waterMl: todayLog?.water_ml ?? 0,
      waterTargetMl: t.water,
      proteinLeftG: Math.max(0, t.protein - protein),
    });
  })();

  const setCounts = useMemo(() => {
    const m = new Map<string, number>();
    (sets ?? []).forEach((s) => m.set(s.workout_id, (m.get(s.workout_id) ?? 0) + 1));
    return m;
  }, [sets]);

  const start = async (day: ProgramDay, adjustment?: WorkoutAdjustment) => {
    if (!user || !profile) return;
    setBusy(day.id);
    try {
      const id = await startWorkout(user.id, day, !profile.assessment_done, adjustment);
      await qc.invalidateQueries({ queryKey: ["workouts"] });
      navigate(`/workout/${id}`);
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not start workout");
    } finally {
      setBusy(null);
    }
  };

  const generate = async () => {
    if (!user || !profile || !exercises) return;
    setBusy("gen");
    try {
      await generateAndSaveProgram(user.id, profile, exercises);
      await Promise.all([qc.invalidateQueries({ queryKey: ["program"] }), refreshProfile()]);
      showSuccess("Your training plan is ready");
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not build your plan");
    } finally {
      setBusy(null);
    }
  };

  const heading =
    plan.status === "rest" ? "Rest day" : plan.status === "postponed" ? "Moved to tomorrow" : inProgress ? "In progress" : plan.catchingUp ? "Catching up" : "Today's workout";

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

      {isLoading && <Skeleton className="h-64 rounded-3xl" />}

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

      {plan.comeback !== "none" && !doneToday && !inProgress && (
        <div className="space-y-2 rounded-3xl border border-ember/50 bg-ember/10 p-4 text-sm">
          <div className="font-bold">Welcome back. It's been {plan.daysSinceLast} days.</div>
          <p className="text-muted-foreground">Jumping straight into your old volume is how people get hurt or burn out. Start with an easier session and build back over a week or two.</p>
          <Button size="sm" className="rounded-xl font-bold" onClick={() => setAdjust({ mode: "reentry" })}>
            Ease me back in
          </Button>
        </div>
      )}

      {tired && plan.comeback === "none" && !inProgress && (
        <div className="space-y-2 rounded-3xl border border-ember/50 bg-ember/10 p-4 text-sm">
          <div className="font-bold">{todayLog?.sleep_hours != null && todayLog.sleep_hours < 6 ? `Only ${todayLog.sleep_hours} h of sleep logged.` : "Your readiness is low today."}</div>
          <p className="text-muted-foreground">You can still train, but a lighter session is the smarter call. Same exercises, a little less volume and a rep or two in reserve.</p>
          <Button size="sm" className="rounded-xl font-bold" onClick={() => setAdjust({ mode: "light" })}>
            Make it lighter
          </Button>
        </div>
      )}

      {program && upNext && !doneToday && (
        <section className="space-y-4 rounded-3xl border border-primary/40 bg-card p-5">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-primary">{heading}</div>
            <h2 className="text-4xl font-extrabold uppercase leading-none">{plan.status === "rest" ? "Recover today" : upNext.name}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {plan.status === "rest"
                ? `You trained yesterday and you're on track for the week. Next up: ${upNext.name}.`
                : plan.status === "postponed"
                  ? `You said today didn't work. ${upNext.name} is first in line tomorrow, or you can go now if things changed.`
                  : sessionLine(upNext)}
            </p>
          </div>
          {plan.catchingUp && plan.status === "due" && <p className="text-sm text-muted-foreground">You're behind your weekly target, so I'm scheduling this a day early. Keep the effort honest.</p>}
          {!profile?.assessment_done && plan.status === "due" && (
            <p className="rounded-2xl bg-ember/15 p-3 text-sm text-foreground">
              <span className="font-bold text-ember">Assessment phase:</span> find a weight for each exercise that lands in the rep range with about 2-3 reps in reserve. Those sets become your baseline.
            </p>
          )}
          {plan.status === "rest" && (
            <div className="flex items-center gap-3 rounded-2xl bg-secondary p-4 text-sm">
              <BedDouble className="h-6 w-6 shrink-0 text-primary" />
              <span>Muscles grow while you rest. Sleep well, eat enough protein and drink water.</span>
            </div>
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
          {inProgress ? (
            <Button className="h-14 w-full rounded-2xl text-lg font-bold" onClick={() => navigate(`/workout/${inProgress.id}`)}>
              <Play className="mr-2 h-5 w-5" /> Resume workout
            </Button>
          ) : (
            <>
              <Button
                variant={plan.status === "rest" || plan.status === "postponed" ? "secondary" : "default"}
                className="h-14 w-full rounded-2xl text-lg font-bold"
                disabled={busy === upNext.id || upNext.program_exercises.length === 0}
                onClick={() => start(upNext)}
              >
                {busy === upNext.id ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Play className="mr-2 h-5 w-5" />}
                {plan.status === "rest" ? "Train anyway" : plan.status === "postponed" ? "Train now instead" : "Start workout"}
              </Button>
              <div className="grid grid-cols-2 gap-3">
                <Button variant="secondary" className="h-12 rounded-2xl font-bold" onClick={() => setAdjust({ mode: null })}>
                  <Wrench className="mr-2 h-4 w-4" /> Something came up
                </Button>
                <Button variant="secondary" className="h-12 rounded-2xl font-bold" disabled={plan.status === "postponed"} onClick={() => setCantTrain(true)}>
                  <CalendarClock className="mr-2 h-4 w-4" /> Can't today
                </Button>
              </div>
            </>
          )}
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
                {untilNext === 1 ? "Tomorrow: " : `Tomorrow is a rest day. Next up on ${format(addDays(new Date(), untilNext), "EEEE")}: `}
                <span className="font-bold">{upNext.name}</span> ({upNext.focus}), {upNext.program_exercises.length} exercises and {upNext.program_exercises.reduce((a, p) => a + p.sets, 0)} sets. If life gets in the way, tell me and I'll move it.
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

      {!isLoading && !program && (
        <div className="space-y-4 rounded-3xl border bg-card p-6 text-center">
          <p className="text-muted-foreground">Let me build your training plan from your profile.</p>
          <Button className="h-12 rounded-xl font-bold" disabled={busy === "gen"} onClick={generate}>
            {busy === "gen" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Build my plan
          </Button>
        </div>
      )}

      <Button variant={showHistory ? "default" : "secondary"} className="h-12 w-full rounded-2xl font-bold" onClick={() => setShowHistory(!showHistory)}>
        <History className="mr-2 h-4 w-4" /> {showHistory ? "Hide history" : "History"}
      </Button>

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

      <AdjustDialog
        open={!!adjust}
        onClose={() => setAdjust(null)}
        day={upNext}
        exercises={exercises ?? []}
        daysAway={plan.daysSinceLast}
        initialMode={adjust?.mode}
        busy={!!busy}
        onConfirm={(s) => upNext && start(upNext, { label: s.label, items: s.items.map(({ name: _n, muscle: _m, ...item }) => item) })}
      />

      <MissedDialog
        dates={cantTrain ? [today] : []}
        onClose={() => setCantTrain(false)}
        title="Can't train today?"
        description="That's fine, life happens. Tell me why and I'll move your session to the next good day. Nothing else in your week breaks."
      />
    </div>
  );
}
