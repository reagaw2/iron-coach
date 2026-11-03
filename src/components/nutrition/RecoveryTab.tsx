import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertTriangle, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useDailyLogs, useWorkouts } from "@/lib/api";
import { readiness, readinessLabel, todayStr } from "@/lib/engine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { tooltipStyle } from "@/components/progress/StrengthTab";
import { showError, showSuccess } from "@/utils/toast";

function Scale5({ label, low, high, value, onChange }: { label: string; low: string; high: string; value: number | null; onChange: (n: number) => void }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">
          1 = {low} · 5 = {high}
        </span>
      </div>
      <div className="grid grid-cols-5 gap-2">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" onClick={() => onChange(n)} className={cn("h-12 rounded-xl border text-lg font-bold", value === n ? "border-primary bg-primary text-primary-foreground" : "bg-secondary")}>
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function RecoveryTab() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { data: logs } = useDailyLogs(30);
  const { data: workouts } = useWorkouts(14);
  const today = todayStr();
  const todayLog = (logs ?? []).find((l) => l.log_date === today);

  const [sleep, setSleep] = useState("");
  const [quality, setQuality] = useState<number | null>(null);
  const [soreness, setSoreness] = useState<number | null>(null);
  const [energy, setEnergy] = useState<number | null>(null);
  const [fatigue, setFatigue] = useState<number | null>(null);
  const [pain, setPain] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!todayLog) return;
    setSleep(todayLog.sleep_hours?.toString() ?? "");
    setQuality(todayLog.sleep_quality);
    setSoreness(todayLog.soreness);
    setEnergy(todayLog.energy);
    setFatigue(todayLog.fatigue);
    setPain(!!todayLog.pain_flag);
    setNotes(todayLog.notes ?? "");
  }, [todayLog?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!user) return;
    const hrs = sleep === "" ? null : Number(sleep);
    if (hrs != null && (hrs < 0 || hrs > 24)) return showError("Sleep hours must be between 0 and 24.");
    if (!quality || !soreness || !energy || !fatigue) return showError("Rate sleep quality, soreness, energy and fatigue.");
    setBusy(true);
    const { error } = await supabase.from("daily_logs").upsert(
      { user_id: user.id, log_date: today, sleep_hours: hrs, sleep_quality: quality, soreness, energy, fatigue, pain_flag: pain, notes: notes.trim() || null },
      { onConflict: "user_id,log_date" }
    );
    setBusy(false);
    if (error) return showError(error.message);
    showSuccess("Check-in saved");
    qc.invalidateQueries({ queryKey: ["daily_logs"] });
  };

  const live = readiness({ sleep_hours: sleep === "" ? null : Number(sleep), sleep_quality: quality, soreness, energy, fatigue } as never);
  const series = (logs ?? [])
    .map((l) => ({ date: format(parseISO(l.log_date), "d MMM"), r: readiness(l) }))
    .filter((d) => d.r != null);
  const week = format(new Date(Date.now() - 6 * 864e5), "yyyy-MM-dd");
  const trainedDays = new Set((workouts ?? []).filter((w) => w.status === "completed" && w.scheduled_date >= week).map((w) => w.scheduled_date)).size;

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-3xl border bg-card p-5">
        <div className="flex items-end justify-between">
          <h3 className="text-2xl font-bold uppercase">Today's check-in</h3>
          <div className="text-right">
            <div className="font-display text-4xl font-bold text-primary">{live == null ? "—" : `${live}%`}</div>
            <div className="text-xs text-muted-foreground">{readinessLabel(live)}</div>
          </div>
        </div>
        <div className="space-y-1.5">
          <label className="text-sm font-medium">Sleep last night (hours)</label>
          <Input type="number" inputMode="decimal" step="0.25" value={sleep} onChange={(e) => setSleep(e.target.value)} className="h-12 rounded-xl" />
        </div>
        <Scale5 label="Sleep quality" low="awful" high="great" value={quality} onChange={setQuality} />
        <Scale5 label="Muscle soreness" low="none" high="severe" value={soreness} onChange={setSoreness} />
        <Scale5 label="Energy" low="drained" high="buzzing" value={energy} onChange={setEnergy} />
        <Scale5 label="Overall fatigue" low="fresh" high="exhausted" value={fatigue} onChange={setFatigue} />
        <label className="flex items-start justify-between gap-4 rounded-2xl bg-secondary p-3">
          <span className="text-sm">
            <span className="font-medium">Sharp, joint or unusual pain today</span>
            <span className="block text-xs text-muted-foreground">Different from normal muscle burn or soreness.</span>
          </span>
          <Switch checked={pain} onCheckedChange={setPain} />
        </label>
        {pain && (
          <div className="flex gap-3 rounded-2xl border border-ember/60 bg-ember/10 p-3 text-sm">
            <AlertTriangle className="h-5 w-5 shrink-0 text-ember" />
            <p>Don't train through that. Skip movements that provoke it, and see a physiotherapist or doctor if it lasts more than a few days, is sharp, or comes with swelling, numbness or weakness.</p>
          </div>
        )}
        <Textarea placeholder="Notes (optional)" className="rounded-xl" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} />
        <Button className="h-12 w-full rounded-xl font-bold" disabled={busy} onClick={save}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save check-in
        </Button>
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <h3 className="text-2xl font-bold uppercase">Readiness trend</h3>
        {series.length < 2 ? (
          <p className="text-sm text-muted-foreground">Complete a few check-ins to see your trend.</p>
        ) : (
          <div className="h-44">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={series}>
                <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                <YAxis stroke="#94a3b8" fontSize={11} domain={[0, 100]} width={30} />
                <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${v}%`, "Readiness"]} />
                <Line type="monotone" dataKey="r" stroke="#B6F23C" strokeWidth={3} dot={{ r: 3, fill: "#B6F23C" }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="text-sm text-muted-foreground">
          Training days in the last 7: {trainedDays} · Rest days: {7 - trainedDays}. Readiness is a self-reported guide for adjusting effort. It's not a medical assessment. Persistent low scores with poor sleep call for a lighter week, not heroics.
        </p>
      </section>
    </div>
  );
}
