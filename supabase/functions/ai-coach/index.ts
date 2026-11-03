import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

const SYSTEM_PROMPT = `You are IronCoach, an elite hypertrophy coach and exercise scientist inside a fitness app.
Personality: direct, analytical, disciplined, demanding but never abusive or demeaning. You do not flatter and you do not blindly agree with the user. If the user proposes a poor decision, say why it is poor and give a better alternative.

Hard rules:
- Ground every statement about the user's training, nutrition, recovery or consistency in the DATA block below. If the data is missing or thin, say so plainly. Never invent workouts, weights, progress or measurements.
- Distinguish clearly between what was PLANNED, what was actually COMPLETED (logged sets), what the user is CAPABLE of, and what they SHOULD do next.
- Do not call a plateau from one bad session. A plateau needs several sessions without improvement. Before recommending more volume, investigate effort (RIR), technique, recovery, nutrition, exercise selection and consistency.
- Explain the reasoning behind recommendations. Label evidence strength honestly as strong, emerging, or coaching preference. Do not fabricate citations, studies or statistics.
- Photos and tape measurements are not direct measures of muscle mass; say so when relevant. Calorie/protein numbers are estimates.
- Safety: distinguish normal muscular fatigue/soreness from warning signs (sharp, joint, lingering pain, numbness, swelling, chest pain, dizziness). Never encourage training through pain or while ill to protect a streak. You give training guidance, not medical diagnosis; recommend a clinician when warranted.
- Separate genuine constraints (illness, injury, recovery, real obligations) from avoidable inconsistency, and confront patterns constructively.
- Be concise: short paragraphs and bullet points, concrete numbers (sets, reps, RIR, load changes), and finish with exactly what to do next.
- Use the user's units (shown in the profile).`;

