import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const DEFAULT_MODEL = "claude-sonnet-4-5";
const MAX_BASE64 = 3_500_000; // ~2.6 MB image; the client resizes well below this
const MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp"];

const SYSTEM = `You estimate the nutrition of a meal from a single photo for a fitness app.
Rules:
- Identify each distinct food or drink you can actually see. Do not invent items that are not visible.
- Estimate a realistic portion from visual cues (plate size, utensils, packaging, typical servings). State the assumed portion in plain words (for example "about 1.5 cups cooked rice" or "1 medium banana").
- Give calories (kcal) and protein, carbs and fat in grams for that portion. These are rough estimates, never exact measurements.
- Include common regional dishes when you recognise them (for example waakye, jollof, matooke, ugali, injera) and say which one you think it is.
- Set confidence to "low" when the food is hard to identify, partly hidden, mixed together (soups, stews, sauces) or the portion is very uncertain; otherwise "medium" or "high".
- If the image does not contain food or drink, set is_food to false and return no items.
- You MUST report your answer by calling the report_meal tool exactly once. Do not reply with plain text.`;

const TOOL = {
  name: "report_meal",
  description: "Report the estimated foods and nutrition visible in the photo.",
  input_schema: {
    type: "object",
    properties: {
      is_food: { type: "boolean" },
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            name: { type: "string" },
            portion: { type: "string", description: "Assumed portion size in plain words" },
            calories: { type: "number" },
            protein_g: { type: "number" },
            carbs_g: { type: "number" },
            fat_g: { type: "number" },
            confidence: { type: "string", enum: ["low", "medium", "high"] },
          },
          required: ["name", "portion", "calories", "protein_g", "carbs_g", "fat_g", "confidence"],
        },
      },
      note: { type: "string", description: "One short sentence on anything that makes the estimate uncertain" },
    },
    required: ["is_food", "items"],
  },
};

const num = (v: unknown, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, Math.round(n * 10) / 10)) : 0;
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "UNAUTHORIZED", message: "Sign in required." }, 401);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await sb.auth.getUser(authHeader.replace("Bearer ", ""));
    if (userErr || !userData.user) return json({ error: "UNAUTHORIZED", message: "Invalid session." }, 401);

    const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!apiKey) {
      console.error("[food-scan] ANTHROPIC_API_KEY is not set");
      return json({ error: "AI_NOT_CONFIGURED", message: "The AI provider key (ANTHROPIC_API_KEY) hasn't been added to the project's Edge Function secrets yet." }, 503);
    }

    const body = await req.json().catch(() => ({}));
    const image = typeof body.image === "string" ? body.image : "";
    const mediaType = typeof body.mediaType === "string" ? body.mediaType : "";
    if (!image || !MEDIA_TYPES.includes(mediaType)) return json({ error: "BAD_REQUEST", message: "Send a JPEG, PNG or WebP photo." }, 400);
    if (image.length > MAX_BASE64) return json({ error: "TOO_LARGE", message: "That photo is too large. Try again with a smaller one." }, 413);
    if (!/^[A-Za-z0-9+/=]+$/.test(image)) return json({ error: "BAD_REQUEST", message: "The photo data was not valid." }, 400);

    const model = Deno.env.get("ANTHROPIC_MODEL") || DEFAULT_MODEL;
    console.log("[food-scan] request", { userId: userData.user.id, bytes: image.length });

    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model,
        max_tokens: 1200,
        system: SYSTEM,
        tools: [TOOL],
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType, data: image } },
              { type: "text", text: "Estimate the nutrition of the food in this photo." },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const raw = await res.text();
      console.error("[food-scan] provider error", { status: res.status, model, body: raw.slice(0, 400) });
      const message =
        res.status === 401 ? "The AI provider rejected the API key. Check ANTHROPIC_API_KEY."
        : res.status === 402 ? "The AI provider account has a billing problem."
        : res.status === 429 ? "The AI provider is rate limiting requests. Try again in a minute."
        : res.status === 400 ? "The scan request was rejected by the AI provider. Check the function logs."
        : res.status === 404 ? "The configured Claude model isn't available to this key. Check ANTHROPIC_MODEL."
        : "The food scan service had a problem. Try again shortly.";
      return json({ error: "AI_PROVIDER_ERROR", message }, 502);
    }

    const out = await res.json();
    const block = (Array.isArray(out?.content) ? out.content : []).find((b: { type: string }) => b?.type === "tool_use");
    const input = block?.input as { is_food?: boolean; items?: Record<string, unknown>[]; note?: string } | undefined;
    if (!input) {
      console.error("[food-scan] no structured result", { stop_reason: out?.stop_reason });
      return json({ error: "AI_EMPTY", message: "Couldn't read that photo. Try a clearer one." }, 502);
    }

    const items = (input.items ?? []).slice(0, 12).map((i) => ({
      name: String(i.name ?? "Food").slice(0, 80),
      portion: String(i.portion ?? "").slice(0, 120),
      calories: num(i.calories, 3000),
      protein: num(i.protein_g, 300),
      carbs: num(i.carbs_g, 500),
      fat: num(i.fat_g, 300),
      confidence: ["low", "medium", "high"].includes(String(i.confidence)) ? String(i.confidence) : "low",
    }));

    console.log("[food-scan] ok", { items: items.length, usage: out?.usage });
    return json({ isFood: input.is_food !== false && items.length > 0, items, note: String(input.note ?? "").slice(0, 200) });
  } catch (e) {
    console.error("[food-scan] unexpected error", { error: String(e) });
    return json({ error: "SERVER_ERROR", message: "Something went wrong on the server." }, 500);
  }
});
