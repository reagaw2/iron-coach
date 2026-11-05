import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useCoachMessages, useDailyLogs, useExercises, useFoodLogs, useMissed, useSets, useWorkouts } from "@/lib/api";
import { buildInsights, todayStr } from "@/lib/engine";
import { supabase } from "@/integrations/supabase/client";
import { ageBand, greeting, hookFor } from "@/lib/coachVoice";

const SEEN_EVENT = "coach-seen";
const seenKey = (uid: string) => `coach:seen:${uid}`;
const nudgeKey = (uid: string) => `coach:nudge:${uid}`;
const DEDUPE_DAYS = 3;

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
 * Opens a casual conversation from the app's rule-based findings (one short check-in a day, never the same topic
 * twice in 3 days, nothing while earlier messages are unread) and counts coach messages the student hasn't read yet.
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

  // One short check-in per day (a greeting, then a one-line hook). The details come once the student replies.
  useEffect(() => {
    if (!uid || !messages || !insights || seen === null || running.current) return;
    const today = todayStr();
    try {
      if (localStorage.getItem(nudgeKey(uid)) === today) return;
    } catch {
      return;
    }
    // Don't pile on: wait while earlier coach messages are still unread.
    const hasUnread = messages.some((m) => m.role === "assistant" && ms(m.created_at) > seen);
    if (hasUnread) return;
    try {
      localStorage.setItem(nudgeKey(uid), today);
    } catch {
      return;
    }

    const band = ageBand(profile?.age);
    const cutoff = Date.now() - DEDUPE_DAYS * 864e5;
    const sent = new Set(messages.filter((m) => m.role === "assistant" && ms(m.created_at) > cutoff).map((m) => m.content));
    const topics = insights.filter((i) => i.level !== "good" && i.tag);

    // The first topic that hasn't been raised this week. Low-volume muscles are grouped into one line.
    let hook: string | null = null;
    for (const i of topics) {
      const subjects =
        i.tag === "low_volume"
          ? topics.filter((t) => t.tag === "low_volume").map((t) => t.subject ?? "")
          : i.tag === "neglected"
            ? (i.subject ?? "").split(", ")
            : [];
      const text = hookFor(i, band, subjects.filter(Boolean));
      if (!sent.has(text)) {
        hook = text;
        break;
      }
    }
    if (!hook) return;

    const now = new Date();
    const dayIndex = Math.floor(now.getTime() / 864e5);
    const opener = greeting(profile?.display_name, profile?.age, now.getHours(), dayIndex);
    const lines = [opener, hook];

    running.current = true;
    (async () => {
      try {
        for (let n = 0; n < lines.length; n++) {
          if (n > 0) await new Promise((r) => setTimeout(r, 1500));
          const { error } = await supabase.from("coach_messages").insert({ user_id: uid, role: "assistant", content: lines[n] });
          if (error) throw new Error(error.message);
        }
      } catch (e) {
        console.error("[coach-inbox] could not save coach messages", e);
      } finally {
        running.current = false;
        qc.invalidateQueries({ queryKey: ["coach_messages"] });
      }
    })();
  }, [uid, messages, insights, seen, qc, profile]);

  const unread = useMemo(
    () => (seen === null ? 0 : (messages ?? []).filter((m) => m.role === "assistant" && ms(m.created_at) > seen).length),
    [messages, seen],
  );

  return { unread };
}
