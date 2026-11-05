import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Flame, Info, Loader2, Moon, Play, Scale, Beef } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useDailyLogs, useExercises, useFoodLogs, useMeasurements, useMissed, useProgram, useSets, useWorkouts } from "@/lib/api";
import { buildInsights, e1rm, groupSessions, nutritionTargets, readiness, readinessLabel, todayStr, unloggedMisses, weekStartDate } from "@/lib/engine";
import { nextDayIndex, startWorkout } from "@/lib/schedule";
import { fmtWeight } from "@/lib/units";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import MissedDialog from "@/components/MissedDialog";
import { Bubble, ChatShell, chatTime } from "@/components/coach/ChatUI";
import { showError } from "@/utils/toast";

function Tile({ icon: Icon, label, value, sub, to }: { icon: React.ElementType; label: string; value: string; sub?: string; to: string }) {
  return (
    <Link to={to} className="rounded-3xl border bg-card p-4 transition-colors hover:border-primary">
      <Icon className="h-5 w-5 text-primary" />
      <div className="mt-3 text-xs uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="font-display text-3xl font-bold leading-tight">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </Link>
  );
}

export default function Index() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const units = profile?.units ?? "metric";
  const { data: program, isLoading: lp } = useProgram();
  const { data: workouts } = useWorkouts(120);
  const { data: sets } = useSets(120);
  const { data: exercises } = useExercises();
  const { data: meas } = useMeasurements();
  const { data: food } = useFoodLogs(14);
  const { data: logs } = useDailyLogs(14);
  const { data: missed } = useMissed();
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const today = todayStr();
  const schedule = profile?.schedule_days ?? [];
  const scheduledToday = schedule.includes(new Date().getDay());
  const doneToday = (workouts ?? []).some((w) => w.status === "completed" && w.scheduled_date === today);
  const inProgress = (workouts ?? []).find((w) => w.status === "in_progress");
  const target = profile ? nutritionTargets(profile) : null;

  const nextIdx = program && workouts ? nextDayIndex(program, workouts) : 0;
  const nextDay = program?.program_days[nextIdx];
  const afterDay = program && program.program_days.length > 1 ? program.program_days[(nextIdx + 1) % program.program_days.length] : null;

  const weekStart = format(weekStartDate(), "yyyy-MM-dd");
  const weekDone = (workouts ?? []).filter((w) => w.status === "completed" && w.scheduled_date >= weekStart).length;
  const weekTarget = schedule.length || profile?.days_per_week || 4;

  const todayProtein = (food ?? []).filter((f) => f.logged_on === today).reduce((a, f) => a + f.protein, 0);
  const todayLog = (logs ?? []).find((l) => l.log_date === today);
  const ready = readiness(todayLog);
  const latestWeight = [...(meas ?? [])].reverse().find((m) => m.weight_kg != null)?.weight_kg ?? profile?.weight_kg ?? null;

  const improvements = useMemo(() => {
    const out: { name: string; from: number; to: number; pct: number }[] = [];
    groupSessions(sets ?? []).forEach((ss, exId) => {
      const valid = ss.filter((s) => s.topE1rm > 0);
      if (valid.length < 2) return;
      const a = valid[valid.length - 2].topE1rm;
      const b = valid[valid.length - 1].topE1rm;
      if (b > a * 1.005) out.push({ name: exercises?.find((e) => e.id === exId)?.name ?? "", from: a, to: b, pct: (b / a - 1) * 100 });
    });
    return out.filter((o) => o.name).sort((x, y) => y.pct - x.pct).slice(0, 3);
  }, [sets, exercises]);

  const insights = useMemo(
    () =>
      profile && exercises
        ? buildInsights({ profile, exercises, sets: sets ?? [], workouts: workouts ?? [], missed: missed ?? [], foodLogs: food ?? [], todayLog })
        : [],
    [profile, exercises, sets, workouts, missed, food, todayLog]
  );

  const misses = useMemo(
    () => (program && workouts && missed ? unloggedMisses(schedule, workouts, missed, program.created_at.slice(0, 10)) : []),
    [program, schedule, workouts, missed]
  );


  useEffect(() => {
    if (!profile?.reminders_enabled || !scheduledToday || doneToday || !("Notification" in window)) return;
    if (Notification.permission !== "granted" || sessionStorage.getItem(`reminded:${today}`)) return;
    sessionStorage.setItem(`reminded:${today}`, "1");
    new Notification("IronCoach", { body: "Training day. Your session is waiting." });
  }, [profile?.reminders_enabled, scheduledToday, doneToday, today]);

  const start = async () => {
    if (!user || !nextDay || !profile) return;
    setBusy(true);
    try {
      const id = inProgress?.id ?? (await startWorkout(user.id, nextDay, !profile.assessment_done));
      await qc.invalidateQueries({ queryKey: ["workouts"] });
      navigate(`/workout/${id}`);
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not start");
    } finally {
      setBusy(false);
    }
  };

  if (lp) return <Skeleton className="h-72 rounded-3xl" />;

  return (
    <div className="animate-fade-up space-y-5">
      <div>
        <p className="text-sm uppercase tracking-widest text-muted-foreground">{format(new Date(), "EEEE d MMMM")}</p>
        <h1 className="text-5xl font-extrabold uppercase leading-none">
          {profile?.display_name ? `${profile.display_name.split(" ")[0]}, ` : ""}
          <span className="text-primary">{doneToday ? "well done" : scheduledToday ? "train today" : "rest & fuel"}</span>
        </h1>
      </div>

      {/* Today's workout */}
      <section className="rounded-3xl border border-primary/40 bg-card p-5">
        {!program || !nextDay ? (
          <div className="space-y-3">
            <p className="text-muted-foreground">No programme yet.</p>
            <Button asChild className="rounded-xl font-bold">
              <Link to="/train">Set up programme</Link>
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-bold uppercase tracking-widest text-primary">
                  {inProgress ? "In progress" : doneToday ? "Done today" : scheduledToday ? "Today's workout" : "Next session"}
                </div>
                <h2 className="text-5xl font-extrabold uppercase leading-none">{nextDay.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {nextDay.focus} · {nextDay.program_exercises.length} exercises · {nextDay.program_exercises.reduce((a, p) => a + p.sets, 0)} sets
                </p>
              </div>
              {doneToday && <CheckCircle2 className="h-8 w-8 text-primary" />}
            </div>
            <ul className="flex flex-wrap gap-2">
              {nextDay.program_exercises.slice(0, 6).map((p) => (
                <li key={p.id} className="rounded-full bg-secondary px-3 py-1 text-xs">
                  {p.exercises.name}
                </li>
              ))}
            </ul>
            {!scheduledToday && !doneToday && (
              <p className="text-sm text-muted-foreground">Today isn't a scheduled training day. Recover well. You can still train if you're fresh, but don't add days just to feel busy.</p>
            )}
            <Button className="h-14 w-full rounded-2xl text-lg font-bold" disabled={busy} onClick={start}>
              {busy ? <Loader2 className="mr-2 h-5 w-5 animate-spin" /> : <Play className="mr-2 h-5 w-5" />}
              {inProgress ? "Resume workout" : doneToday ? "Train again anyway" : "Start workout"}
            </Button>
            {afterDay && (
              <p className="text-xs text-muted-foreground">
                Then: <span className="font-medium text-foreground">{afterDay.name}</span>
              </p>
            )}
          </div>
        )}
      </section>

      {/* Weekly progress */}
      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <div className="flex items-end justify-between">
          <h2 className="text-2xl font-bold uppercase">This week</h2>
          <span className="font-display text-3xl font-bold">
            {weekDone}
            <span className="text-muted-foreground">/{weekTarget}</span>
          </span>
        </div>
        <Progress value={Math.min(100, (weekDone / weekTarget) * 100)} className="h-3 bg-secondary" />
        <p className="text-xs text-muted-foreground">{weekDone >= weekTarget ? "Weekly commitment met." : `${weekTarget - weekDone} session(s) to go.`}</p>
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <Tile icon={Scale} label="Weight" value={latestWeight ? fmtWeight(latestWeight, units) : "—"} sub={profile?.target_weight_kg ? `Target ${fmtWeight(profile.target_weight_kg, units)}` : undefined} to="/progress" />
        <Tile icon={Beef} label="Protein today" value={`${Math.round(todayProtein)} g`} sub={target ? `Target ${target.protein} g` : undefined} to="/nutrition" />
        <Tile icon={Moon} label="Readiness" value={ready == null ? "—" : `${ready}%`} sub={readinessLabel(ready)} to="/nutrition?tab=recovery" />
      </div>

      {/* Strength */}
      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <h2 className="text-2xl font-bold uppercase">Recent strength gains</h2>
        {improvements.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing to compare yet. Improvements appear once you've logged an exercise in two sessions.</p>
        ) : (
          <ul className="space-y-2">
            {improvements.map((i) => (
              <li key={i.name} className="flex items-center justify-between rounded-2xl bg-secondary p-3">
                <div>
                  <div className="font-medium">{i.name}</div>
                  <div className="text-xs text-muted-foreground">
                    Est. 1RM {fmtWeight(i.from, units)} → {fmtWeight(i.to, units)}
                  </div>
                </div>
                <span className="flex items-center font-display text-2xl font-bold text-primary">
                  <ArrowUpRight className="h-5 w-5" />+{i.pct.toFixed(1)}%
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">1RM values are estimates (Epley formula) from your logged sets, not tested maxes.</p>
      </section>

      {/* Coach */}
      <section className="space-y-3">
        <div className="flex items-end justify-between">
          <h2 className="text-2xl font-bold uppercase">Coach says</h2>
          <Link to="/coach" className="text-sm text-primary">
            Ask the coach →
          </Link>
        </div>
        <ChatShell subtitle={insights.length ? "based on your logs" : "online"}>
          {insights.length === 0 && (
            <Bubble side="in" time={chatTime(Date.now())}>
              <p>Nothing to flag yet. Log a few workouts and I'll start giving you feedback.</p>
            </Bubble>
          )}
          {insights.slice(0, 4).map((i, idx) => (
            <Bubble key={idx} side="in" tone={i.level === "warn" ? "warn" : "default"} time={chatTime(Date.now())}>
              <div className="mb-0.5 flex items-center gap-1.5 font-bold">
                {i.level === "warn" ? <AlertTriangle className="h-3.5 w-3.5 text-ember" /> : i.level === "good" ? <Flame className="h-3.5 w-3.5 text-primary" /> : <Info className="h-3.5 w-3.5 text-primary" />}
                {i.title}
              </div>
              <p className="text-[#c7d0d4]">{i.body}</p>
            </Bubble>
          ))}
        </ChatShell>
      </section>

      <MissedDialog dates={dismissed ? [] : misses} onClose={() => setDismissed(true)} />
    </div>
  );
}
