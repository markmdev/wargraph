import type { ComponentChildren, Ref } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { X, Search, Check, Copy } from "lucide-preact";
import { LEAGUE } from "./league.ts";
import { type Role, ROLE_LABEL } from "./champions.ts";
import { glyph } from "./svg.ts";
import { matches } from "./search.ts";
import { RIOT_NOTICE } from "./notice.ts";
import "./base.css";
export const root = document.getElementById("app")!;
export function Brand() {
  return (
    <a href="/" class="brand">
      <img src="/favicon.svg" width="36" alt="" />
      WARGRAPH
    </a>
  );
}
export function Footer() {
  return (
    <footer>
      <span>{RIOT_NOTICE}</span>
      <span>
        Match data from <a href="https://lol.fandom.com/">Leaguepedia</a>,{" "}
        <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>.
      </span>
    </footer>
  );
}
export function Face({ name, size = 32 }: { name: string; size?: number }) {
  const c = LEAGUE.byName.get(name);
  return c ? <img class="face" alt={name} width={size} height={size} src={"/champions/" + c.id + ".png"} /> : null;
}
export function Lane({ role, icon = false }: { role: Role; icon?: boolean }) {
  return (
    <span class="lane">
      <i dangerouslySetInnerHTML={{ __html: glyph(role) }} />
      {!icon && ROLE_LABEL[role]}
    </span>
  );
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div class="stack">
        <div class="between">
          <h2>{title}</h2>
          <button class="icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function LinkBox({ url }: { url: string }) {
  const [state, set] = useState("");
  return (
    <>
      <div class="row">
        <input aria-label="Share link" value={url} readOnly onFocus={(e) => e.currentTarget.select()} />
        <button
          class="primary"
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
              <Check />
              Copied
            </>
          ) : (
            <>
              <Copy />
              Copy link
            </>
          )}
        </button>
      </div>
      {state === "manual" && <p>Select the link and copy it manually.</p>}
    </>
  );
}
export function SearchBox({
  value,
  set,
  placeholder = "Search champions",
  inputRef,
}: {
  value: string;
  set: (q: string) => void;
  placeholder?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <label class="search">
      <Search />
      <input
        ref={inputRef}
        type="search"
        value={value}
        aria-label={placeholder}
        placeholder={placeholder}
        onInput={(e) => set(e.currentTarget.value)}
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
  const [q, set] = useState("");
  const list = q
    ? matches(LEAGUE, q).map((m) => m.champion.name)
    : [...new Set([...recommended, ...LEAGUE.champions.map((c) => c.name)])];
  return (
    <>
      <SearchBox value={q} set={set} />
      <div class="picker">
        {list.map((n) => (
          <button data-champ={n} key={n} onClick={() => select(n)}>
            <Face name={n} />
            {n}
          </button>
        ))}
        {list.length === 0 && <p>No champions found.</p>}
      </div>
    </>
  );
}
export const dateText = (iso: string) =>
  new Date(iso + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
export function Failure() {
  return (
    <main class="wrap">
      <Brand />
      <h2>Couldn’t load the team library.</h2>
      <button onClick={() => location.reload()}>Retry</button>
    </main>
  );
}
