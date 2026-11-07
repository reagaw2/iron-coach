import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { AlertTriangle, ChevronDown, Info, Loader2, Send, Upload, Zap } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useCoachMessages, useDailyLogs, useExercises, useFoodLogs, useMissed, useSets, useWorkouts } from "@/lib/api";
import { buildInsights, todayStr } from "@/lib/engine";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import CoachText from "@/components/coach/CoachText";
import { Bubble, ChatShell, TypingBubble, chatTime } from "@/components/coach/ChatUI";
import { showError } from "@/utils/toast";
import { markCoachSeen } from "@/hooks/useCoachInbox";
import { parseCoachAction } from "@/lib/coachActions";

const QUICK = [
  "What should I train today?",
  "Am I training hard enough?",
  "Why aren't my arms growing?",
  "Should I increase my weights?",
  "Am I recovering adequately?",
  "Should I change my programme?",
  "What should I eat today?",
];

const AWAY_TEXT = "Hi, I am currently away. I will respond to you as soon as I get back.";

const TRIGGER = "flex-1 rounded-full px-4 py-2 font-medium data-[state=active]:bg-primary data-[state=active]:text-primary-foreground";

async function callCoach(body: Record<string, unknown>): Promise<string> {
  const { data, error } = await supabase.functions.invoke("ai-coach", { body });
  if (error) {
    let msg = "The coach couldn't be reached.";
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = (error as any).context;
    if (ctx && typeof ctx.json === "function") {
      try {
        const j = await ctx.json();
        msg = j?.message ?? msg;
      } catch {
        /* ignore */
      }
    }
    throw new Error(msg);
  }
  if (!data?.reply) throw new Error(data?.message ?? "Empty response from the coach.");
  return data.reply as string;
}

