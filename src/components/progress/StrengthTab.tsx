import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Trophy } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useExercises, useSets } from "@/lib/api";
import { analyseTrend, e1rm, groupSessions, suggestNext } from "@/lib/engine";
import { fmtWeight, kgToDisplay, wLabel } from "@/lib/units";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

export const tooltipStyle = {
  background: "hsl(225 26% 11%)",
  border: "1px solid hsl(225 20% 21%)",
  borderRadius: 12,
  color: "#f1f5f9",
};

const ACTION: Record<string, { label: string; color: string }> = {
  progressing: { label: "Progressing", color: "text-primary" },
  stable: { label: "Holding", color: "text-foreground" },
  plateau: { label: "Plateau", color: "text-ember" },
  regressing: { label: "Regressing", color: "text-ember" },
  insufficient: { label: "Not enough data", color: "text-muted-foreground" },
};

export default function StrengthTab() {
  const { profile } = useAuth();
  const units = profile?.units ?? "metric";
  const { data: sets, isLoading } = useSets(365);
  const { data: exercises } = useExercises();
  const sessions = useMemo(() => groupSessions(sets ?? []), [sets]);
  const options = (exercises ?? []).filter((e) => sessions.has(e.id));
  const [sel, setSel] = useState<string>("");

  useEffect(() => {
    if (!sel && options.length) setSel(options[0].id);
  }, [options.length]); // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading) return <Skeleton className="h-64 rounded-3xl" />;
  if (!options.length)
    return <p className="rounded-3xl border bg-card p-6 text-sm text-muted-foreground">No strength data yet. Log sets in a workout and your progression analysis appears here.</p>;

  const ex = options.find((o) => o.id === sel) ?? options[0];
  const ss = sessions.get(ex.id) ?? [];
  const trend = analyseTrend(ss);
  const last = ss[ss.length - 1];
  const sug = suggestNext(last.sets, ex.rep_low ?? 8, ex.rep_high ?? 12, last.sets.length, units, ex.equipment.includes("dumbbells"));
  const allSets = ss.flatMap((s) => s.sets);
  const heaviest = allSets.reduce((b, s) => (s.weight_kg > b.weight_kg || (s.weight_kg === b.weight_kg && s.reps > b.reps) ? s : b), allSets[0]);
  const mostReps = allSets.reduce((b, s) => (s.reps > b.reps ? s : b), allSets[0]);
  const bestE1 = allSets.filter((s) => s.reps <= 12).reduce((b, s) => (e1rm(s.weight_kg, s.reps) > e1rm(b.weight_kg, b.reps) ? s : b), allSets[0]);
  const totalVol = ss.reduce((a, s) => a + s.volume, 0);
  const data = ss.map((s) => ({ date: format(parseISO(s.date), "d MMM"), e1rm: kgToDisplay(s.topE1rm, units), volume: kgToDisplay(s.volume, units) }));

  let advice = sug.message;
  if (trend.status === "plateau") advice = `Reassess technique and investigate recovery first. ${trend.message}`;
  if (trend.status === "regressing") advice = `Reduce load temporarily (about 10%) and investigate recovery. ${trend.message}`;

  return (
    <div className="space-y-4">
      <Select value={ex.id} onValueChange={setSel}>
        <SelectTrigger className="h-12 rounded-2xl">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id}>
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-2xl font-bold uppercase">Estimated 1RM trend</h3>
          <span className={`font-display text-xl font-bold uppercase ${ACTION[trend.status].color}`}>{ACTION[trend.status].label}</span>
        </div>
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data}>
              <CartesianGrid stroke="hsl(225 20% 21%)" vertical={false} />
              <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
              <YAxis stroke="#94a3b8" fontSize={11} domain={["auto", "auto"]} width={36} />
              <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${v} ${wLabel(units)}`, "Est. 1RM"]} />
              <Line type="monotone" dataKey="e1rm" stroke="#B6F23C" strokeWidth={3} dot={{ r: 4, fill: "#B6F23C" }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="text-xs text-muted-foreground">Estimated from your sets of 12 reps or fewer (Epley). This is a calculation, not a tested maximum.</p>
      </section>

      <section className="space-y-2 rounded-3xl border border-primary/40 bg-card p-5">
        <div className="text-xs font-bold uppercase tracking-widest text-primary">Recommendation</div>
        <p className="text-sm leading-relaxed">{advice}</p>
        {trend.status !== "plateau" && trend.status !== "regressing" && sug.action !== "establish" && (
          <p className="text-sm text-muted-foreground">
            Next session target: {fmtWeight(sug.weightKg, units)} × {sug.targetReps.join(", ")}
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { l: "Heaviest set", v: `${fmtWeight(heaviest.weight_kg, units)} × ${heaviest.reps}` },
          { l: "Most reps", v: `${mostReps.reps} @ ${fmtWeight(mostReps.weight_kg, units)}` },
          { l: "Best est. 1RM", v: fmtWeight(e1rm(bestE1.weight_kg, bestE1.reps), units) },
          { l: "Total volume", v: fmtWeight(totalVol, units) },
        ].map((s) => (
          <div key={s.l} className="rounded-2xl border bg-card p-4">
            <div className="flex items-center gap-1 text-xs uppercase tracking-widest text-muted-foreground">
              <Trophy className="h-3 w-3 text-primary" />
              {s.l}
            </div>
            <div className="mt-1 font-display text-2xl font-bold leading-tight">{s.v}</div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{ss.length} session(s) logged for this exercise. A real plateau needs 4+ sessions without a new best. A single bad day isn't one.</p>
    </div>
  );
}
