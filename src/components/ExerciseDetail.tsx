import { ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { cap } from "@/lib/engine";
import type { Exercise } from "@/lib/types";

function Part({ title, text }: { title: string; text: string | null }) {
  if (!text) return null;
  return (
    <div>
      <h4 className="font-display text-lg font-bold uppercase text-primary">{title}</h4>
      <p className="text-sm leading-relaxed text-foreground/90">{text}</p>
    </div>
  );
}

export default function ExerciseDetail({ exercise, onClose }: { exercise: Exercise | null; onClose: () => void }) {
  return (
    <Dialog open={!!exercise} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[88vh] overflow-y-auto rounded-3xl">
        {exercise && (
          <>
            <DialogHeader>
              <DialogTitle className="text-3xl font-extrabold uppercase">{exercise.name}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-wrap gap-2">
              <Badge className="rounded-full bg-primary text-primary-foreground">{cap(exercise.primary_muscle)}</Badge>
              {(exercise.secondary_muscles ?? []).map((m) => (
                <Badge key={m} variant="secondary" className="rounded-full">
                  {cap(m)}
                </Badge>
              ))}
              <Badge variant="outline" className="rounded-full">
                {exercise.equipment.replace(/_/g, " ").replace(/,/g, " + ")}
              </Badge>
            </div>
            <div className="space-y-4">
              <Part title="How to do it" text={exercise.instructions} />
              <Part title="Technique cues" text={exercise.technique} />
              <Part title="Common mistakes" text={exercise.common_mistakes} />
              <Part title="Safety" text={exercise.safety} />
              <Part title="Variations" text={exercise.variations} />
              <Part title="Substitutions" text={exercise.substitutions} />
            </div>
            <a
              href={`https://www.youtube.com/results?search_query=${encodeURIComponent(exercise.name + " proper form")}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-secondary px-4 py-3 text-sm font-medium hover:text-primary"
            >
              <ExternalLink className="h-4 w-4" /> Find demonstration videos
            </a>
            <p className="text-xs text-muted-foreground">
              Written guidance only. No demonstration media is bundled, so compare several reputable sources before copying a technique.
            </p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
