import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, Loader2, LogOut, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { generateAndSaveProgram, useExercises } from "@/lib/api";
import type { Profile as ProfileT } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  BasicsSection,
  EquipmentSection,
  GoalsSection,
  HealthSection,
  ScheduleSection,
  type Draft,
} from "@/components/ProfileSections";
import { showError, showSuccess } from "@/utils/toast";

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 rounded-3xl border bg-card p-5">
      <h2 className="text-2xl font-bold uppercase">{title}</h2>
      {children}
    </section>
  );
}

export default function Profile() {
  const { user, profile, refreshProfile, signOut } = useAuth();
  const qc = useQueryClient();
  const { data: exercises } = useExercises();
  const [draft, setDraft] = useState<Draft>(profile ?? {});
  const [saving, setSaving] = useState(false);
  const [regen, setRegen] = useState(false);
  const patch = (p: Draft) => setDraft((d) => ({ ...d, ...p }));

  const save = async (regenerate = false) => {
    if (!user) return;
    regenerate ? setRegen(true) : setSaving(true);
    try {
      const row = { ...draft, id: user.id, updated_at: new Date().toISOString() };
      const { error } = await supabase.from("profiles").upsert(row);
      if (error) throw error;
      if (regenerate && exercises) {
        await generateAndSaveProgram(user.id, row as ProfileT, exercises);
        await qc.invalidateQueries({ queryKey: ["program"] });
      }
      await refreshProfile();
      showSuccess(regenerate ? "Profile saved and programme rebuilt" : "Profile saved");
    } catch (e) {
      showError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
      setRegen(false);
    }
  };

  const toggleReminders = async (on: boolean) => {
    if (on && "Notification" in window) {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return showError("Notifications are blocked in your browser settings.");
    }
    patch({ reminders_enabled: on });
  };

  return (
    <div className="animate-fade-up space-y-5">
      <div>
        <h1 className="text-5xl font-extrabold uppercase leading-none">Profile</h1>
        <p className="mt-1 text-sm text-muted-foreground">{user?.email}</p>
      </div>

      <Block title="Basics">
        <BasicsSection value={draft} onChange={patch} />
      </Block>
      <Block title="Goals">
        <GoalsSection value={draft} onChange={patch} />
      </Block>
      <Block title="Schedule">
        <ScheduleSection value={draft} onChange={patch} />
      </Block>
      <Block title="Equipment">
        <EquipmentSection value={draft} onChange={patch} />
      </Block>
      <Block title="Health & diet">
        <HealthSection value={draft} onChange={patch} />
      </Block>

      <Block title="Reminders">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <Label className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-primary" /> Training-day reminders
            </Label>
            <p className="text-xs text-muted-foreground">
              Shows a browser notification when you open GYMBUDDY AI on a training day you haven't trained. Background push while the app is closed needs a push service, which isn't configured yet.
            </p>
          </div>
          <Switch checked={!!draft.reminders_enabled} onCheckedChange={toggleReminders} />
        </div>
      </Block>

      <div className="sticky bottom-24 z-10 flex flex-col gap-3 rounded-3xl border bg-card/95 p-4 backdrop-blur sm:flex-row md:bottom-4">
        <Button className="h-12 flex-1 rounded-xl font-bold" disabled={saving || regen} onClick={() => save(false)}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save changes
        </Button>
        <Button variant="secondary" className="h-12 flex-1 rounded-xl" disabled={saving || regen || !exercises} onClick={() => save(true)}>
          {regen ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
          Save & rebuild programme
        </Button>
      </div>

      <Button variant="outline" className="h-12 w-full rounded-xl" onClick={signOut}>
        <LogOut className="mr-2 h-4 w-4" /> Sign out
      </Button>
    </div>
  );
}
