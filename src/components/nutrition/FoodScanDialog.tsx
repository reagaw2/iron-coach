import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { resizeToJpegBase64 } from "@/lib/image";
import { cap } from "@/lib/engine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { showError, showSuccess } from "@/utils/toast";

const MEALS = ["breakfast", "lunch", "dinner", "snack"];

interface Item {
  name: string;
  portion: string;
  calories: string;
  protein: string;
  carbs: string;
  fat: string;
  confidence: "low" | "medium" | "high";
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  date: string;
  onSaved: () => void;
}

const guessMeal = () => {
  const h = new Date().getHours();
  return h < 11 ? "breakfast" : h < 16 ? "lunch" : h < 21 ? "dinner" : "snack";
};

const CONF: Record<Item["confidence"], string> = {
  high: "text-primary",
  medium: "text-muted-foreground",
  low: "text-ember",
};

/** Photo → AI estimate → editable list → saved to the food log. The photo itself is never stored. */
export default function FoodScanDialog({ open, onOpenChange, date, onSaved }: Props) {
  const { user } = useAuth();
  const [preview, setPreview] = useState<string | null>(null);
  const [data, setData] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState<Item[] | null>(null);
  const [note, setNote] = useState("");
  const [meal, setMeal] = useState(guessMeal());
  const [message, setMessage] = useState<string | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);

  const reset = () => {
    setPreview((p) => {
      if (p) URL.revokeObjectURL(p);
      return null;
    });
    setData(null);
    setItems(null);
    setNote("");
    setMessage(null);
    setScanning(false);
    setSaving(false);
  };

  useEffect(() => {
    if (open) setMeal(guessMeal());
    else reset();
  }, [open]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) return showError("Choose a photo.");
    setItems(null);
    setMessage(null);
    try {
      const b64 = await resizeToJpegBase64(file);
      setData(b64);
      setPreview((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(file);
      });
    } catch (e) {
      showError(e instanceof Error ? e.message : "Couldn't read that photo.");
    }
  };

  const scan = async () => {
    if (!data || scanning) return;
    setScanning(true);
    setMessage(null);
    setItems(null);
    try {
      const { data: res, error } = await supabase.functions.invoke("food-scan", { body: { image: data, mediaType: "image/jpeg" } });
      if (error) {
        let msg = "The scan couldn't be completed.";
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const ctx = (error as any).context;
        if (ctx && typeof ctx.json === "function") {
          try {
            msg = (await ctx.json())?.message ?? msg;
          } catch {
            /* ignore */
          }
        }
        throw new Error(msg);
      }
      if (!res?.isFood) {
        setMessage("I couldn't spot any food in that photo. Try a closer, well-lit shot of the plate.");
        return;
      }
      setNote(res.note ?? "");
      setItems(
        (res.items as { name: string; portion: string; calories: number; protein: number; carbs: number; fat: number; confidence: Item["confidence"] }[]).map((i) => ({
          name: i.name,
          portion: i.portion,
          calories: String(Math.round(i.calories)),
          protein: String(i.protein),
          carbs: String(i.carbs),
          fat: String(i.fat),
          confidence: i.confidence,
        })),
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "The scan failed.");
    } finally {
      setScanning(false);
    }
  };

  const update = (idx: number, patch: Partial<Item>) => setItems((cur) => (cur ? cur.map((it, i) => (i === idx ? { ...it, ...patch } : it)) : cur));

  const save = async () => {
    if (!user || !items?.length || saving) return;
    const n = (v: string) => Math.max(0, Number(v) || 0);
    const rows = items
      .filter((i) => i.name.trim())
      .map((i) => ({
        user_id: user.id,
        logged_on: date,
        meal,
        name: i.name.trim().slice(0, 80),
        quantity: 1,
        calories: Math.round(n(i.calories)),
        protein: Math.round(n(i.protein) * 10) / 10,
        carbs: Math.round(n(i.carbs) * 10) / 10,
        fat: Math.round(n(i.fat) * 10) / 10,
      }));
    if (!rows.length) return showError("Add at least one food with a name.");
    setSaving(true);
    const { error } = await supabase.from("food_logs").insert(rows);
    setSaving(false);
    if (error) return showError(error.message);
    showSuccess(`Added ${rows.length} ${rows.length === 1 ? "item" : "items"} to ${meal}.`);
    onSaved();
    onOpenChange(false);
  };

  const total = (items ?? []).reduce((a, i) => a + (Number(i.calories) || 0), 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-3xl">
        <DialogHeader>
          <DialogTitle className="text-3xl font-extrabold uppercase">Scan your meal</DialogTitle>
          <DialogDescription>Take a photo of your food and I'll estimate the nutrients. You can fix anything before saving.</DialogDescription>
        </DialogHeader>

        <input ref={camera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
        <input ref={gallery} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />

        {!preview ? (
          <div className="grid grid-cols-2 gap-3">
            <Button className="h-24 flex-col gap-2 rounded-2xl font-bold" onClick={() => camera.current?.click()}>
              <Camera className="h-6 w-6" /> Take photo
            </Button>
            <Button variant="secondary" className="h-24 flex-col gap-2 rounded-2xl font-bold" onClick={() => gallery.current?.click()}>
              <ImagePlus className="h-6 w-6" /> Choose photo
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <img src={preview} alt="Your meal" className="max-h-56 w-full rounded-2xl object-cover" />
            {!items && (
              <div className="flex gap-2">
                <Button variant="outline" className="rounded-xl" onClick={() => camera.current?.click()} disabled={scanning}>
                  <RefreshCw className="mr-2 h-4 w-4" /> Retake
                </Button>
                <Button className="h-11 flex-1 rounded-xl font-bold" onClick={scan} disabled={scanning}>
                  {scanning && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {scanning ? "Estimating…" : "Estimate nutrients"}
                </Button>
              </div>
            )}
          </div>
        )}

        {message && <p className="rounded-xl border border-ember/60 bg-ember/10 p-3 text-sm">{message}</p>}

        {items && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Estimated · {Math.round(total)} kcal</span>
              <Button variant="ghost" size="sm" className="rounded-full" onClick={() => { setItems(null); }}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Rescan
              </Button>
            </div>
            {items.map((it, idx) => (
              <div key={idx} className="space-y-2 rounded-2xl bg-secondary p-3">
                <div className="flex items-center gap-2">
                  <Input value={it.name} maxLength={80} onChange={(e) => update(idx, { name: e.target.value })} className="rounded-xl font-medium" aria-label="Food name" />
                  <button onClick={() => setItems(items.filter((_, i) => i !== idx))} className="text-muted-foreground hover:text-destructive" aria-label="Remove item">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {it.portion && <>Assumed: {it.portion}. </>}
                  <span className={CONF[it.confidence]}>{cap(it.confidence)} confidence.</span>
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {([["calories", "kcal"], ["protein", "Protein g"], ["carbs", "Carbs g"], ["fat", "Fat g"]] as const).map(([k, label]) => (
                    <label key={k} className="space-y-0.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                      {label}
                      <Input type="number" inputMode="decimal" min={0} value={it[k]} onChange={(e) => update(idx, { [k]: e.target.value })} className="rounded-xl px-2 text-sm text-foreground" />
                    </label>
                  ))}
                </div>
              </div>
            ))}
            {items.length === 0 && <p className="text-sm text-muted-foreground">All items removed. Rescan or close.</p>}
            {note && <p className="text-xs text-muted-foreground">{note}</p>}
            <p className="text-xs text-muted-foreground">These are AI estimates from a photo. Portion size is a guess and hidden ingredients (oil, sugar, sauces) can't be seen. Adjust the numbers if you know better.</p>
            <div className="flex gap-2">
              <Select value={meal} onValueChange={setMeal}>
                <SelectTrigger className="w-36 rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MEALS.map((m) => (
                    <SelectItem key={m} value={m}>
                      {cap(m)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button className="h-10 flex-1 rounded-xl font-bold" onClick={save} disabled={saving || items.length === 0}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Add to log
              </Button>
            </div>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Your photo is sent to the AI for analysis and isn't saved.</p>
      </DialogContent>
    </Dialog>
  );
}
