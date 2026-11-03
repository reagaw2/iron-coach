import { useState } from "react";
import { AlertTriangle, Check, Eye, Loader2, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { showError, showSuccess } from "@/utils/toast";
import type { SetReport } from "@/lib/form/types";

interface Props {
  report: SetReport;
  workoutId?: string;
  onUseReps?: (reps: number) => void;
  onAgain: () => void;
}

const SEV = {
  concern: "border-destructive text-destructive",
  caution: "border-ember text-ember",
  info: "border-border text-muted-foreground",
} as const;

export default function SetReportView({ report: r, workoutId, onUseReps, onAgain }: Props) {
  const { user } = useAuth();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const save = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase.from("form_reports").insert({
      user_id: user.id,
      workout_id: workoutId ?? null,
      exercise_id: r.exerciseId,
      exercise_name: r.exerciseName,
      camera_view: r.view,
      reps: r.reps,
      confidence: r.confidence,
      report: r as unknown as Record<string, unknown>,
    });
    setSaving(false);
    if (error) showError(error.message);
    else {
      setSaved(true);
      showSuccess("Report saved (no video stored)");
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="text-xs font-bold uppercase tracking-widest text-primary">Technique report</div>
        <h3 className="text-3xl font-extrabold uppercase leading-tight">{r.exerciseName}</h3>
      </div>

      {r.stoppedForPain && (
        <div className="flex gap-3 rounded-2xl border border-destructive bg-destructive/15 p-4 text-sm">
          <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
          <p>
            You stopped because of pain or discomfort. Good call — don't continue this exercise through pain. If it persists, speak to a
            qualified medical professional. This app can't diagnose injuries.
          </p>
        </div>
      )}

      <div className="grid grid-cols-3 gap-2">
        <Stat label="Reps" value={String(r.reps)} />
        <Stat label="Avg range" value={r.reps ? `${r.avgRom}°` : "—"} />
        <Stat label="Confidence" value={r.confidenceLevel} accent={r.confidenceLevel === "high" ? "text-primary" : "text-ember"} />
      </div>

      {r.inconclusive && (
        <p className="rounded-2xl bg-secondary p-3 text-sm">
          <b>Your technique assessment is inconclusive. Reposition the camera for a better assessment.</b>{" "}
          {r.reps === 0
            ? "No complete reps were detected. Check the camera position instructions and make sure all required joints stay visible."
            : "Tracking quality was too low, so technique notes are withheld. Rep count and range are shown as measured but may be inaccurate."}
        </p>
      )}

      {r.reps > 0 && (
        <div className="grid grid-cols-2 gap-2 text-sm">
          <Stat label="Lowering/lengthening" value={`${r.avgEccSec}s`} small />
          <Stat label="Lifting/shortening" value={`${r.avgConSec}s`} small />
          <Stat label="Range consistency" value={r.romConsistencyPct == null ? "needs 3+ reps" : `${r.romConsistencyPct}%`} small />
          <Stat label="Partial attempts" value={String(r.partialAttempts)} small />
        </div>
      )}

      <section className="space-y-2">
        <h4 className="text-xl font-bold uppercase">Worth checking</h4>
        <p className="text-xs text-muted-foreground">
          Automated suggestions based on unvalidated thresholds. They are prompts to look at your own form, not confirmed faults.
        </p>
        {r.inconclusive && r.findings.every((f) => f.id === "inconclusive") ? null : r.findings.length === 0 ? (
          <p className="rounded-2xl border p-3 text-sm text-muted-foreground">
            No issues were flagged for the movements this app checks. That doesn't mean the technique is perfect or risk-free — a camera
            can't see load, joint stress or pain.
          </p>
        ) : (
          r.findings.map((f) => (
            <div key={f.id} className={cn("space-y-1 rounded-2xl border bg-card p-3", SEV[f.severity])}>
              <div className="flex items-start justify-between gap-2">
                <div className="font-medium text-foreground">{f.message}</div>
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold uppercase text-foreground">
                  {f.basis === "observed" ? <Eye className="h-3 w-3" /> : <Lightbulb className="h-3 w-3" />}
                  {f.basis}
                </span>
              </div>
              {f.detail && <p className="text-xs text-muted-foreground">{f.detail}</p>}
              <p className="text-[11px] text-muted-foreground">
                {f.reps.length ? `Reps ${f.reps.join(", ")} · ` : ""}confidence {Math.round(f.confidence * 100)}%
              </p>
            </div>
          ))
        )}
      </section>

      {r.perRep.length > 0 && (
        <section className="space-y-2">
          <h4 className="text-xl font-bold uppercase">Rep by rep</h4>
          <div className="overflow-hidden rounded-2xl border text-sm">
            <div className="grid grid-cols-5 bg-secondary px-3 py-2 text-[11px] uppercase text-muted-foreground">
              <span>Rep</span><span>Range</span><span>Down/Up</span><span>Conf</span><span>Flags</span>
            </div>
            {r.perRep.map((p) => (
              <div key={p.index} className="grid grid-cols-5 border-t px-3 py-2">
                <span>{p.index}</span>
                <span>{p.rom}°</span>
                <span>{p.eccSec}/{p.conSec}s</span>
                <span>{Math.round(p.conf * 100)}%</span>
                <span className={p.issues ? "text-ember" : "text-muted-foreground"}>
                  {p.conf < 0.6 ? "n/a" : p.issues || "—"}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {r.viewLimits?.length > 0 && (
        <div className="rounded-2xl border border-ember/60 p-3 text-xs text-muted-foreground">
          <div className="mb-1 font-bold uppercase tracking-widest text-ember">Limits of this camera view</div>
          <ul className="list-disc space-y-1 pl-4">
            {r.viewLimits.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}

      <p className="rounded-2xl border p-3 text-xs leading-relaxed text-muted-foreground">
        <b className="text-foreground">How to read this:</b> All thresholds are unvalidated against real exercise footage. "Observed" items are measured directly from your pose. "Inferred" items are
        interpretations and less certain. {r.limits} This is not a medical assessment or injury diagnosis, and no exercise can be declared
        safe from video. Stop if anything hurts.
      </p>

      <div className="space-y-2">
        {onUseReps && r.reps > 0 && (
          <Button className="h-12 w-full rounded-xl font-bold" onClick={() => onUseReps(r.reps)}>
            Use {r.reps} reps in my set log{r.inconclusive ? " (check the count)" : ""}
          </Button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" className="rounded-xl" disabled={saving || saved} onClick={save}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : saved ? <Check className="mr-2 h-4 w-4" /> : null}
            {saved ? "Saved" : "Save report"}
          </Button>
          <Button variant="outline" className="rounded-xl" onClick={onAgain}>
            Another set
          </Button>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, accent, small }: { label: string; value: string; accent?: string; small?: boolean }) {
  return (
    <div className="rounded-2xl bg-secondary p-3">
      <div className="text-[11px] uppercase text-muted-foreground">{label}</div>
      <div className={cn("font-display font-bold uppercase", small ? "text-xl" : "text-3xl", accent)}>{value}</div>
    </div>
  );
}
