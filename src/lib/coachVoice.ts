/**
 * Casual chat wording for coach check-ins. Tone adapts to the student's age band only.
 * (Sex is deliberately not used: the app says it is only for calorie estimates.)
 */
export type AgeBand = "young" | "mid" | "older";

export const ageBand = (age: number | null | undefined): AgeBand => (age != null && age < 28 ? "young" : age != null && age >= 45 ? "older" : "mid");

const firstName = (name: string | null | undefined) => (name ?? "").trim().split(/\s+/)[0] ?? "";

/** Opening line. Rotates by day so it doesn't repeat, and uses time of day for the more formal bands. */
export function greeting(name: string | null | undefined, age: number | null | undefined, hour: number, dayIndex: number): string {
  const n = firstName(name);
  const band = ageBand(age);
  const part = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const pick = <T,>(arr: T[]) => arr[Math.abs(dayIndex) % arr.length];
  if (band === "young")
    return pick([`Wassup ${n || "champ"} 👋`, `Yo ${n || "champ"} 👋`, `Ayy ${n || "you"}, you around?`, `Heyyy ${n || "you"} 🔥`]);
  if (band === "older")
    return pick([`${part} ${n}`.trim() + ".", `Hello ${n || "there"}, hope your day's going well.`, `Hi ${n || "there"} 🙂`]);
  return pick([`Hey ${n || "you"} 👋`, `Wassup ${n || "my friend"}`, `Hey ${n || "champ"}, got a sec?`, `${part} ${n}`.trim() + " 👋"]);
}

export interface CheckInContext {
  name: string | null | undefined;
  age: number | null | undefined;
  now: Date;
  /** A session is due today (the schedule is flexible, so this comes from recent training, not weekdays). */
  scheduledToday: boolean;
  doneToday: boolean;
  inProgress: boolean;
  /** Name of the session that is up next (today's workout), if there is a programme. */
  nextSession: string | null;
  /** Most recent scheduled day (yyyy-MM-dd) that passed with no workout and no reason logged. */
  recentMissDate: string | null;
}

export type CheckInKind = "missed" | "morning" | "afternoon";
export interface CheckIn {
  kind: CheckInKind;
  /** What this check-in is about (the missed date, or today), so it is never repeated. */
  key: string;
  lines: string[];
}

const weekday = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long" });

/**
 * Decides whether the coach should message the student, using only schedule facts the app already knows.
 * It never asks what the app can see (like whether today is a training day). It asks what only the student
 * knows: are you ready, when are you going, and what got in the way.
 */
export function planCheckIn(c: CheckInContext): CheckIn | null {
  const young = ageBand(c.age) === "young";
  const hour = c.now.getHours();
  const hello = greeting(c.name, c.age, hour, Math.floor(c.now.getTime() / 864e5));
  const session = c.nextSession;

  // 1) A scheduled session was missed: ask what happened, and offer to catch up or move things.
  if (c.recentMissDate && !c.doneToday && !c.inProgress) {
    const [yy, mm, dd] = c.recentMissDate.split("-").map(Number);
    const missed = new Date(yy, mm - 1, dd);
    const today = new Date(c.now.getFullYear(), c.now.getMonth(), c.now.getDate());
    const daysAgo = Math.round((today.getTime() - missed.getTime()) / 864e5);
    if (daysAgo >= 1 && daysAgo <= 14) {
      const when = weekday(missed);
      const offer = session
        ? `No stress. We can do ${session} today, or shift your week around. Whatever works for you.`
        : "No stress. We can find a day to catch up, or shift your week around.";
      return {
        kind: "missed",
        key: c.recentMissDate,
        lines: [hello, young ? `you missed ${when}'s session. What happened?` : `I noticed ${when}'s session didn't happen. What went wrong?`, offer],
      };
    }
  }

  // 2) A training day that hasn't started yet.
  if (c.scheduledToday && !c.doneToday && !c.inProgress) {
    const date = `${c.now.getFullYear()}-${c.now.getMonth() + 1}-${c.now.getDate()}`;
    const what = session ?? "Training";
    if (hour >= 5 && hour < 12)
      return {
        kind: "morning",
        key: date,
        lines: [hello, young ? `${what} is on today 💪 you feeling ready? What time you hitting the gym?` : `${what} is on today. Feeling ready? What time are you planning to go to the gym?`],
      };
    if (hour >= 12 && hour < 20)
      return {
        kind: "afternoon",
        key: date,
        lines: [hello, young ? `still on for ${what} today? what time you heading in?` : `Are you still planning on ${what} today? What time are you heading in?`],
      };
  }
  return null;
}
