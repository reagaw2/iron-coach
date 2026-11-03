import { useState } from "react";
import { Camera, ChevronLeft } from "lucide-react";
import FormCoach from "@/components/form/FormCoach";
import { EXERCISES } from "@/lib/form/exercises";
import type { ExerciseDef } from "@/lib/form/types";

export default function FormCheck() {
  const [def, setDef] = useState<ExerciseDef | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="animate-fade-up space-y-5">
      <div>
        <h1 className="text-5xl font-extrabold uppercase leading-none">Form coach</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Point your phone camera at yourself. Pose tracking runs on your device, counts reps and flags technique patterns. It is an aid,
          not a diagnosis.
        </p>
      </div>

      {!def ? (
        <div className="grid gap-3">
          {EXERCISES.map((e) => (
            <button
              key={e.id}
              onClick={() => setDef(e)}
              className="flex items-center justify-between rounded-3xl border bg-card p-4 text-left hover:border-primary"
            >
              <div>
                <div className="font-display text-2xl font-bold uppercase">{e.name}</div>
                <div className="text-xs text-muted-foreground">
                  Best from {e.views[e.defaultView].label.toLowerCase()} · tracks {e.primaryLabel.toLowerCase()}
                </div>
              </div>
              <Camera className="h-6 w-6 text-primary" />
            </button>
          ))}
        </div>
      ) : (
        <>
          <button
            onClick={() => {
              if (busy && !window.confirm("A set is being recorded. Discard it and stop the camera?")) return;
              setBusy(false);
              setDef(null);
            }}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-primary"
          >
            <ChevronLeft className="h-4 w-4" /> All exercises
          </button>
          <h2 className="text-3xl font-bold uppercase">{def.name}</h2>
          <FormCoach key={def.id} def={def} onRunningChange={setBusy} />
        </>
      )}
    </div>
  );
}
