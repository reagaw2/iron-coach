import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Droplets, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCustomFoods, useDailyLogs, useFoodLogs, useFoods, type CustomFood } from "@/lib/api";
import { cap, nutritionTargets, todayStr } from "@/lib/engine";
import type { FoodItem } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Chip } from "@/components/ProfileSections";
import { showError } from "@/utils/toast";
import FoodScanDialog from "./FoodScanDialog";

const MEALS = ["breakfast", "lunch", "dinner", "snack"];

function Macro({ label, value, target, unit }: { label: string; value: number; target: number; unit: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground">
          <span className="font-display text-xl font-bold text-foreground">{Math.round(value)}</span> / {target} {unit}
        </span>
      </div>
      <Progress value={Math.min(100, (value / Math.max(target, 1)) * 100)} className="h-2.5 bg-secondary" />
    </div>
  );
}

export default function NutritionTab() {
  const { user, profile } = useAuth();
  const qc = useQueryClient();
  const date = todayStr();
  const { data: logs } = useFoodLogs(14);
  const { data: foods } = useFoods();
  const { data: myFoods } = useCustomFoods();
  const { data: daily } = useDailyLogs(14);
  const [open, setOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [q, setQ] = useState("");
  const [region, setRegion] = useState<string | null>(null);
  const [meal, setMeal] = useState("lunch");
  const [servings, setServings] = useState("1");
  const [custom, setCustom] = useState({ name: "", calories: "", protein: "", carbs: "", fat: "" });

  const t = profile ? nutritionTargets(profile) : null;
  const today = (logs ?? []).filter((l) => l.logged_on === date);
  const sum = (k: "calories" | "protein" | "carbs" | "fat") => today.reduce((a, l) => a + l[k], 0);
  const water = (daily ?? []).find((d) => d.log_date === date)?.water_ml ?? 0;

  const refresh = () => qc.invalidateQueries({ queryKey: ["food_logs"] });

  const add = async (f: { name: string; calories: number; protein: number; carbs: number; fat: number }, qty: number) => {
    if (!user) return;
    if (!Number.isFinite(qty) || qty <= 0 || qty > 20) return showError("Servings must be between 0 and 20.");
    const { error } = await supabase.from("food_logs").insert({
      user_id: user.id,
      logged_on: date,
      meal,
      name: f.name,
      quantity: qty,
      calories: Math.round(f.calories * qty),
      protein: Math.round(f.protein * qty * 10) / 10,
      carbs: Math.round(f.carbs * qty * 10) / 10,
      fat: Math.round(f.fat * qty * 10) / 10,
    });
    if (error) return showError(error.message);
    refresh();
  };

  const refreshMine = () => qc.invalidateQueries({ queryKey: ["custom_foods"] });

  // Saves the food to "My foods" (updating it if the name already exists), then logs it.
  const addCustom = async () => {
    const n = (v: string) => Number(v) || 0;
    const name = custom.name.trim();
    if (!user || !name) return showError("Give the food a name.");
    const macros = { calories: n(custom.calories), protein: n(custom.protein), carbs: n(custom.carbs), fat: n(custom.fat) };
    const existing = (myFoods ?? []).find((f) => f.name.toLowerCase() === name.toLowerCase());
    const { error } = existing
      ? await supabase.from("custom_foods").update({ name, ...macros, last_used_at: new Date().toISOString() }).eq("id", existing.id)
      : await supabase.from("custom_foods").insert({ user_id: user.id, name, ...macros });
    if (error) return showError(error.message);
    refreshMine();
    await add({ name, ...macros }, Number(servings));
    setCustom({ name: "", calories: "", protein: "", carbs: "", fat: "" });
    setOpen(false);
  };

  const logMine = async (f: CustomFood) => {
    await add(f, Number(servings));
    await supabase.from("custom_foods").update({ last_used_at: new Date().toISOString() }).eq("id", f.id);
    refreshMine();
  };

  const editMine = (f: CustomFood) =>
    setCustom({ name: f.name, calories: String(f.calories), protein: String(f.protein), carbs: String(f.carbs), fat: String(f.fat) });

  const delMine = async (id: string) => {
    const { error } = await supabase.from("custom_foods").delete().eq("id", id);
    if (error) return showError(error.message);
    refreshMine();
  };

  const del = async (id: string) => {
    const { error } = await supabase.from("food_logs").delete().eq("id", id);
    if (error) return showError(error.message);
    refresh();
  };

  const addWater = async (ml: number) => {
    if (!user) return;
    const { error } = await supabase.from("daily_logs").upsert({ user_id: user.id, log_date: date, water_ml: Math.max(0, water + ml) }, { onConflict: "user_id,log_date" });
    if (error) return showError(error.message);
    qc.invalidateQueries({ queryKey: ["daily_logs"] });
  };

  const filtered = useMemo(
    () => (foods ?? []).filter((f) => f.name.toLowerCase().includes(q.toLowerCase()) && (!region || f.region === region)),
    [foods, q, region]
  );

  const mineFiltered = (myFoods ?? []).filter((f) => f.name.toLowerCase().includes(q.toLowerCase()));

  const remainingProtein = t ? Math.max(0, t.protein - sum("protein")) : 0;
  const suggestions = useMemo<FoodItem[]>(
    () =>
      [...(foods ?? [])]
        .filter((f) => f.protein >= 12)
        .sort((a, b) => b.protein / b.calories - a.protein / a.calories)
        .slice(0, 5),
    [foods]
  );

  if (!t) return null;
  const regions = [...new Set((foods ?? []).map((f) => f.region))];

  return (
    <div className="space-y-4">
      <section className="space-y-4 rounded-3xl border bg-card p-5">
        <div className="flex items-end justify-between">
          <h3 className="text-2xl font-bold uppercase">Today</h3>
          <div className="text-right">
            <div className="font-display text-4xl font-bold text-primary">{Math.round(sum("calories"))}</div>
            <div className="text-xs text-muted-foreground">of {t.calories} kcal</div>
          </div>
        </div>
        <Progress value={Math.min(100, (sum("calories") / t.calories) * 100)} className="h-3 bg-secondary" />
        <Macro label="Protein" value={sum("protein")} target={t.protein} unit="g" />
        <Macro label="Carbohydrates" value={sum("carbs")} target={t.carbs} unit="g" />
        <Macro label="Fats" value={sum("fat")} target={t.fat} unit="g" />
        <p className="text-xs text-muted-foreground">
          Targets are estimates: Mifflin-St Jeor resting energy ({t.bmr} kcal) × your activity level ({t.tdee} kcal maintenance){(profile?.target_weight_kg ?? 0) > (profile?.weight_kg ?? 0) ? " + ~300 kcal for gradual gain (aim for roughly 0.25-0.5% of body weight per week)" : ""}. Protein ≈ 1.8 g/kg. Adjust using your real weight trend over 2-3 weeks.
        </p>
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-2xl font-bold uppercase">
            <Droplets className="h-5 w-5 text-primary" /> Water
          </h3>
          <span className="font-display text-xl font-bold">
            {(water / 1000).toFixed(2)} <span className="text-muted-foreground">/ {(t.water / 1000).toFixed(1)} L</span>
          </span>
        </div>
        <Progress value={Math.min(100, (water / t.water) * 100)} className="h-2.5 bg-secondary" />
        <div className="flex gap-2">
          <Button variant="secondary" className="flex-1 rounded-xl" onClick={() => addWater(250)}>+250 ml</Button>
          <Button variant="secondary" className="flex-1 rounded-xl" onClick={() => addWater(500)}>+500 ml</Button>
          <Button variant="outline" className="rounded-xl" onClick={() => addWater(-250)} disabled={water === 0}>−250</Button>
        </div>
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <div className="flex items-center justify-between">
          <h3 className="text-2xl font-bold uppercase">Meals</h3>
          <div className="flex gap-2">
            <Button variant="secondary" className="rounded-xl font-bold" onClick={() => setScanOpen(true)}>
              <Camera className="mr-1.5 h-4 w-4" /> Scan
            </Button>
            <Button className="rounded-xl font-bold" onClick={() => setOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> Add food
            </Button>
          </div>
        </div>
        {today.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing logged today.</p>
        ) : (
          MEALS.map((m) => {
            const items = today.filter((l) => l.meal === m);
            if (!items.length) return null;
            return (
              <div key={m} className="space-y-1.5">
                <div className="flex justify-between text-xs font-bold uppercase tracking-widest text-muted-foreground">
                  <span>{m}</span>
                  <span>{Math.round(items.reduce((a, i) => a + i.calories, 0))} kcal</span>
                </div>
                {items.map((i) => (
                  <div key={i.id} className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2">
                    <div>
                      <div className="text-sm font-medium">
                        {i.name} {i.quantity !== 1 && <span className="text-muted-foreground">× {i.quantity}</span>}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {i.calories} kcal · P {i.protein} · C {i.carbs} · F {i.fat}
                      </div>
                    </div>
                    <button onClick={() => del(i.id)} className="text-muted-foreground hover:text-destructive" aria-label="Delete">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            );
          })
        )}
      </section>

      <section className="space-y-3 rounded-3xl border bg-card p-5">
        <h3 className="text-2xl font-bold uppercase">Protein ideas</h3>
        <p className="text-sm text-muted-foreground">
          {remainingProtein > 0 ? `${Math.round(remainingProtein)} g protein still to go today.` : "Protein target hit today."} Most protein per calorie from the food list (affordable staples first):
        </p>
        <ul className="space-y-1.5">
          {suggestions.map((f) => (
            <li key={f.id} className="flex items-center justify-between rounded-xl bg-secondary px-3 py-2 text-sm">
              <span>
                {f.name} <span className="text-xs text-muted-foreground">({f.serving})</span>
              </span>
              <span className="font-bold text-primary">{f.protein} g</span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Food values are approximate averages. Cooking method and portion size change them. Check labels where you can.</p>
      </section>

      <FoodScanDialog open={scanOpen} onOpenChange={setScanOpen} date={date} onSaved={refresh} />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[88vh] overflow-y-auto rounded-3xl">
          <DialogHeader>
            <DialogTitle className="text-3xl font-extrabold uppercase">Add food</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <Select value={meal} onValueChange={setMeal}>
              <SelectTrigger className="rounded-xl">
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
            <Input type="number" inputMode="decimal" step="0.25" value={servings} onChange={(e) => setServings(e.target.value)} className="rounded-xl" aria-label="Servings" placeholder="Servings" />
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search foods (waakye, matooke, eggs…)" value={q} onChange={(e) => setQ(e.target.value)} className="rounded-xl pl-9" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Chip active={!region} onClick={() => setRegion(null)}>All</Chip>
            {regions.map((r) => (
              <Chip key={r} active={region === r} onClick={() => setRegion(region === r ? null : r)}>{r}</Chip>
            ))}
          </div>
          {mineFiltered.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-widest text-primary">My foods</div>
              <div className="max-h-44 space-y-1.5 overflow-y-auto">
                {mineFiltered.map((f) => (
                  <div key={f.id} className="flex items-center gap-1 rounded-xl border border-primary/40 pr-2 hover:border-primary">
                    <button onClick={() => logMine(f)} className="flex flex-1 items-center justify-between p-3 text-left">
                      <div className="text-sm font-medium">{f.name}</div>
                      <div className="text-right text-xs text-muted-foreground">
                        <div className="font-bold text-foreground">{f.calories} kcal</div>P {f.protein} · C {f.carbs} · F {f.fat}
                      </div>
                    </button>
                    <button onClick={() => editMine(f)} className="p-1.5 text-muted-foreground hover:text-primary" aria-label={`Edit ${f.name}`}>
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button onClick={() => delMine(f.id)} className="p-1.5 text-muted-foreground hover:text-destructive" aria-label={`Delete ${f.name}`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {filtered.map((f) => (
              <button key={f.id} onClick={() => add(f, Number(servings))} className="flex w-full items-center justify-between rounded-xl border p-3 text-left hover:border-primary">
                <div>
                  <div className="text-sm font-medium">{f.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {f.serving} · {f.region}
                  </div>
                </div>
                <div className="text-right text-xs text-muted-foreground">
                  <div className="font-bold text-foreground">{f.calories} kcal</div>P {f.protein} · C {f.carbs} · F {f.fat}
                </div>
              </button>
            ))}
            {filtered.length === 0 && mineFiltered.length === 0 && <p className="p-3 text-sm text-muted-foreground">No match. Add it as a custom food below and it'll be saved to My foods.</p>}
          </div>
          <div className="space-y-2 rounded-2xl border border-dashed p-3">
            <div className="text-xs font-bold uppercase tracking-widest text-muted-foreground">New or edited custom food (per serving)</div>
            <Input placeholder="Name" value={custom.name} onChange={(e) => setCustom({ ...custom, name: e.target.value })} className="rounded-xl" maxLength={80} />
            <div className="grid grid-cols-4 gap-2">
              {(["calories", "protein", "carbs", "fat"] as const).map((k) => (
                <Input key={k} type="number" inputMode="decimal" placeholder={k === "calories" ? "kcal" : k[0].toUpperCase()} value={custom[k]} onChange={(e) => setCustom({ ...custom, [k]: e.target.value })} className="rounded-xl px-2" aria-label={k} />
              ))}
            </div>
            <Button variant="secondary" className="w-full rounded-xl" onClick={addCustom}>Save to My foods and log</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
