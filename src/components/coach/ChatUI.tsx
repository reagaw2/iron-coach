import type { ReactNode } from "react";
import { Check, CheckCheck, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

/** Messaging-app look (dark theme) shared by the Home "Coach says" card and the AI Coach chat. */

export const chatTime = (d: Date | string | number) =>
  new Date(d).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

interface ShellProps {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function ChatShell({ title = "GYMBUDDY AI", subtitle = "online", children, className, bodyClassName }: ShellProps) {
  return (
    <div className={cn("overflow-hidden rounded-3xl border border-[#2a3942] bg-[#0b141a]", className)}>
      <div className="flex items-center gap-3 bg-[#202c33] px-4 py-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
          <Zap className="h-5 w-5" fill="currentColor" />
        </div>
        <div className="leading-tight">
          <div className="text-base font-bold text-[#e9edef]">{title}</div>
          <div className="text-xs text-primary">{subtitle}</div>
        </div>
      </div>
      <div className={cn("space-y-1.5 px-3 py-3", bodyClassName)}>{children}</div>
    </div>
  );
}

interface BubbleProps {
  side: "in" | "out";
  time?: string;
  tone?: "default" | "warn";
  /** Outgoing messages: one grey tick (sent), two grey (delivered), two blue (read). */
  ticks?: "sent" | "delivered" | "read";
  children: ReactNode;
}

export function Bubble({ side, time, tone = "default", ticks = "read", children }: BubbleProps) {
  const out = side === "out";
  return (
    <div className={cn("flex", out ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[88%] rounded-2xl px-3 pb-5 pt-2 text-sm leading-snug text-[#e9edef] shadow-sm [&_strong]:text-[#e9edef] [&_p]:text-[#e9edef]",
          out ? "rounded-tr-sm bg-[#005c4b]" : "rounded-tl-sm bg-[#202c33]",
          tone === "warn" && !out && "border border-ember bg-[#2b1a14]",
        )}
        style={{ position: "relative", minWidth: time ? "5.5rem" : undefined }}
      >
        {children}
        {time && (
          <span className="absolute bottom-1 right-2 flex items-center gap-0.5 text-[10px] text-[#8696a0]">
            {time}
            {out && (ticks === "sent" ? <Check className="h-3 w-3 text-[#8696a0]" /> : <CheckCheck className={cn("h-3 w-3 transition-colors duration-500", ticks === "read" ? "text-[#53bdeb]" : "text-[#8696a0]")} />)}
          </span>
        )}
      </div>
    </div>
  );
}

export function TypingBubble() {
  return (
    <div className="flex" aria-label="Coach is typing">
      <div className="flex items-center gap-1 rounded-2xl rounded-tl-sm bg-[#202c33] px-3 py-3">
        {[0, 150, 300].map((d) => (
          <span key={d} className="h-1.5 w-1.5 animate-bounce rounded-full bg-[#8696a0]" style={{ animationDelay: `${d}ms` }} />
        ))}
      </div>
    </div>
  );
}
