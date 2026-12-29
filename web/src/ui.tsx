import { createRoot } from "react-dom/client";
import { type ReactNode, type ReactElement } from "react";
import { MotionConfig } from "motion/react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./components/ui/tooltip.tsx";
import { cn } from "./lib/utils.ts";
import { LEAGUE } from "./league.ts";
import { type Role, ROLE_LABEL } from "./champions.ts";
import { glyph } from "./svg.ts";
import { RIOT_NOTICE } from "./notice.ts";
import "./theme.css";

const root = createRoot(document.getElementById("app")!);
export function mount(app: ReactNode) {
  root.render(
    <MotionConfig reducedMotion="user" transition={{ duration: 0.18, ease: [0.2, 0.75, 0.25, 1] }}>
      <TooltipProvider delayDuration={340}>{app}</TooltipProvider>
    </MotionConfig>,
  );
}

export function Brand() {
  return (
    <a href="/" className="inline-flex items-center gap-2 text-[17px] font-black tracking-[-.045em]">
      <img src="/favicon.svg" width="30" height="26" alt="" />
      WARGRAPH
    </a>
  );
}

export function Footer() {
  return (
    <footer className="mx-auto mt-auto flex w-full max-w-[1336px] flex-col gap-2 border-t px-5 py-5 text-xs leading-relaxed text-muted-foreground sm:flex-row sm:justify-between sm:gap-8 sm:px-8 print:mt-3 print:block print:p-0 print:pt-1 print:text-[7.5pt] print:leading-tight">
      <span className="max-w-3xl print:block">{RIOT_NOTICE}</span>
      <span className="shrink-0 [&_a]:underline [&_a]:underline-offset-2 [&_a:hover]:text-foreground">
        Match data from <a href="https://lol.fandom.com/">Leaguepedia</a>,{" "}
        <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>.
      </span>
    </footer>
  );
}

export function Face({ name, size = 32, className }: { name: string; size?: number; className?: string }) {
  const champ = LEAGUE.byName.get(name);
  return champ ? (
    <img
      alt={name}
      width={size}
      height={size}
      draggable={false}
      src={"/champions/" + champ.id + ".png"}
      className={cn("aspect-square shrink-0 rounded-[20%] object-cover ring-1 ring-white/10", className)}
    />
  ) : null;
}

export function Lane({
  role,
  icon = false,
  compact = false,
}: {
  role: Role;
  icon?: boolean;
  compact?: boolean;
}) {
  return (
    <span className="inline-flex items-center gap-2">
      <i
        aria-label={icon ? ROLE_LABEL[role] : undefined}
        className="fill-current"
        dangerouslySetInnerHTML={{ __html: glyph(role) }}
      />
      {!icon && <span className={compact ? "max-lg:sr-only" : undefined}>{ROLE_LABEL[role]}</span>}
    </span>
  );
}

export function RegularsNote() {
  return (
    <p className="mt-2 text-xs text-muted-foreground">
      Regulars are champions a player picked in 2+ games, adjusted for your edits.
    </p>
  );
}

export function Tip({ text, children }: { text: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}
