import { useState, useEffect, useEffectEvent } from "react";
import { connect, request, type Row } from "../space-api.ts";
import type { Membership } from "../storage.ts";

export function useSpaceInvite(
  previous: string | null,
  select: (space: Membership) => void,
  warn: (error: string) => void,
  open: () => void,
) {
  const accept = useEffectEvent(select);
  const failed = useEffectEvent(warn);
  const show = useEffectEvent(open);
  useEffect(() => {
    let active = true;
    const invite = location.hash.startsWith("#space=") ? location.hash.slice(7) : "";
    async function joinSpaces() {
      for (const secret of new Set([previous, invite])) {
        if (!secret) continue;
        try {
          const space = await connect(secret);
          if (!active) return;
          accept(space);
          if (secret === invite) show();
        } catch (error) {
          if (active) failed((error as Error).message);
        }
      }
    }
    void joinSpaces();
    const changed = () => location.reload();
    addEventListener("hashchange", changed);
    return () => {
      active = false;
      removeEventListener("hashchange", changed);
    };
  }, [previous]);
}

export function useSharedSeries(space: Membership | undefined, warn: (message: string) => void) {
  const [result, set] = useState<{ space: string; rows: Row[] } | null>(null);
  const [revision, reload] = useState(0);
  const report = useEffectEvent(warn);
  useEffect(() => {
    if (!space) return;
    let active = true;
    report("");
    request(space.secret, { action: "list" }).then(
      (data) => {
        if (active) set({ space: space.id, rows: data.rows });
      },
      (err) => {
        if (active) report(err.message);
      },
    );
    return () => {
      active = false;
    };
  }, [space, revision]);
  return {
    rows: result && result.space === space?.id ? result.rows : null,
    refresh() {
      set(null);
      reload((n) => n + 1);
    },
  };
}
