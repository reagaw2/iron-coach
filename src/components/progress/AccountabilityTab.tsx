import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Minus, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useMissed, useWorkouts } from "@/lib/api";
import { consistencyPct, excusePattern, weekStartDate, weeklyAdherence } from "@/lib/engine";
import { Button } from "@/components/ui/button";
import { MISS_REASONS } from "@/components/MissedDialog";
import { tooltipStyle } from "./StrengthTab";
import { showError, showSuccess } from "@/utils/toast";

export default function AccountabilityTab() {
  const { user, profile } = useAuth();
  const qc = useQueryClient();
  const { data: workouts } = useWorkouts(60);
  const { data: missed } = useMissed();
  const weekStart = format(weekStartDate(), "yyyy-MM-dd");
  const planned = profile?.days_per_week || 4;
  const [target, setTarget] = useState(planned);

  const commit = useQuery({
    queryKey: ["commitment", user?.id, weekStart],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase.from("weekly_commitments").select("*").eq("week_start", weekStart).maybeSingle();
      return data as { target_sessions: number } | null;
    },
  });
  useEffect(() => {
    if (commit.data) setTarget(commit.data.target_sessions);
  }, [commit.data]);

  const saveCommit = async () => {
    if (!user) return;
    const { error } = await supabase.from("weekly_commitments").upsert({ user_id: user.id, week_start: weekStart, target_sessions: target }, { onConflict: "user_id,week_start" });
    if (error) return showError(error.message);
    showSuccess(`Committed to ${target} sessions this week`);
    qc.invalidateQueries({ queryKey: ["commitment"] });
  };

  const weeks = weeklyAdherence(planned, workouts ?? [], 4);
  const pct = consistencyPct(weeks);
  const pattern = excusePattern(missed ?? []);
  const thisWeek = weeks[weeks.length - 1];
  const reasonLabel = (id: string) => MISS_REASONS.find((r) => r.id === id)?.label ?? id;

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <div className="flex items-end justify-between">
          <h3 className="text-2xl font-bold uppercase">Consistency</h3>
          <span className="font-display text-4xl font-bold text-primary">{pct == null ? "—" : `${pct}%`}</span>
        </div>
        <div className="h-44">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weeks.map((w) => ({ ...w, label: format(parseISO(w.start), "d MMM") }))}>
              <XAxis dataKey="label" stroke="#94a3b8" fontSize={11} />
              <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} width={24} />
              <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(225 22% 17%)" }} formatter={(v: number) => [`${v} sessions`, "Completed"]} />
              <Bar dataKey="completed" radius={6}>
                {weeks.map((w, i) => (
                  <Cell key={i} fill={w.target === 0 ? "#475569" : w.completed >= w.target ? "#B6F23C" : "#F97316"} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="text-xs text-muted-foreground">Consistency = completed vs planned sessions over the last 4 full weeks ({planned}/week planned). Lime weeks hit the plan, orange fell short, grey weeks are before your first workout and don't count.</p>
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <h3 className="text-2xl font-bold uppercase">This week's commitment</h3>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Button size="icon" variant="secondary" className="rounded-full" onClick={() => setTarget(Math.max(1, target - 1))} aria-label="Fewer sessions">
              <Minus className="h-4 w-4" />
            </Button>
            <span className="w-12 text-center font-display text-4xl font-bold">{target}</span>
            <Button size="icon" variant="secondary" className="rounded-full" onClick={() => setTarget(Math.min(7, target + 1))} aria-label="More sessions">
              <Plus className="h-4 w-4" />
            </Button>
            <span className="text-sm text-muted-foreground">sessions</span>
          </div>
          <Button className="rounded-xl font-bold" onClick={saveCommit}>
            {commit.data ? "Update" : "Commit"}
          </Button>
        </div>
        <p className="text-sm text-muted-foreground">
          {commit.data ? `Committed: ${commit.data.target_sessions}. Done so far: ${thisWeek.completed}.` : "Set a number you will actually hit. Under-promise, over-deliver."}
        </p>
        <p className="text-xs text-muted-foreground">Sick or injured? Missing sessions is the right call. Never train through illness or injury to protect a streak.</p>
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <h3 className="text-2xl font-bold uppercase">Missed sessions (30 days)</h3>
        {pattern.total === 0 ? (
          <p className="text-sm text-muted-foreground">No missed sessions logged. When a session slips, you'll be asked why and it moves to the next good day.</p>
        ) : (
          <>
            <ul className="space-y-1.5">
              {Object.entries(pattern.counts).map(([k, n]) => (
                <li key={k} className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2 text-sm">
                  <span>{reasonLabel(k)}</span>
                  <span className="font-bold">{n}</span>
                </li>
              ))}
            </ul>
            <p className={`rounded-2xl p-3 text-sm ${pattern.avoidable >= 3 ? "bg-ember/15" : "bg-secondary"}`}>
              {pattern.avoidable >= 3
                ? `${pattern.avoidable} of ${pattern.total} misses were avoidable (time or motivation). That's a pattern, not bad luck. Schedule sessions like appointments and keep a 30-minute fallback workout for bad days.`
                : pattern.avoidable > 0
                  ? `${pattern.avoidable} avoidable miss(es) so far. Watch it. Genuine causes (illness, injury, recovery, obligations) don't count against you.`
                  : "Every logged miss had a genuine cause. Good. Rest when you need it."}
            </p>
          </>
        )}
      </section>

      <section className="rounded-3xl border bg-card p-5">
        <h3 className="text-2xl font-bold uppercase">Weekly review</h3>
        <p className="mt-2 text-sm text-muted-foreground">Ask the coach to review your last 7 days using your real training, nutrition, recovery and attendance data.</p>
        <Button asChild className="mt-3 rounded-xl font-bold">
          <Link to="/coach?action=weekly">Get my weekly review</Link>
        </Button>
      </section>
    </div>
  );
}
