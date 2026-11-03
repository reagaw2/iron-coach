import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { generateAndSaveProgram } from "@/lib/api";
import type { Exercise, Profile } from "@/lib/types";
import Logo from "@/components/Logo";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { BasicsSection, EquipmentSection, GoalsSection, HealthSection, ScheduleSection, type Draft } from "@/components/ProfileSections";
import { showError } from "@/utils/toast";

const STEPS = [
  { title: "The basics", sub: "Units first, then your numbers.", Comp: BasicsSection },
  { title: "Your goal", sub: "What are we building?", Comp: GoalsSection },
  { title: "Your schedule", sub: "Be realistic. A plan you can't keep is worthless.", Comp: ScheduleSection },
  { title: "Your equipment", sub: "Programmes only use what you have.", Comp: EquipmentSection },
  { title: "Health & diet", sub: "So I don't prescribe something stupid.", Comp: HealthSection },
];

export default function Onboarding() {
  const { user, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft>({
    units: "metric",
    height_cm: 182,
    weight_kg: 69,
    goal: "Significant hypertrophy and an aesthetically muscular physique",
    priority_muscles: ["chest", "arms", "shoulders", "legs"],
    days_per_week: 4,
    schedule_days: [1, 2, 4, 5],
    split: "upper_lower",
    equipment: ["dumbbells", "barbell", "bench", "pullup_bar", "pushdown", "leg_press", "treadmill"],
  });
  const patch = (p: Draft) => setDraft((d) => ({ ...d, ...p }));

  const validate = (): string | null => {
    if (step === 0) {
      if (!draft.age || draft.age < 12 || draft.age > 90) return "Enter a valid age (12-90).";
      if (!draft.height_cm || draft.height_cm < 120 || draft.height_cm > 230) return "Enter a valid height.";
      if (!draft.weight_kg || draft.weight_kg < 30 || draft.weight_kg > 250) return "Enter a valid weight.";
      if (!draft.sex) return "Select a sex option (used only for calorie estimates).";
    }
    if (step === 1 && !draft.experience) return "Select your training experience.";
    if (step === 2) {
      if ((draft.schedule_days ?? []).length === 0) return "Pick at least one training day.";
      if (!draft.activity_level) return "Select your daily activity level.";
    }
    if (step === 3 && (draft.equipment ?? []).length === 0) return "Select at least one piece of equipment, or accept bodyweight-only training.";
    return null;
  };

  const next = async () => {
    const err = validate();
    if (err) return showError(err);
    if (step < STEPS.length - 1) return setStep(step + 1);
    if (!user) return;
    setBusy(true);
    try {
      const sched = draft.schedule_days ?? [];
      const row = { ...draft, id: user.id, days_per_week: Math.max(draft.days_per_week ?? 4, 2), onboarded: true, updated_at: new Date().toISOString() };
      if (sched.length !== row.days_per_week) row.days_per_week = sched.length >= 2 ? sched.length : row.days_per_week;
      const { error } = await supabase.from("profiles").upsert(row);
      if (error) throw error;
      const { data: ex, error: exErr } = await supabase.from("exercises").select("*");
      if (exErr) throw exErr;
      await generateAndSaveProgram(user.id, row as Profile, ex as Exercise[]);
      await refreshProfile();
      navigate("/", { replace: true });
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not save your profile");
    } finally {
      setBusy(false);
    }
  };

  const { title, sub, Comp } = STEPS[step];
  return (
    <div className="mx-auto min-h-screen max-w-xl px-4 py-8">
      <Logo />
      <div className="mt-8 space-y-2">
        <div className="flex items-center justify-between text-xs uppercase tracking-widest text-muted-foreground">
          <span>
            Step {step + 1} of {STEPS.length}
          </span>
        </div>
        <Progress value={((step + 1) / STEPS.length) * 100} className="h-2 bg-secondary" />
      </div>
      <div key={step} className="mt-6 animate-fade-up space-y-6">
        <div>
          <h1 className="text-5xl font-extrabold uppercase leading-none">{title}</h1>
          <p className="mt-2 text-muted-foreground">{sub}</p>
        </div>
        <div className="rounded-3xl border bg-card p-5">
          <Comp value={draft} onChange={patch} />
        </div>
        <div className="flex gap-3">
          {step > 0 && (
            <Button variant="secondary" className="h-12 flex-1 rounded-xl" onClick={() => setStep(step - 1)}>
              Back
            </Button>
          )}
          <Button className="h-12 flex-[2] rounded-xl text-base font-bold" disabled={busy} onClick={next}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {step === STEPS.length - 1 ? "Build my programme" : "Continue"}
          </Button>
        </div>
        {step === STEPS.length - 1 && (
          <p className="text-center text-xs text-muted-foreground">
            I won't assume your strength. Your first sessions establish a baseline, and everything is editable in Profile.
          </p>
        )}
      </div>
    </div>
  );
}
