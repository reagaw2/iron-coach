import { describe, expect, it } from "vitest";
import { addDays, format } from "date-fns";
import { daysUntilNext, planFor } from "../flex";
import type { MissedWorkout, Workout } from "../types";

const NOW = new Date(2025, 5, 18, 9, 0); // Wed 18 Jun 2025
const d = (offset: number) => format(addDays(NOW, offset), "yyyy-MM-dd");
const done = (offset: number): Workout => ({ id: `w${offset}`, program_day_id: null, name: "x", scheduled_date: d(offset), status: "completed", started_at: null, completed_at: null, notes: null, is_assessment: false, plan_override: null, adjustment: null });
const miss = (offset: number): MissedWorkout => ({ id: `m${offset}`, missed_on: d(offset), category: "time", note: null });

describe("flexible schedule", () => {
  it("is due when there has never been a session", () => expect(planFor(NOW, [], [], 4).status).toBe("due"));

  it("is done after training today", () => expect(planFor(NOW, [done(0)], [], 4).status).toBe("done"));

  it("rests the day after a session when on track", () => {
    const p = planFor(NOW, [done(-1), done(-3), done(-5)], [], 4);
    expect(p.status).toBe("rest");
  });

  it("is due again after a rest day, whatever the weekday", () => expect(planFor(NOW, [done(-2)], [], 4).status).toBe("due"));

  it("lets you train back-to-back when clearly behind the weekly target", () => {
    const p = planFor(NOW, [done(-1)], [], 4);
    expect(p.status).toBe("due");
    expect(p.catchingUp).toBe(true);
  });

  it("an in-progress workout takes priority", () => {
    const w = { ...done(0), status: "in_progress" as const };
    expect(planFor(NOW, [w], [], 4).status).toBe("in_progress");
  });

  it("becomes postponed when the student logged a reason for today", () => {
    expect(planFor(NOW, [done(-3)], [miss(0)], 4).status).toBe("postponed");
  });

  it("flags a session that is a day late and not yet explained", () => {
    // 4/week means a session about every 2 days; last was 3 days ago.
    const p = planFor(NOW, [done(-3)], [], 4);
    expect(p.status).toBe("due");
    expect(p.unexplainedMissDate).toBe(d(-1));
  });

  it("does not flag a miss once a reason has been logged since the last session", () => {
    expect(planFor(NOW, [done(-3)], [miss(-1)], 4).unexplainedMissDate).toBeNull();
  });

  it("does not flag a session that is only due", () => expect(planFor(NOW, [done(-2)], [], 4).unexplainedMissDate).toBeNull());

  it("detects a comeback after a week or more away", () => {
    expect(planFor(NOW, [done(-8)], [], 4).comeback).toBe("break");
    expect(planFor(NOW, [done(-15)], [], 4).comeback).toBe("long");
    expect(planFor(NOW, [done(-3)], [], 4).comeback).toBe("none");
  });

  it("tells you when the next session is after a finished day", () => {
    expect(daysUntilNext([done(0), done(-2), done(-4), done(-6)], [], 4, NOW)).toBe(2);
  });
});
