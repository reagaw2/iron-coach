export type Units = "metric" | "imperial";

const KG_PER_LB = 0.45359237;

export const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;

export const kgToDisplay = (kg: number, u: Units) =>
  u === "imperial" ? round(kg / KG_PER_LB, 1) : round(kg, 1);
export const displayToKg = (v: number, u: Units) =>
  u === "imperial" ? v * KG_PER_LB : v;

export const cmToDisplay = (cm: number, u: Units) =>
  u === "imperial" ? round(cm / 2.54, 1) : round(cm, 1);
export const displayToCm = (v: number, u: Units) =>
  u === "imperial" ? v * 2.54 : v;

export const wLabel = (u: Units) => (u === "imperial" ? "lb" : "kg");
export const lLabel = (u: Units) => (u === "imperial" ? "in" : "cm");

export const fmtWeight = (kg: number, u: Units) =>
  `${kgToDisplay(kg, u)} ${wLabel(u)}`;
