import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useMeasurements } from "@/lib/api";
import { todayStr } from "@/lib/engine";
import { cmToDisplay, kgToDisplay, lLabel, wLabel } from "@/lib/units";
import type { Measurement } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UnitNumber } from "@/components/ProfileSections";
import { tooltipStyle } from "./StrengthTab";
import { showError, showSuccess } from "@/utils/toast";

type Field = keyof Omit<Measurement, "id" | "measured_on">;
const FIELDS: { key: Field; label: string; kind: "weight" | "length" }[] = [
  { key: "weight_kg", label: "Body weight", kind: "weight" },
  { key: "chest_cm", label: "Chest", kind: "length" },
  { key: "upper_arm_cm", label: "Upper arm", kind: "length" },
  { key: "forearm_cm", label: "Forearm", kind: "length" },
  { key: "shoulders_cm", label: "Shoulders", kind: "length" },
  { key: "waist_cm", label: "Waist", kind: "length" },
  { key: "thigh_cm", label: "Thigh", kind: "length" },
  { key: "calf_cm", label: "Calf", kind: "length" },
  { key: "neck_cm", label: "Neck", kind: "length" },
];

interface Photo {
  id: string;
  taken_on: string;
  path: string;
  note: string | null;
}

export default function BodyTab() {
  const { user, profile, refreshProfile } = useAuth();
  const units = profile?.units ?? "metric";
  const qc = useQueryClient();
  const { data: meas } = useMeasurements();
  const [date, setDate] = useState(todayStr());
  const [vals, setVals] = useState<Partial<Record<Field, number | null>>>({});
  const [saving, setSaving] = useState(false);
  const [chartKey, setChartKey] = useState<Field>("weight_kg");
  const [uploading, setUploading] = useState(false);
  const [cmpA, setCmpA] = useState<string>("");
  const [cmpB, setCmpB] = useState<string>("");

  const photosQ = useQuery({
    queryKey: ["photos", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("progress_photos").select("*").order("taken_on", { ascending: false });
      if (error) throw new Error(error.message);
      const rows = data as Photo[];
      if (!rows.length) return [] as (Photo & { url: string })[];
      const { data: signed } = await supabase.storage.from("progress-photos").createSignedUrls(rows.map((r) => r.path), 3600);
      return rows.map((r, i) => ({ ...r, url: signed?.[i]?.signedUrl ?? "" }));
    },
  });
  const photos = photosQ.data ?? [];

  const save = async () => {
    if (!user) return;
    const entries = Object.entries(vals).filter(([, v]) => v != null && Number(v) > 0);
    if (!entries.length) return showError("Enter at least one measurement.");
    setSaving(true);
    const row = { user_id: user.id, measured_on: date, ...Object.fromEntries(entries) };
    const { error } = await supabase.from("body_measurements").insert(row);
    if (!error && vals.weight_kg && date === todayStr()) {
      await supabase.from("profiles").update({ weight_kg: vals.weight_kg }).eq("id", user.id);
      await refreshProfile();
    }
    setSaving(false);
    if (error) return showError(error.message);
    setVals({});
    showSuccess("Measurements saved");
    qc.invalidateQueries({ queryKey: ["measurements"] });
  };

  const upload = async (file: File | undefined) => {
    if (!file || !user) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return showError("Use a JPEG, PNG or WebP image.");
    if (file.size > 8 * 1024 * 1024) return showError("Image must be under 8 MB.");
    setUploading(true);
    const ext = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
    const path = `${user.id}/${crypto.randomUUID()}.${ext}`;
    const up = await supabase.storage.from("progress-photos").upload(path, file, { contentType: file.type });
    if (up.error) {
      setUploading(false);
      return showError(up.error.message);
    }
    const { error } = await supabase.from("progress_photos").insert({ user_id: user.id, path, taken_on: date });
    setUploading(false);
    if (error) return showError(error.message);
    showSuccess("Photo saved");
    qc.invalidateQueries({ queryKey: ["photos"] });
  };

  const delPhoto = async (p: Photo) => {
    await supabase.storage.from("progress-photos").remove([p.path]);
    await supabase.from("progress_photos").delete().eq("id", p.id);
    qc.invalidateQueries({ queryKey: ["photos"] });
  };

  const f = FIELDS.find((x) => x.key === chartKey)!;
  const conv = (v: number) => (f.kind === "weight" ? kgToDisplay(v, units) : cmToDisplay(v, units));
  const series = (meas ?? []).filter((m) => m[chartKey] != null).map((m) => ({ date: format(parseISO(m.measured_on), "d MMM"), v: conv(m[chartKey] as number) }));
  const unitLbl = f.kind === "weight" ? wLabel(units) : lLabel(units);
  const photoA = photos.find((p) => p.id === cmpA);
  const photoB = photos.find((p) => p.id === cmpB);

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-3xl border bg-card p-5">
        <h3 className="text-2xl font-bold uppercase">Log measurements</h3>
        <Input type="date" max={todayStr()} value={date} onChange={(e) => setDate(e.target.value)} className="h-12 rounded-xl" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {FIELDS.map((fl) => (
            <UnitNumber key={fl.key} label={fl.label} kind={fl.kind} units={units} metric={vals[fl.key] ?? null} onMetric={(v) => setVals((s) => ({ ...s, [fl.key]: v }))} />
          ))}
        </div>
        <Button className="h-12 w-full rounded-xl font-bold" disabled={saving} onClick={save}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save measurements
        </Button>
        <p className="text-xs text-muted-foreground">Measure the same way each time: same time of day, relaxed, tape level. Tape measurements and body weight are measured data. They don't tell you muscle mass directly: arm growth may include fat, water or measuring error.</p>
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-2xl font-bold uppercase">History</h3>
          <Select value={chartKey} onValueChange={(v) => setChartKey(v as Field)}>
            <SelectTrigger className="h-10 w-40 rounded-xl">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FIELDS.map((x) => (
                <SelectItem key={x.key} value={x.key}>
                  {x.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {series.length < 2 ? (
          <p className="text-sm text-muted-foreground">{series.length === 0 ? "No entries for this measurement yet." : "One entry so far. Add another to see a trend."}</p>
        ) : (
          <>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={series}>
                  <CartesianGrid stroke="hsl(225 20% 21%)" vertical={false} />
                  <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                  <YAxis stroke="#94a3b8" fontSize={11} domain={["auto", "auto"]} width={40} />
                  <Tooltip contentStyle={tooltipStyle} formatter={(v: number) => [`${v} ${unitLbl}`, f.label]} />
                  <Line type="monotone" dataKey="v" stroke="#B6F23C" strokeWidth={3} dot={{ r: 4, fill: "#B6F23C" }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
            <p className="text-sm text-muted-foreground">
              Change since first entry:{" "}
              <span className="font-bold text-foreground">
                {Math.round((series[series.length - 1].v - series[0].v) * 10) / 10 > 0 ? "+" : ""}
                {Math.round((series[series.length - 1].v - series[0].v) * 10) / 10} {unitLbl}
              </span>
            </p>
          </>
        )}
      </section>

      <section className="space-y-4 rounded-3xl border bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-2xl font-bold uppercase">Progress photos</h3>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground">
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />} Add photo
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={uploading} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        </div>
        <p className="text-xs text-muted-foreground">Photos are private to your account and dated using the date picker above. Use the same lighting, pose and distance. Photos show appearance, not a muscle-mass measurement.</p>
        {photos.length === 0 ? (
          <p className="text-sm text-muted-foreground">No photos yet.</p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-2 md:grid-cols-4">
              {photos.map((p) => (
                <div key={p.id} className="group relative overflow-hidden rounded-2xl border">
                  <img src={p.url} alt={`Progress ${p.taken_on}`} className="aspect-[3/4] w-full object-cover" loading="lazy" />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-background/85 px-2 py-1 text-[11px]">
                    {format(parseISO(p.taken_on), "d MMM yy")}
                    <button onClick={() => delPhoto(p)} aria-label="Delete photo" className="text-muted-foreground hover:text-destructive">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            {photos.length >= 2 && (
              <div className="space-y-3">
                <h4 className="font-display text-xl font-bold uppercase text-primary">Compare</h4>
                <div className="grid grid-cols-2 gap-3">
                  {[{ v: cmpA, s: setCmpA, p: photoA }, { v: cmpB, s: setCmpB, p: photoB }].map((c, i) => (
                    <div key={i} className="space-y-2">
                      <Select value={c.v} onValueChange={c.s}>
                        <SelectTrigger className="rounded-xl">
                          <SelectValue placeholder={i === 0 ? "Before" : "After"} />
                        </SelectTrigger>
                        <SelectContent>
                          {photos.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {format(parseISO(p.taken_on), "d MMM yyyy")}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {c.p && <img src={c.p.url} alt="Comparison" className="aspect-[3/4] w-full rounded-2xl object-cover" />}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