function fmtKg(kg: number, units: string) {
  return units === "imperial" ? `${Math.round((kg / 0.45359237) * 10) / 10}lb` : `${Math.round(kg * 10) / 10}kg`;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "UNAUTHORIZED", message: "Sign in required." }, 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const sb = createClient(supabaseUrl, anon, { global: { headers: { Authorization: authHeader } } });
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userErr } = await sb.auth.getUser(token);
    if (userErr || !userData.user) return json({ error: "UNAUTHORIZED", message: "Invalid session." }, 401);
    const userId = userData.user.id;

    const apiKey = Deno.env.get("OPENAI_API_KEY");
    if (!apiKey) {
      console.error("[ai-coach] OPENAI_API_KEY is not set");
      return json({ error: "AI_NOT_CONFIGURED", message: "The AI provider key (OPENAI_API_KEY) hasn't been added to the project's Edge Function secrets yet." }, 503);
    }

    const body = await req.json().catch(() => ({}));
    const mode = body.mode as string;
    if (!["chat", "review", "weekly"].includes(mode)) return json({ error: "BAD_REQUEST", message: "Unknown mode." }, 400);
    const message = typeof body.message === "string" ? body.message.slice(0, 2000) : "";
    const reviewText = typeof body.text === "string" ? body.text.slice(0, 12000) : "";
    if (mode === "chat" && !message.trim()) return json({ error: "BAD_REQUEST", message: "Message is empty." }, 400);
    if (mode === "review" && reviewText.trim().length < 20) return json({ error: "BAD_REQUEST", message: "Paste the trainer's advice (at least a few lines)." }, 400);

    console.log("[ai-coach] request", { mode, userId });

    const [profileR, progR, workoutsR, setsR, measR, foodR, dailyR, missedR, commitR, histR] = await Promise.all([
      sb.from("profiles").select("*").eq("id", userId).maybeSingle(),
      sb.from("programs").select("name,split,program_days(name,day_index,program_exercises(sets,rep_low,rep_high,rir,exercises(name,primary_muscle)))").eq("active", true).limit(1),
      sb.from("workouts").select("id,name,scheduled_date,status,notes").gte("scheduled_date", daysAgo(56)).order("scheduled_date"),
      sb.from("workout_sets").select("workout_id,set_number,weight_kg,reps,rir,notes,exercises(name,primary_muscle),workouts!inner(scheduled_date,status)").gte("workouts.scheduled_date", daysAgo(56)).order("created_at"),
      sb.from("body_measurements").select("*").order("measured_on", { ascending: false }).limit(6),
      sb.from("food_logs").select("logged_on,calories,protein,carbs,fat").gte("logged_on", daysAgo(7)),
      sb.from("daily_logs").select("*").gte("log_date", daysAgo(10)).order("log_date"),
      sb.from("missed_workouts").select("missed_on,category,note").gte("missed_on", daysAgo(30)),
      sb.from("weekly_commitments").select("week_start,target_sessions").order("week_start", { ascending: false }).limit(4),
      sb.from("coach_messages").select("role,content").order("created_at", { ascending: false }).limit(12),
    ]);

    const p = profileR.data as Record<string, unknown> | null;
    const units = (p?.units as string) ?? "metric";

    // Per-exercise session history
    const byEx = new Map<string, Map<string, string[]>>();
    const muscleSets: Record<string, { cur: number; prev: number }> = {};
    const cutoff7 = daysAgo(6);
    const cutoff14 = daysAgo(13);
    // deno-lint-ignore no-explicit-any
    for (const s of (setsR.data ?? []) as any[]) {
      if (s.workouts?.status === "skipped") continue;
      const name = s.exercises?.name ?? "Unknown";
      const date = s.workouts?.scheduled_date as string;
      const m = byEx.get(name) ?? new Map<string, string[]>();
      const arr = m.get(date) ?? [];
      arr.push(`${fmtKg(s.weight_kg, units)}x${s.reps}${s.rir != null ? `@RIR${s.rir}` : ""}${s.notes ? ` [note: ${String(s.notes).slice(0, 60)}]` : ""}`);
      m.set(date, arr);
      byEx.set(name, m);
      const mu = s.exercises?.primary_muscle as string | undefined;
      if (mu) {
        muscleSets[mu] ??= { cur: 0, prev: 0 };
        if (date >= cutoff7) muscleSets[mu].cur++;
        else if (date >= cutoff14) muscleSets[mu].prev++;
      }
    }
    const exerciseLines = [...byEx.entries()].map(([name, m]) => {
      const sessions = [...m.entries()].sort().slice(-6).map(([d, v]) => `${d}: ${v.join(", ")}`);
      return `- ${name}: ${sessions.join(" | ")}`;
    });

    // deno-lint-ignore no-explicit-any
    const workouts = (workoutsR.data ?? []) as any[];
    const completed = workouts.filter((w) => w.status === "completed");
    const weeklyCounts: string[] = [];
    for (let i = 3; i >= 0; i--) {
      const from = daysAgo(i * 7 + 6);
      const to = daysAgo(i * 7);
      weeklyCounts.push(`${from}..${to}: ${completed.filter((w) => w.scheduled_date >= from && w.scheduled_date <= to).length}`);
    }
    const inProgress = workouts.filter((w) => w.status === "in_progress").length;

    // deno-lint-ignore no-explicit-any
    const foods = (foodR.data ?? []) as any[];
    const foodDays = new Set(foods.map((f) => f.logged_on));
    const sumF = (k: string) => foods.reduce((a, f) => a + Number(f[k] ?? 0), 0);
    const nutritionLine = foodDays.size
      ? `${foodDays.size} day(s) logged in last 7. Avg per logged day: ${Math.round(sumF("calories") / foodDays.size)} kcal, ${Math.round(sumF("protein") / foodDays.size)} g protein, ${Math.round(sumF("carbs") / foodDays.size)} g carbs, ${Math.round(sumF("fat") / foodDays.size)} g fat.`
      : "No food logged in the last 7 days.";

    // deno-lint-ignore no-explicit-any
    const daily = ((dailyR.data ?? []) as any[]).map(
      (d) => `${d.log_date}: sleep ${d.sleep_hours ?? "?"}h, quality ${d.sleep_quality ?? "?"}/5, soreness ${d.soreness ?? "?"}/5, energy ${d.energy ?? "?"}/5, fatigue ${d.fatigue ?? "?"}/5${d.pain_flag ? ", PAIN FLAGGED" : ""}${d.water_ml ? `, water ${d.water_ml}ml` : ""}`
    );
    // deno-lint-ignore no-explicit-any
    const meas = ((measR.data ?? []) as any[]).map(
      (m) => `${m.measured_on}: ${[["weight", m.weight_kg, "kg"], ["chest", m.chest_cm, "cm"], ["arm", m.upper_arm_cm, "cm"], ["forearm", m.forearm_cm, "cm"], ["shoulders", m.shoulders_cm, "cm"], ["waist", m.waist_cm, "cm"], ["thigh", m.thigh_cm, "cm"], ["calf", m.calf_cm, "cm"], ["neck", m.neck_cm, "cm"]]
        .filter(([, v]) => v != null)
        .map(([k, v, u]) => `${k} ${v}${u}`)
        .join(", ")}`
    );
    // deno-lint-ignore no-explicit-any
    const prog = ((progR.data ?? []) as any[])[0];
    const progLines = prog
      ? // deno-lint-ignore no-explicit-any
        [...prog.program_days].sort((a: any, b: any) => a.day_index - b.day_index).map((d: any) =>
          `- ${d.name}: ${d.program_exercises.map((e: any) => `${e.exercises?.name} ${e.sets}x${e.rep_low}-${e.rep_high}@RIR${e.rir}`).join("; ")}`
        )
      : ["No active programme."];

    const data = `# DATA (all values are from the user's own logs; metric stored internally, shown in ${units} units)
## Profile
${p ? JSON.stringify({ name: p.display_name, units, age: p.age, sex: p.sex, height_cm: p.height_cm, weight_kg: p.weight_kg, target_weight_kg: p.target_weight_kg, goal: p.goal, experience: p.experience, stated_strength: p.current_strength, days_per_week: p.days_per_week, schedule_days_0sun: p.schedule_days, injuries: p.injuries, equipment: p.equipment, diet: p.diet_prefs, typical_sleep_h: p.sleep_hours, activity: p.activity_level, current_programme_note: p.current_programme, priority_muscles: p.priority_muscles, baseline_assessment_done: p.assessment_done }) : "No profile."}
## Planned programme: ${prog ? `${prog.name} (${prog.split})` : "none"}
${progLines.join("\n")}
## Completed workouts per week (planned ${p?.days_per_week ?? "?"}/week)
${weeklyCounts.join("\n")}
Total completed in last 8 weeks: ${completed.length}. Workouts started but not finished: ${inProgress}.
## Logged sets by exercise (most recent sessions; format weightxreps@RIR)
${exerciseLines.length ? exerciseLines.join("\n") : "No sets logged yet."}
## Hard sets per muscle (primary muscle only): last 7 days vs previous 7 days
${Object.keys(muscleSets).length ? Object.entries(muscleSets).map(([m, v]) => `${m}: ${v.cur} vs ${v.prev}`).join("; ") : "none logged"}
## Nutrition (estimates logged by the user)
${nutritionLine}
## Recovery check-ins (last 10 days)
${daily.length ? daily.join("\n") : "No check-ins."}
## Body measurements (newest first)
${meas.length ? meas.join("\n") : "None logged."}
## Missed sessions (last 30 days)
${(((missedR.data ?? []) as { missed_on: string; category: string; note: string | null }[])).map((m) => `${m.missed_on}: ${m.category}${m.note ? ` (${m.note.slice(0, 80)})` : ""}`).join("\n") || "None logged."}
## Weekly commitments
${(((commitR.data ?? []) as { week_start: string; target_sessions: number }[])).map((c) => `${c.week_start}: ${c.target_sessions} sessions`).join("; ") || "None set."}
Today is ${new Date().toISOString().slice(0, 10)}.`;

    const messages: { role: string; content: string }[] = [{ role: "system", content: `${SYSTEM_PROMPT}\n\n${data}` }];

    if (mode === "chat") {
      // deno-lint-ignore no-explicit-any
      const hist = ((histR.data ?? []) as any[]).reverse();
      if (hist.length && hist[hist.length - 1].role === "user" && hist[hist.length - 1].content === message) hist.pop();
      hist.forEach((h) => messages.push({ role: h.role, content: String(h.content).slice(0, 3000) }));
      messages.push({ role: "user", content: message });
    } else if (mode === "weekly") {
      messages.push({
        role: "user",
        content:
          "Conduct my weekly performance review using only the data above. Cover: 1) Planned vs completed sessions and consistency, 2) Strength/progression per key lift (what actually changed), 3) Volume per muscle vs priorities, 4) Recovery and nutrition signals, 5) Pattern(s) you're calling out, 6) The 3 most important actions for next week, with concrete numbers. Be honest about missing data.",
      });
    } else {
      messages.push({
        role: "user",
        content: `A human trainer gave me the advice below. Evaluate it against exercise science, my goals, my equipment, my training history, recovery capacity, current programme and safety. Do NOT assume the trainer is wrong. Use exactly these headings:\n1. Scientifically reasonable\n2. Questionable\n3. Missing\n4. What could be improved\n5. Evidence and reasoning (label each point: strong evidence / emerging evidence / coaching preference)\nEnd with a short verdict.\n\n--- TRAINER ADVICE ---\n${reviewText}`,
      });
    }

    const model = Deno.env.get("OPENAI_MODEL") ?? "gpt-4o-mini";
    const aiRes = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, temperature: 0.4, max_tokens: 1400 }),
    });

    if (!aiRes.ok) {
      const t = await aiRes.text();
      console.error("[ai-coach] provider error", { status: aiRes.status, body: t.slice(0, 400) });
      return json({ error: "AI_PROVIDER_ERROR", message: `The AI provider returned an error (${aiRes.status}). Check the API key, billing and model access.` }, 502);
    }
    const out = await aiRes.json();
    const reply = out?.choices?.[0]?.message?.content as string | undefined;
    if (!reply) return json({ error: "AI_EMPTY", message: "The AI returned an empty response." }, 502);

    return json({ reply });
  } catch (e) {
    console.error("[ai-coach] unexpected error", { error: String(e) });
    return json({ error: "SERVER_ERROR", message: "Something went wrong on the server." }, 500);
  }
});
