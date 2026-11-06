import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useCoachMessages, useMissed, useProgram, useWorkouts } from "@/lib/api";
import { todayStr, unloggedMisses } from "@/lib/engine";
import { nextDayIndex } from "@/lib/schedule";
import { supabase } from "@/integrations/supabase/client";
import { planCheckIn } from "@/lib/coachVoice";

const SEEN_EVENT = "coach-seen";
const seenKey = (uid: string) => `coach:seen:${uid}`;
const nudgeKey = (uid: string) => `coach:checkins:${uid}`;

function readSeen(uid: string | undefined): number | null {
  if (!uid) return null;
  try {
    const v = localStorage.getItem(seenKey(uid));
    return v ? Number(v) : null;
  } catch {
    return null;
  }
}

/** Records that the user has read the coach chat up to this time (ms). */
export function markCoachSeen(uid: string, upTo: number) {
  try {
    if ((readSeen(uid) ?? 0) >= upTo) return;
    localStorage.setItem(seenKey(uid), String(upTo));
    window.dispatchEvent(new Event(SEEN_EVENT));
  } catch {
    /* storage unavailable */
  }
}

function subscribe(cb: () => void) {
  window.addEventListener(SEEN_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(SEEN_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0);

/**
 * Sends one short, schedule-based check-in (ready to train and what time, or what happened to a missed session),
 * never repeats it, waits while earlier messages are unread, and counts unread coach messages.
 */
export function useCoachInbox() {
  const { user, profile } = useAuth();
  const qc = useQueryClient();
  const uid = user?.id;
  const { data: messages } = useCoachMessages();
  const { data: program } = useProgram();
  const { data: workouts } = useWorkouts(120);
  const { data: missed } = useMissed();
  const running = useRef(false);

  const seen = useSyncExternalStore(
    subscribe,
    () => readSeen(uid),
    () => null,
  );

  // First time on this device: don't flag old history as unread.
  useEffect(() => {
    if (!uid || !messages || seen !== null) return;
    const latest = messages.reduce((m, x) => Math.max(m, ms(x.created_at)), 0);
    markCoachSeen(uid, latest || Date.now() - 5 * 60_000);
  }, [uid, messages, seen]);

  useEffect(() => {
    if (!uid || !messages || !workouts || !missed || !profile || program === undefined || seen === null || running.current) return;
    const now = new Date();
    const today = todayStr();
    const schedule = profile.schedule_days ?? [];
    const misses = program ? unloggedMisses(schedule, workouts, missed, program.created_at.slice(0, 10)) : [];
    const nextSession = program && program.program_days.length ? (program.program_days[nextDayIndex(program, workouts)]?.name ?? null) : null;

    const plan = planCheckIn({
      name: profile.display_name,
      age: profile.age,
      now,
      scheduledToday: schedule.includes(now.getDay()),
      doneToday: workouts.some((w) => w.status === "completed" && w.scheduled_date === today),
      inProgress: workouts.some((w) => w.status === "in_progress"),
      nextSession,
      recentMissDate: misses[0] ?? null,
    });
    if (!plan) return;

    // Never while earlier coach messages are unread, and each check-in only once.
    if (messages.some((m) => m.role === "assistant" && ms(m.created_at) > seen)) return;
    const keys = plan.kind === "missed" ? [`miss:${plan.key}`, `day:${today}`] : [`day:${today}`];
    try {
      const done: string[] = JSON.parse(localStorage.getItem(nudgeKey(uid)) ?? "[]");
      if (keys.some((k) => done.includes(k))) return;
      localStorage.setItem(nudgeKey(uid), JSON.stringify([...done, ...keys].slice(-20)));
    } catch {
      return;
    }

    running.current = true;
    (async () => {
      try {
        for (let n = 0; n < plan.lines.length; n++) {
          if (n > 0) await new Promise((r) => setTimeout(r, 1500));
          const { error } = await supabase.from("coach_messages").insert({ user_id: uid, role: "assistant", content: plan.lines[n] });
          if (error) throw new Error(error.message);
        }
      } catch (e) {
        console.error("[coach-inbox] could not save coach messages", e);
      } finally {
        running.current = false;
        qc.invalidateQueries({ queryKey: ["coach_messages"] });
      }
    })();
  }, [uid, messages, workouts, missed, program, seen, qc, profile]);

  const unread = useMemo(
    () => (seen === null ? 0 : (messages ?? []).filter((m) => m.role === "assistant" && ms(m.created_at) > seen).length),
    [messages, seen],
  );

  return { unread };
}
