import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/** Brand-safe pairs (dark enough for white text in both themes): red, slate, amber, teal, plum. */
const PALETTE: [string, string][] = [
  ["hsl(357 62% 34%)", "hsl(345 40% 12%)"],
  ["hsl(218 32% 34%)", "hsl(230 26% 12%)"],
  ["hsl(28 62% 34%)", "hsl(16 40% 12%)"],
  ["hsl(184 38% 26%)", "hsl(200 32% 10%)"],
  ["hsl(300 26% 30%)", "hsl(280 24% 11%)"],
];

function hash(text: string): number {
  let value = 0;
  for (let i = 0; i < text.length; i += 1) value = (value * 31 + text.charCodeAt(i)) | 0;
  return Math.abs(value);
}

/**
 * A cover for things that have no photo (groups, events): a gradient picked from the name, with diagonal road
 * lines and a large faded icon, instead of an empty grey band.
 */
export default function GeneratedCover({
  seed,
  icon: Icon,
  className,
}: {
  seed: string;
  icon?: LucideIcon;
  className?: string;
}) {
  const [from, to] = PALETTE[hash(seed) % PALETTE.length];
  return (
    <div
      aria-hidden
      className={cn("relative overflow-hidden", className)}
      style={{ background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)` }}
    >
      <div
        className="absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(-45deg, transparent 0 18px, rgba(255,255,255,0.9) 18px 19px)",
        }}
      />
      {Icon && <Icon className="absolute -bottom-4 end-4 h-24 w-24 text-white/15" strokeWidth={1.5} />}
    </div>
  );
}
