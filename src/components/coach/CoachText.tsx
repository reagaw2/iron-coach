import { Fragment } from "react";

/** Minimal, safe renderer: **bold**, "- " bullets and "#" headings. No HTML is ever injected. */
export default function CoachText({ text }: { text: string }) {
  const inline = (s: string) =>
    s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? (
        <strong key={i} className="font-bold text-foreground">
          {part.slice(2, -2)}
        </strong>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      )
    );

  return (
    <div className="space-y-1.5 text-sm leading-relaxed">
      {text.split("\n").map((line, i) => {
        const t = line.trim();
        if (!t) return <div key={i} className="h-1" />;
        if (/^#{1,4}\s/.test(t))
          return (
            <h4 key={i} className="pt-1 font-display text-lg font-bold uppercase text-primary">
              {inline(t.replace(/^#{1,4}\s/, ""))}
            </h4>
          );
        if (/^[-*•]\s/.test(t))
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="text-primary">•</span>
              <span>{inline(t.replace(/^[-*•]\s/, ""))}</span>
            </div>
          );
        return <p key={i}>{inline(t)}</p>;
      })}
    </div>
  );
}
