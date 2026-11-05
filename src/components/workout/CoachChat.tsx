import { useEffect, useRef } from "react";
import { CheckCheck, Mic2, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CoachMessage } from "@/lib/voice/coachOrchestrator";
import type { VoiceStatus } from "@/hooks/useVoiceCoach";

interface Props {
  messages: CoachMessage[];
  status: VoiceStatus;
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

const SUBTITLE: Record<VoiceStatus, string> = {
  inactive: "offline",
  listening: "online",
  speaking: "speaking…",
  paused: "paused",
};

/** Chat-style transcript of what the voice coach has said, in a messaging-app layout. */
export default function CoachChat({ messages, status }: Props) {
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length, status]);

  return (
    <div className="overflow-hidden rounded-2xl border border-[#2a3942] bg-[#0b141a]">
      <div className="flex items-center gap-3 bg-[#202c33] px-3 py-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Mic2 className="h-4 w-4" />
        </div>
        <div className="leading-tight">
          <div className="text-sm font-bold text-[#e9edef]">GYMBUDDY AI</div>
          <div className={cn("text-xs", status === "speaking" ? "text-primary" : "text-[#8696a0]")}>{SUBTITLE[status]}</div>
        </div>
      </div>

      <div className="max-h-72 min-h-32 space-y-1.5 overflow-y-auto px-3 py-3" role="log" aria-label="Coach messages">
        {messages.length === 0 && (
          <p className="mx-auto max-w-[80%] rounded-lg bg-[#182229] px-3 py-1.5 text-center text-xs text-[#8696a0]">
            Your coach's messages will appear here as you train.
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className="flex animate-in fade-in slide-in-from-bottom-1 duration-200">
            <div
              className={cn(
                "relative max-w-[85%] rounded-2xl rounded-tl-sm px-3 pb-4 pt-1.5 text-sm leading-snug shadow-sm",
                m.kind === "safety" ? "border border-ember bg-[#2b1a14] text-[#ffe4d6]" : "bg-[#202c33] text-[#e9edef]",
              )}
            >
              {m.kind === "safety" && (
                <div className="mb-0.5 flex items-center gap-1 text-xs font-bold text-ember">
                  <TriangleAlert className="h-3 w-3" /> Safety
                </div>
              )}
              <span>{m.text}</span>
              <span className="absolute bottom-1 right-2 flex items-center gap-0.5 text-[10px] text-[#8696a0]">
                {time(m.at)}
                <CheckCheck className="h-3 w-3 text-[#53bdeb]" />
              </span>
            </div>
          </div>
        ))}
        {status === "speaking" && (
          <div className="flex" aria-hidden>
            <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm bg-[#202c33] px-3 py-3">
              {[0, 150, 300].map((d) => (
                <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8696a0]" style={{ animationDelay: `${d}ms` }} />
              ))}
            </div>
          </div>
        )}
        <div ref={end} />
      </div>
    </div>
  );
}
