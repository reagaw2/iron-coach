import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { showError } from "@/utils/toast";

export const MISS_REASONS = [
  { id: "illness", label: "Illness", genuine: true },
  { id: "injury", label: "Injury / pain", genuine: true },
  { id: "recovery", label: "Needed recovery", genuine: true },
  { id: "work_or_family", label: "Work or family obligation", genuine: true },
  { id: "travel", label: "Travel", genuine: true },
  { id: "time", label: "Didn't make time", genuine: false },
  { id: "motivation", label: "Couldn't be bothered", genuine: false },
  { id: "other", label: "Other", genuine: true },
];

export default function MissedDialog({ dates, onClose, title, description }: { dates: string[]; onClose: () => void; title?: string; description?: string }) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const [category, setCategory] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const date = dates[0];

  const save = async () => {
    if (!user || !category || !date) return;
    setBusy(true);
    const { error } = await supabase.from("missed_workouts").insert({ user_id: user.id, missed_on: date, category, note: note.trim() || null });
    setBusy(false);
    if (error) return showError(error.message);
    setCategory(null);
    setNote("");
    await qc.invalidateQueries({ queryKey: ["missed"] });
    if (dates.length <= 1) onClose();
  };

  return (
    <Dialog open={dates.length > 0} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="rounded-3xl">
        <DialogHeader>
          <DialogTitle className="text-3xl font-extrabold uppercase">{title ?? "Your session slipped"}</DialogTitle>
          <DialogDescription>
            {description ?? `Your session was due around ${date ? format(parseISO(date), "EEEE d MMMM") : "recently"} and didn't happen. No judgement. Tell me why and I'll move it to the next good day. Be honest, since the pattern matters more than the single miss.`}
          </DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-2">
          {MISS_REASONS.map((r) => (
            <button
              key={r.id}
              onClick={() => setCategory(r.id)}
              className={cn("rounded-xl border p-3 text-left text-sm font-medium", category === r.id ? "border-primary bg-primary/10" : "bg-secondary")}
            >
              {r.label}
            </button>
          ))}
        </div>
        <Textarea placeholder="Anything else? (optional)" className="rounded-xl" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        <Button className="h-12 rounded-xl font-bold" disabled={!category || busy} onClick={save}>
          {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Log it{dates.length > 1 ? ` (${dates.length} to review)` : ""}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
