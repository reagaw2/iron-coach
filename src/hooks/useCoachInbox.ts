import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useCoachMessages, useDailyLogs, useExercises, useFoodLogs, useMissed, useSets, useWorkouts } from "@/lib/api";
import { buildInsights, todayStr } from "@/lib/engine";
import { supabase } from "@/integrations/supabase/client";

const SEEN_EVENT = "coach-seen";
const seenKey = (uid: string) => `coach:seen:${uid}`;
const nudgeKey = (uid: string) => `coach:nudge:${uid}`;
const MAX_NUDGES_PER_DAY = 3;
const DEDUPE_DAYS = 7;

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
 * Turns the app's rule-based findings into casual coach chat messages (at most a few per day, never repeating
 * a message already sent this week) and reports how many coach messages the student hasn't read yet.
 */
export function useCoachInbox() {
  const { user, profile } = useAuth();
  const qc = useQueryClient();
  const uid = user?.id;
  const { data: messages } = useCoachMessages();
  const { data: exercises } = useExercises();
  const { data: sets } = useSets(120);
  const { data: workouts } = useWorkouts(120);
  const { data: missed } = useMissed();
  const { data: food } = useFoodLogs(14);
  const { data: logs } = useDailyLogs(14);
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

  const insights = useMemo(
    () =>
      profile && exercises && sets && workouts && missed && food && logs
        ? buildInsights({ profile, exercises, sets, workouts, missed, foodLogs: food, todayLog: logs.find((l) => l.log_date === todayStr()) })
        : null,
    [profile, exercises, sets, workouts, missed, food, logs],
  );

  // Send today's nudges once per day per device.
  useEffect(() => {
    if (!uid || !messages || !insights || seen === null || running.current) return;
    const today = todayStr();
    try {
      if (localStorage.getItem(nudgeKey(uid)) === today) return;
      localStorage.setItem(nudgeKey(uid), today);
    } catch {
      return;
    }
    const cutoff = Date.now() - DEDUPE_DAYS * 864e5;
    const already = new Set(messages.filter((m) => m.role === "assistant" && ms(m.created_at) > cutoff).map((m) => m.content));
    const order = { warn: 0, info: 1, good: 2 } as const;
    const fresh = insights
      .filter((i) => i.level !== "good" && i.chat)
      .sort((a, b) => order[a.level] - order[b.level])
      .map((i) => i.chat as string)
      .filter((t) => !already.has(t))
      .slice(0, MAX_NUDGES_PER_DAY);
    if (!fresh.length) return;

    running.current = true;
    (async () => {
      try {
        for (const content of fresh) {
          const { error } = await supabase.from("coach_messages").insert({ user_id: uid, role: "assistant", content });
          if (error) throw new Error(error.message);
        }
      } catch (e) {
        console.error("[coach-inbox] could not save coach messages", e);
      } finally {
        running.current = false;
        qc.invalidateQueries({ queryKey: ["coach_messages"] });
      }
    })();
  }, [uid, messages, insights, seen, qc]);

  const unread = useMemo(
    () => (seen === null ? 0 : (messages ?? []).filter((m) => m.role === "assistant" && ms(m.created_at) > seen).length),
    [messages, seen],
  );

  return { unread };
}
