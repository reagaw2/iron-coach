import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { EQUIPMENT_OPTIONS, PRIORITY_OPTIONS, SPLITS } from "@/lib/engine";
import { cmToDisplay, displayToCm, displayToKg, kgToDisplay, lLabel, wLabel, type Units } from "@/lib/units";
import type { Profile } from "@/lib/types";

export type Draft = Partial<Profile>;
interface SectionProps {
  value: Draft;
  onChange: (patch: Draft) => void;
}

export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
        active ? "border-primary bg-primary text-primary-foreground" : "border-border bg-secondary text-foreground hover:border-primary/60"
      )}
    >
      {children}
    </button>
  );
}

function toggle<T>(arr: T[] | null | undefined, v: T): T[] {
  const a = arr ?? [];
  return a.includes(v) ? a.filter((x) => x !== v) : [...a, v];
}

export function UnitNumber({
  label,
  metric,
  onMetric,
  units,
  kind,
  hint,
}: {
  label: string;
  metric: number | null | undefined;
  onMetric: (v: number | null) => void;
  units: Units;
  kind: "weight" | "length";
  hint?: string;
}) {
  const toD = kind === "weight" ? kgToDisplay : cmToDisplay;
  const fromD = kind === "weight" ? displayToKg : displayToCm;
  const [text, setText] = useState(metric == null ? "" : String(toD(metric, units)));

  useEffect(() => {
    const cur = text === "" ? null : Number(text);
    const expected = metric == null ? null : toD(metric, units);
    if (cur !== expected) setText(expected == null ? "" : String(expected));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metric, units]);

  return (
    <div className="space-y-1.5">
      <Label>
        {label} ({kind === "weight" ? wLabel(units) : lLabel(units)})
      </Label>
      <Input
        type="number"
        inputMode="decimal"
        step="0.1"
        value={text}
        className="h-12 rounded-xl"
        onChange={(e) => {
          setText(e.target.value);
          onMetric(e.target.value === "" ? null : fromD(Number(e.target.value), units));
        }}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function BasicsSection({ value, onChange }: SectionProps) {
  const units = value.units ?? "metric";
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Label>Measurement units</Label>
        <div className="grid grid-cols-2 gap-3">
          {(["metric", "imperial"] as const).map((u) => (
            <button
              key={u}
              type="button"
              onClick={() => onChange({ units: u })}
              className={cn(
                "rounded-2xl border p-4 text-left transition-colors",
                units === u ? "border-primary bg-primary/10" : "border-border bg-secondary"
              )}
            >
              <div className="font-display text-xl font-bold uppercase">{u === "metric" ? "Kilograms / cm" : "Pounds / inches"}</div>
              <div className="text-xs text-muted-foreground">{u === "metric" ? "kg, cm" : "lb, in"}</div>
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Name</Label>
        <Input className="h-12 rounded-xl" value={value.display_name ?? ""} onChange={(e) => onChange({ display_name: e.target.value })} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Age</Label>
          <Input
            type="number"
            inputMode="numeric"
            className="h-12 rounded-xl"
            value={value.age ?? ""}
            onChange={(e) => onChange({ age: e.target.value === "" ? null : Number(e.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Sex (for calorie estimates)</Label>
          <Select value={value.sex ?? ""} onValueChange={(v) => onChange({ sex: v })}>
            <SelectTrigger className="h-12 rounded-xl">
              <SelectValue placeholder="Select" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="male">Male</SelectItem>
              <SelectItem value="female">Female</SelectItem>
              <SelectItem value="other">Prefer not to say</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <UnitNumber label="Height" kind="length" units={units} metric={value.height_cm} onMetric={(v) => onChange({ height_cm: v })} />
        <UnitNumber label="Current weight" kind="weight" units={units} metric={value.weight_kg} onMetric={(v) => onChange({ weight_kg: v })} hint="Confirm with a morning weigh-in." />
        <UnitNumber label="Target weight" kind="weight" units={units} metric={value.target_weight_kg} onMetric={(v) => onChange({ target_weight_kg: v })} />
      </div>
    </div>
  );
}

export function GoalsSection({ value, onChange }: SectionProps) {
  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label>Goal / physique target</Label>
        <Textarea className="rounded-xl" rows={3} value={value.goal ?? ""} onChange={(e) => onChange({ goal: e.target.value })} />
      </div>
      <div className="space-y-2">
        <Label>Priority muscle groups</Label>
        <div className="flex flex-wrap gap-2">
          {PRIORITY_OPTIONS.map((p) => (
            <Chip key={p.id} active={(value.priority_muscles ?? []).includes(p.id)} onClick={() => onChange({ priority_muscles: toggle(value.priority_muscles, p.id) })}>
              {p.label}
            </Chip>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Training experience</Label>
        <Select value={value.experience ?? ""} onValueChange={(v) => onChange({ experience: v })}>
          <SelectTrigger className="h-12 rounded-xl">
            <SelectValue placeholder="Select honestly" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="beginner">Beginner (under 1 year of consistent lifting)</SelectItem>
            <SelectItem value="intermediate">Intermediate (1-3 years)</SelectItem>
            <SelectItem value="advanced">Advanced (3+ years)</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>Current strength (optional)</Label>
        <Textarea
          className="rounded-xl"
          rows={2}
          placeholder="e.g. Bench 40 kg x 8. Not sure? Leave blank, your first sessions establish a baseline."
          value={value.current_strength ?? ""}
          onChange={(e) => onChange({ current_strength: e.target.value })}
        />
      </div>
      <div className="space-y-1.5">
        <Label>Preferred split</Label>
        <Select value={value.split ?? "upper_lower"} onValueChange={(v) => onChange({ split: v })}>
          <SelectTrigger className="h-12 rounded-xl">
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
      </div>
    </div>
  );
}

const DAYS = [
  { v: 1, l: "Mon" },
  { v: 2, l: "Tue" },
  { v: 3, l: "Wed" },
  { v: 4, l: "Thu" },
  { v: 5, l: "Fri" },
  { v: 6, l: "Sat" },
  { v: 0, l: "Sun" },
];

export function ScheduleSection({ value, onChange }: SectionProps) {
  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label>Training days per week</Label>
        <Select value={String(value.days_per_week ?? 4)} onValueChange={(v) => onChange({ days_per_week: Number(v) })}>
          <SelectTrigger className="h-12 rounded-xl">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[2, 3, 4, 5, 6].map((n) => (
              <SelectItem key={n} value={String(n)}>
                {n} days
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label>Days you usually prefer (optional)</Label>
        <div className="flex flex-wrap gap-2">
          {DAYS.map((d) => (
            <Chip key={d.v} active={(value.schedule_days ?? []).includes(d.v)} onClick={() => onChange({ schedule_days: toggle(value.schedule_days, d.v) })}>
              {d.l}
            </Chip>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label>Typical sleep (hours)</Label>
          <Input
            type="number"
            inputMode="decimal"
            step="0.5"
            className="h-12 rounded-xl"
            value={value.sleep_hours ?? ""}
            onChange={(e) => onChange({ sleep_hours: e.target.value === "" ? null : Number(e.target.value) })}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Daily activity</Label>
          <Select value={value.activity_level ?? ""} onValueChange={(v) => onChange({ activity_level: v })}>
            <SelectTrigger className="h-12 rounded-xl">
              <SelectValue placeholder="Select" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="sedentary">Mostly sitting</SelectItem>
              <SelectItem value="light">Light (some walking)</SelectItem>
              <SelectItem value="moderate">Moderate (on feet a lot)</SelectItem>
              <SelectItem value="active">Very active / physical job</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Current programme (optional)</Label>
        <Textarea className="rounded-xl" rows={2} value={value.current_programme ?? ""} onChange={(e) => onChange({ current_programme: e.target.value })} />
      </div>
    </div>
  );
}

export function EquipmentSection({ value, onChange }: SectionProps) {
  return (
    <div className="space-y-2">
      <Label>Available equipment</Label>
      <p className="text-xs text-muted-foreground">Bodyweight exercises are always available. Barbell squats need a rack, otherwise leg press and goblet squats are used.</p>
      <div className="flex flex-wrap gap-2 pt-1">
        {EQUIPMENT_OPTIONS.map((e) => (
          <Chip key={e.id} active={(value.equipment ?? []).includes(e.id)} onClick={() => onChange({ equipment: toggle(value.equipment, e.id) })}>
            {e.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}

export function HealthSection({ value, onChange }: SectionProps) {
  return (
    <div className="space-y-5">
      <div className="space-y-1.5">
        <Label>Injuries, limitations, medical considerations</Label>
        <Textarea className="rounded-xl" rows={3} placeholder="None, or describe." value={value.injuries ?? ""} onChange={(e) => onChange({ injuries: e.target.value })} />
        <p className="text-xs text-muted-foreground">GYMBUDDY AI gives training guidance, not medical advice. See a clinician for pain or medical concerns.</p>
      </div>
      <div className="space-y-1.5">
        <Label>Dietary preferences and restrictions</Label>
        <Textarea className="rounded-xl" rows={3} placeholder="e.g. no pork, limited budget, eats Ghanaian / Ugandan staples" value={value.diet_prefs ?? ""} onChange={(e) => onChange({ diet_prefs: e.target.value })} />
      </div>
    </div>
  );
}
