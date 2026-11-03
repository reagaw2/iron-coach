import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, Search } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useExercises } from "@/lib/api";
import { MUSCLES, cap, hasEquipment } from "@/lib/engine";
import type { Exercise } from "@/lib/types";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Chip } from "@/components/ProfileSections";
import ExerciseDetail from "@/components/ExerciseDetail";

export default function Library() {
  const { profile } = useAuth();
  const { data, isLoading } = useExercises();
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState<string | null>(null);
  const [mine, setMine] = useState(true);
  const [open, setOpen] = useState<Exercise | null>(null);

  const list = useMemo(
    () =>
      (data ?? []).filter(
        (e) =>
          e.name.toLowerCase().includes(q.toLowerCase()) &&
          (!muscle || e.primary_muscle === muscle) &&
          (!mine || hasEquipment(e, profile?.equipment ?? []))
      ),
    [data, q, muscle, mine, profile]
  );

  return (
    <div className="animate-fade-up space-y-5">
      <Link to="/train" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-primary">
        <ArrowLeft className="h-4 w-4" /> Train
      </Link>
      <h1 className="text-5xl font-extrabold uppercase leading-none">Exercise library</h1>
      <div className="relative">
        <Search className="absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input placeholder="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} className="h-12 rounded-2xl pl-11" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Chip active={!muscle} onClick={() => setMuscle(null)}>
          All
        </Chip>
        {MUSCLES.map((m) => (
          <Chip key={m} active={muscle === m} onClick={() => setMuscle(muscle === m ? null : m)}>
            {cap(m)}
          </Chip>
        ))}
      </div>
      <label className="flex items-center gap-3 text-sm text-muted-foreground">
        <Switch checked={mine} onCheckedChange={setMine} /> Only exercises my equipment supports
      </label>
      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      ) : list.length === 0 ? (
        <p className="rounded-2xl border p-6 text-center text-muted-foreground">No exercises match those filters.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {list.map((e) => (
            <button key={e.id} onClick={() => setOpen(e)} className="rounded-2xl border bg-card p-4 text-left transition-colors hover:border-primary">
              <div className="font-display text-2xl font-bold uppercase leading-tight">{e.name}</div>
              <div className="mt-1 text-sm text-muted-foreground">
                {cap(e.primary_muscle)} · {e.equipment.replace(/_/g, " ").replace(/,/g, " + ")}
              </div>
            </button>
          ))}
        </div>
      )}
      <ExerciseDetail exercise={open} onClose={() => setOpen(null)} />
    </div>
  );
}