export default function Coach() {
  const { user, profile } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data: messages, isLoading } = useCoachMessages();
  const { data: exercises } = useExercises();
  const { data: sets } = useSets(120);
  const { data: workouts } = useWorkouts(120);
  const { data: missed } = useMissed();
  const { data: food } = useFoodLogs(14);
  const { data: logs } = useDailyLogs(14);

  const [input, setInput] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [stage, setStage] = useState<"sent" | "delivered" | "read">("sent");
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState("");
  const [reviewing, setReviewing] = useState(false);
  const [reviewResult, setReviewResult] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const weeklyStarted = useRef(false);

  const insights = useMemo(
    () =>
      profile && exercises
        ? buildInsights({ profile, exercises, sets: sets ?? [], workouts: workouts ?? [], missed: missed ?? [], foodLogs: food ?? [], todayLog: (logs ?? []).find((l) => l.log_date === todayStr()) })
        : [],
    [profile, exercises, sets, workouts, missed, food, logs]
  );

  const reviews = useQuery({
    queryKey: ["reviews", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await supabase.from("advice_reviews").select("*").order("created_at", { ascending: false }).limit(10);
      if (error) throw new Error(error.message);
      return data as { id: string; source_text: string; review: string; created_at: string }[];
    },
  });

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages?.length, pending]);

  // Everything in the chat counts as read while this page is open.
  useEffect(() => {
    if (!user || !messages) return;
    const latest = messages.reduce((m, x) => Math.max(m, x.created_at ? new Date(x.created_at).getTime() : 0), 0);
    if (latest) markCoachSeen(user.id, latest);
  }, [user, messages]);

  const send = async (text: string, mode: "chat" | "weekly" = "chat") => {
    if (!user || pending) return;
    const content = text.trim();
    if (!content) return;
    setError(null);
    setPending(content);
    setStage("sent");
    setInput("");
    let saved = false;
    try {
      const { error: e1 } = await supabase.from("coach_messages").insert({ user_id: user.id, role: "user", content });
      if (e1) throw new Error(e1.message);
      saved = true;
      await qc.invalidateQueries({ queryKey: ["coach_messages"] });
      // Delivered only if the coach backend answers; then read a moment later, then typing.
      const ping = await supabase.functions.invoke("ai-coach", { body: { mode: "ping" } });
      if (ping.error || !ping.data?.ok) throw new Error("The coach is away right now.");
      setStage("delivered");
      await new Promise((r) => setTimeout(r, 1800));
      setStage("read");
      const reply = await callCoach({ mode, message: content });
      const { error: e2 } = await supabase.from("coach_messages").insert({ user_id: user.id, role: "assistant", content: reply });
      if (e2) throw new Error(e2.message);
      await qc.invalidateQueries({ queryKey: ["coach_messages"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      // Coach unreachable: leave the message on one tick and auto-reply once.
      const lastCoach = [...(messages ?? [])].reverse().find((m) => m.role === "assistant");
      if (saved && lastCoach?.content !== AWAY_TEXT) {
        await supabase.from("coach_messages").insert({ user_id: user.id, role: "assistant", content: AWAY_TEXT });
      }
      await qc.invalidateQueries({ queryKey: ["coach_messages"] });
    } finally {
      setPending(null);
    }
  };

  useEffect(() => {
    if (params.get("action") === "weekly" && !weeklyStarted.current && user && !isLoading) {
      weeklyStarted.current = true;
      setParams({}, { replace: true });
      send("Give me my weekly performance review.", "weekly");
    }
  }, [params, user, isLoading]); // eslint-disable-line react-hooks/exhaustive-deps

  const evaluate = async () => {
    if (!user) return;
    if (review.trim().length < 20) return showError("Paste or upload the trainer's advice first (at least a few lines).");
    setReviewing(true);
    setReviewResult(null);
    setError(null);
    try {
      const reply = await callCoach({ mode: "review", text: review });
      setReviewResult(reply);
      await supabase.from("advice_reviews").insert({ user_id: user.id, source_text: review.slice(0, 12000), review: reply });
      qc.invalidateQueries({ queryKey: ["reviews"] });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setReviewing(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/\.(txt|md|csv)$/i.test(file.name) && !file.type.startsWith("text/")) return showError("Only plain-text files (.txt, .md, .csv) can be read. Paste the text for PDFs or images.");
    if (file.size > 200_000) return showError("File is too large (200 KB max).");
    setReview((await file.text()).slice(0, 12000));
  };

  const notConfigured = error?.includes("OPENAI_API_KEY");

  return (
    <div className="animate-fade-up space-y-5">
      <div className="flex items-center gap-3">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
          <Zap className="h-6 w-6" fill="currentColor" />
        </div>
        <div>
          <h1 className="text-5xl font-extrabold uppercase leading-none">AI Coach</h1>
          <p className="text-xs text-muted-foreground">Uses your logged training, nutrition and recovery data.</p>
        </div>
      </div>

      {error && (
        <div className="flex gap-3 rounded-2xl border border-ember/60 bg-ember/10 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-ember" />
          <div>
            <p>{error}</p>
            {notConfigured && <p className="mt-1 text-muted-foreground">Add an OPENAI_API_KEY secret under Supabase → Edge Functions → Secrets, then try again. Until then, the data-based flags below still work.</p>}
          </div>
        </div>
      )}

      <Collapsible className="rounded-3xl border bg-card">
        <CollapsibleTrigger className="group flex w-full items-center justify-between p-4 text-left">
          <span className="font-display text-xl font-bold uppercase">Data-based flags ({insights.length})</span>
          <ChevronDown className="h-5 w-5 transition-transform group-data-[state=open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-2 px-4 pb-4">
          {insights.map((i, idx) => (
            <div key={idx} className={`flex gap-3 rounded-2xl p-3 ${i.level === "warn" ? "bg-ember/10" : "bg-secondary"}`}>
              {i.level === "warn" ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-ember" /> : <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
              <div>
                <div className="text-sm font-bold">{i.title}</div>
                <p className="text-xs text-muted-foreground">{i.body}</p>
              </div>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Rule-based checks computed from your logs. No AI involved.</p>
        </CollapsibleContent>
      </Collapsible>

      <Tabs defaultValue="chat" className="space-y-4">
        <TabsList className="flex h-auto w-full rounded-full bg-secondary p-1">
          <TabsTrigger value="chat" className={TRIGGER}>Coach chat</TabsTrigger>
          <TabsTrigger value="review" className={TRIGGER}>Second opinion</TabsTrigger>
        </TabsList>

        <TabsContent value="chat" className="space-y-4">
          <ChatShell subtitle={pending && stage === "read" ? "typing…" : "online"} bodyClassName="min-h-[18rem] max-h-[60vh] overflow-y-auto">
            {isLoading ? (
              <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
            ) : (messages ?? []).length === 0 && !pending ? (
              <div className="space-y-3 py-6 text-center">
                <p className="mx-auto max-w-[90%] rounded-lg bg-[#182229] px-3 py-2 text-sm text-[#8696a0]">Ask me anything about your training. I'll answer from your actual data and I won't just tell you what you want to hear.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {QUICK.map((q) => (
                    <button key={q} onClick={() => send(q)} className="rounded-full border border-[#2a3942] bg-[#202c33] px-3 py-1.5 text-xs font-medium text-[#e9edef] hover:border-primary">
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                {(messages ?? []).map((m, idx, all) => {
                  const act = m.role === "assistant" ? parseCoachAction(m.content) : null;
                  const isLast = idx === all.length - 1;
                  return (
                    <Bubble key={m.id} side={m.role === "user" ? "out" : "in"} time={chatTime(m.created_at)} ticks={m.role === "user" ? (pending && idx === all.length - 1 ? stage : all[idx + 1]?.role === "assistant" && all[idx + 1].content !== AWAY_TEXT ? "read" : "sent") : "read"}>
                      {m.role === "user" ? <p className="whitespace-pre-wrap">{m.content}</p> : <CoachText text={act!.text} />}
                      {act?.mode && isLast && (
                        <button
                          onClick={() => navigate(`/train?adjust=${act.mode}`)}
                          className="mt-2 rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground"
                        >
                          Show me the adjusted session
                        </button>
                      )}
                    </Bubble>
                  );
                })}
                {pending && (messages ?? []).every((m) => m.content !== pending || m.role !== "user") && (
                  <Bubble side="out" time={chatTime(Date.now())} ticks={stage}>
                    <p className="whitespace-pre-wrap">{pending}</p>
                  </Bubble>
                )}
                {pending && stage === "read" && <TypingBubble />}
              </>
            )}
            <div ref={bottom} />
          </ChatShell>

          {(messages ?? []).length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {QUICK.slice(0, 5).map((q) => (
                <button key={q} disabled={!!pending} onClick={() => send(q)} className="shrink-0 rounded-full border border-[#2a3942] bg-[#202c33] px-3 py-1.5 text-xs font-medium text-[#e9edef] hover:border-primary disabled:opacity-50">
                  {q}
                </button>
              ))}
            </div>
          )}

          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <Input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask your coach…" maxLength={2000} className="h-12 rounded-full border-[#2a3942] bg-[#202c33] px-5 text-[#e9edef]" disabled={!!pending} />
            <Button type="submit" size="icon" className="h-12 w-12 shrink-0 rounded-full" disabled={!!pending || !input.trim()} aria-label="Send">
              <Send className="h-5 w-5" />
            </Button>
          </form>
          <p className="text-xs text-muted-foreground">Training guidance, not medical advice. The coach can be wrong. It only sees what you've logged.</p>
        </TabsContent>

        <TabsContent value="review" className="space-y-4">
          <section className="space-y-3 rounded-3xl border bg-card p-5">
            <h3 className="text-2xl font-bold uppercase">Evaluate a trainer's advice</h3>
            <p className="text-sm text-muted-foreground">Paste a programme, exercise recommendations or nutrition advice. I'll judge it against exercise science, your goals, equipment, history and recovery, without assuming your trainer is wrong.</p>
            <Textarea rows={9} className="rounded-2xl" placeholder="e.g. Mon: Bench 5x5, Incline DB 4x10 … Eat 3000 kcal …" value={review} onChange={(e) => setReview(e.target.value)} maxLength={12000} />
            <div className="flex gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-secondary px-4 py-3 text-sm font-medium">
                <Upload className="h-4 w-4" /> Upload .txt
                <input type="file" accept=".txt,.md,.csv,text/*" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <Button className="h-12 flex-1 rounded-xl font-bold" disabled={reviewing} onClick={evaluate}>
                {reviewing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Evaluate
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">Only plain text can be read. PDFs and images aren't supported yet, so paste the text.</p>
          </section>

          {reviewResult && (
            <section className="rounded-3xl border border-primary/40 bg-card p-5">
              <CoachText text={reviewResult} />
            </section>
          )}

          {(reviews.data ?? []).length > 0 && (
            <section className="space-y-2">
              <h3 className="text-2xl font-bold uppercase">Past reviews</h3>
              {reviews.data!.map((r) => (
                <Collapsible key={r.id} className="rounded-2xl border bg-card">
                  <CollapsibleTrigger className="group flex w-full items-center justify-between p-4 text-left">
                    <span className="text-sm">
                      <span className="font-medium">{format(parseISO(r.created_at), "d MMM yyyy")}</span> <span className="text-muted-foreground">· {r.source_text.slice(0, 50)}…</span>
                    </span>
                    <ChevronDown className="h-4 w-4 transition-transform group-data-[state=open]:rotate-180" />
                  </CollapsibleTrigger>
                  <CollapsibleContent className="px-4 pb-4">
                    <CoachText text={r.review} />
                  </CollapsibleContent>
                </Collapsible>
              ))}
            </section>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
