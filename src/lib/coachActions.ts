import type { AdaptMode } from "./adapt";

const MODES: AdaptMode[] = ["express", "light", "injury", "travel", "reentry"];
const TAG = /\[\[adjust:([a-z]+)\]\]/i;

/** Splits a coach message into display text and an optional plan-adjustment suggestion. */
export function parseCoachAction(content: string): { text: string; mode: AdaptMode | null } {
  const m = content.match(TAG);
  const mode = m && (MODES as string[]).includes(m[1].toLowerCase()) ? (m[1].toLowerCase() as AdaptMode) : null;
  return { text: content.replace(new RegExp(TAG.source, "gi"), "").trim(), mode };
}
