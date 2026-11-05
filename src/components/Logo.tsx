import { Zap } from "lucide-react";

export default function Logo({ size = "md" }: { size?: "md" | "lg" }) {
  const big = size === "lg";
  return (
    <div className="flex items-center gap-2.5">
      <div
        className={`flex items-center justify-center rounded-2xl bg-primary text-primary-foreground ${
          big ? "h-12 w-12" : "h-9 w-9"
        }`}
      >
        <Zap className={big ? "h-7 w-7" : "h-5 w-5"} strokeWidth={2.5} fill="currentColor" />
      </div>
      <span className={`font-display font-extrabold uppercase tracking-wider ${big ? "text-4xl" : "text-2xl"}`}>
        GYMBUDDY <span className="text-primary">AI</span>
      </span>
    </div>
  );
}
