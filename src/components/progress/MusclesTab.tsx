import { useMemo } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis, ReferenceLine } from "recharts";
import { useAuth } from "@/contexts/AuthContext";
import { useDailyLogs, useExercises, useSets } from "@/lib/api";
import { cap, priorityMuscleSet, readiness, readinessLabel, volumeLast7Days, volumeStatus } from "@/lib/engine";
import { Skeleton } from "@/components/ui/skeleton";
import { tooltipStyle } from "./StrengthTab";

const COLORS: Record<string, string> = { low: "#F97316", building: "#fbbf24", good: "#B6F23C", high: "#ef4444" };
const LABEL: Record<string, string> = {
  low: "Low",
  building: "Building",
  good: "In range",
  high: "Very high",
};

export default function MusclesTab() {
  const { profile } = useAuth();
  const { data: sets, isLoading } = useSets(30);
  const { data: exercises } = useExercises();
  const { data: logs } = useDailyLogs(7);

  const vol = useMemo(() => volumeLast7Days(sets ?? [], new Map((exercises ?? []).map((e) => [e.id, e]))), [sets, exercises]);
  const prio = priorityMuscleSet(profile?.priority_muscles ?? []);
  const readyVals = (logs ?? []).map((l) => readiness(l)).filter((r): r is number => r != null);
  const avgReady = readyVals.length ? Math.round(readyVals.reduce((a, b) => a + b, 0) / readyVals.length) : null;

  if (isLoading) return <Skeleton className="h-64 rounded-3xl" />;
  const total = vol.reduce((a, v) => a + v.sets, 0);

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <h3 className="text-2xl font-bold uppercase">Hard sets, last 7 days</h3>
        {total === 0 ? (
          <p className="text-sm text-muted-foreground">No sets logged in the last 7 days.</p>
        ) : (
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={vol.map((v) => ({ ...v, name: cap(v.muscle) }))} layout="vertical" margin={{ left: 10 }}>
                <XAxis type="number" stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <YAxis type="category" dataKey="name" stroke="#94a3b8" fontSize={12} width={78} />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "hsl(225 22% 17%)" }} formatter={(v: number) => [`${v} sets`, "Volume"]} />
                <ReferenceLine x={10} stroke="#B6F23C" strokeDasharray="4 4" />
                <Bar dataKey="sets" radius={6}>
                  {vol.map((v) => (
                    <Cell key={v.muscle} fill={COLORS[volumeStatus(v.sets)]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="text-xs text-muted-foreground">
          Counts direct sets by each exercise's primary muscle. Many lifters grow well at roughly 10-20 hard sets per muscle per week. Treat it as a guide, not a rule. Secondary muscle work isn't counted.
        </p>
      </section>

      <section className="space-y-2">
        {vol.map((v) => {
          const st = volumeStatus(v.sets);
          return (
            <div key={v.muscle} className="flex items-center justify-between rounded-2xl border bg-card px-4 py-3">
              <div>
                <div className="font-medium">
                  {cap(v.muscle)} {prio.has(v.muscle) && <span className="ml-1 rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">PRIORITY</span>}
                </div>
                <div className="text-xs text-muted-foreground">
                  {v.sets} sets · trained in {v.frequency} session(s)
                </div>
              </div>
              <span className="text-sm font-bold" style={{ color: COLORS[st] }}>
                {LABEL[st]}
              </span>
            </div>
          );
        })}
      </section>

      <section className="rounded-3xl border bg-card p-5">
        <h3 className="text-2xl font-bold uppercase">Recovery indicator</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          {avgReady == null ? "No recovery check-ins in the last 7 days. Log them in Nutrition → Recovery." : `7-day average readiness: ${avgReady}% (${readinessLabel(avgReady)}).`} Self-reported scores guide training decisions. They aren't a medical assessment.
        </p>
      </section>
    </div>
  );
}
