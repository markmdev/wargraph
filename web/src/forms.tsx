import { useState, type ReactNode, type ComponentProps } from "react";
import { Face, Brand, Tip } from "./ui.tsx";
import { Check, Copy, Search } from "lucide-react";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { Dialog, DialogContent, DialogTitle } from "./components/ui/dialog.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select.tsx";
import { Command, CommandInput, CommandList, CommandItem, CommandEmpty } from "./components/ui/command.tsx";
import { cn } from "./lib/utils.ts";
import { LEAGUE } from "./league.ts";
import { matches } from "./search.ts";

export function IconButton({ label, ...props }: ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tip text={label}>
      <Button size="icon-sm" variant="ghost" aria-label={label} {...props} />
    </Tip>
  );
}

export function Modal({
  title,
  children,
  close,
  className,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  className?: string;
}) {
  const [opener] = useState(() => document.activeElement);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <DialogContent
        aria-describedby={undefined}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (document.activeElement === document.body && opener instanceof HTMLElement && opener.isConnected)
            opener.focus({ preventScroll: true });
        }}
        className={cn(
          "max-h-[90dvh] grid-cols-[minmax(0,1fr)] overflow-y-auto rounded-2xl bg-popover p-5 text-sm wrap-anywhere shadow-2xl sm:p-6 [&>p]:text-muted-foreground",
          className,
        )}
      >
        <DialogTitle className="pr-7 leading-snug tracking-tight">{title}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function Choice({
  label,
  value,
  choices,
  onChange,
  disabled = false,
  op,
}: {
  label: string;
  value: string;
  choices: [string, string][];
  onChange: (v: string) => void;
  disabled?: boolean;
  op?: string;
}) {
  return (
    <Select disabled={disabled} value={value} onValueChange={onChange}>
      <SelectTrigger
        aria-label={label}
        data-op={op}
        className="w-full min-w-0 overflow-hidden [&>span]:truncate"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent position="popper" sideOffset={4}>
        {choices.map(([id, text]) => (
          <SelectItem key={id} value={id} className="max-w-[85vw] wrap-anywhere">
            {text}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function LinkBox({ url }: { url: string }) {
  const [state, set] = useState("");
  return (
    <div>
      <div className="flex items-center gap-2">
        <Input aria-label="Share link" value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
        <Button
          data-op="copy"
          onClick={async () => {
            if (!navigator.clipboard) return set("manual");
            try {
              await navigator.clipboard.writeText(url);
              set("copied");
            } catch (error) {
              if (!(error instanceof DOMException)) throw error;
              set("manual");
            }
          }}
        >
          {state === "copied" ? (
            <>
              <Check /> Copied
            </>
          ) : (
            <>
              <Copy /> Copy link
            </>
          )}
        </Button>
      </div>
      {state === "manual" && <p className="mt-2">Select the link and copy it manually.</p>}
    </div>
  );
}

export function SearchBox(props: ComponentProps<"input">) {
  return (
    <label className="relative block min-w-0 flex-1">
      <Search className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
      <Input
        type="search"
        aria-label="Search champions"
        placeholder="Find champion"
        className="pl-9"
        {...props}
      />
    </label>
  );
}

export function ChampionPicker({
  select,
  recommended = [],
}: {
  select: (name: string) => void;
  recommended?: string[];
}) {
  const [query, search] = useState("");
  const names = query
    ? matches(LEAGUE, query).map((m) => m.champion.name)
    : [...new Set([...recommended, ...LEAGUE.champions.map((c) => c.name)])];
  return (
    <Command shouldFilter={false} className="rounded-xl border">
      <CommandInput
        value={query}
        onValueChange={search}
        placeholder="Search champions"
        aria-label="Search champions"
      />
      <CommandList className="max-h-[min(42dvh,370px)] p-1.5">
        <CommandEmpty>No champions found.</CommandEmpty>
        {names.map((n) => (
          <CommandItem key={n} value={n} data-champ={n} onSelect={() => select(n)}>
            <Face name={n} size={28} />
            {n}
            {recommended.includes(n) && <span className="ml-auto text-xs text-primary">Regular</span>}
          </CommandItem>
        ))}
      </CommandList>
    </Command>
  );
}

export const dateText = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });

export function Failure() {
  return (
    <main className="mx-auto max-w-lg space-y-5 p-10">
      <Brand />
      <h2>Couldn’t load the team library.</h2>
      <Button onClick={() => location.reload()}>Retry</Button>
    </main>
  );
}

export function useDecision() {
  const [choice, ask] = useState<{
    title: string;
    description: string;
    action: string;
    resolve: (v: boolean) => void;
  } | null>(null);
  function decide(title: string, description: string, action: string) {
    return new Promise<boolean>((resolve) => ask({ title, description, action, resolve }));
  }
  function answer(ok: boolean) {
    choice?.resolve(ok);
    ask(null);
  }
  const prompt = choice && (
    <Modal title={choice.title} close={() => answer(false)} className="sm:max-w-sm">
      <p>{choice.description}</p>
      <div className="flex justify-end gap-2">
        <Button variant="outline" data-op="cancel" onClick={() => answer(false)}>
          Cancel
        </Button>
        <Button variant="destructive" data-op="confirm" onClick={() => answer(true)}>
          {choice.action}
        </Button>
      </div>
    </Modal>
  );
  return [decide, prompt] as const;
}
