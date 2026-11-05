import type { Insight } from "./engine";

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

const list = (items: string[]) => (items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** One short line that opens the conversation. Details come later, when the student answers. */
export function hookFor(insight: Insight, band: AgeBand, subjects: string[] = []): string {
  const y = band === "young";
  const who = list(subjects.length ? subjects : insight.subject ? [insight.subject] : []);
  switch (insight.tag) {
    case "pain":
      return "Saw you flagged some pain today. You alright?";
    case "baseline":
      return y ? "I'm still learning how you train 👀 got a sec?" : "I'm still getting to know your training. Got a minute?";
    case "low_volume":
      return y ? `ngl your ${who} barely got touched this week 😅 what's up?` : `Your ${who} haven't had much work this week. Everything okay with the sessions?`;
    case "high_volume":
      return y ? `lol your ${who} is getting hammered this week. How's the soreness?` : `${who} has had a lot of sets this week. How's the soreness?`;
    case "neglected":
      return y ? `haven't seen any ${who} work this week 👀 you hitting it soon?` : `I haven't seen any ${who} work this week. Planning to get to it soon?`;
    case "plateau":
      return y ? `${who} has been kinda stuck lately. Wanna figure it out?` : `${who} has felt stuck lately. Want to look at it together?`;
    case "regress":
      return `${who} dipped a bit lately. How have you been feeling?`;
    case "missed_avoidable":
      return y ? "been missing a few sessions lately, what's going on?" : "You've missed a few sessions lately. What's getting in the way?";
    case "missed_genuine":
      return "Sounds like a few missed sessions had real reasons. How are you feeling now?";
    case "protein":
      return y ? "your protein's been kinda low lately, want an easy fix? 🍗" : "Your protein's been running low lately. Want a quick fix?";
    default:
      return y ? "got a sec? wanna check in on your training" : "Got a minute to check in on your training?";
  }
}
