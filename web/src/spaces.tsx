import { useState } from "preact/hooks";
import { ChevronRight, RefreshCw, Trash2, Users } from "lucide-preact";
import { LinkBox, Modal } from "./ui.tsx";
import { decode, encode } from "./links.ts";
import type { Series } from "./series.ts";

type Row = { id: string; title: string; version: string; updated: number };
export type Space = { id: string; name: string; secret: string; rows: Row[] };
export type Shared = { id: string; version: string };
export class Conflict extends Error {}
async function request(secret: string, body: object) {
  const response = await fetch("/api/space", {
    method: "POST",
    headers: { "X-Team-Space": secret, "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  if (response.status === 409)
    throw new Conflict("Someone changed this series. Load their version or keep yours as a separate copy.");
  if (!response.ok)
    throw Error(
      response.status === 404
        ? "This team space or series is unavailable."
        : "Couldn’t reach the team space. Check the link or retry.",
    );
  return response.json();
}
export async function connect(secret: string, title?: string): Promise<Space> {
  const { id, name, rows } = await request(secret, title ? { action: "create", title } : { action: "list" });
  return { id, name, rows, secret };
}
export async function publish(space: Space, s: Series, shared?: Shared) {
  return (await request(space.secret, {
    action: "save",
    link: encode(s),
    title: s.title || s.teams.map((t) => t.name).join(" vs "),
    version: shared?.version ?? null,
    id: shared?.id ?? crypto.randomUUID(),
  })) as Row;
}
export function SpaceDialog({
  space,
  close,
  set,
  load,
}: {
  space: Space | null;
  close: () => void;
  set: (s: Space | null) => void;
  load: (s: Series, row: Shared) => void;
}) {
  const [title, name] = useState(""),
    [error, warn] = useState(""),
    [pending, busy] = useState(false);
  async function run(fn: () => Promise<void>) {
    busy(true);
    warn("");
    try {
      await fn();
    } catch (e) {
      warn((e as Error).message);
    } finally {
      busy(false);
    }
  }
  return (
    <Modal title={space?.name ?? "Create a team space"} close={close}>
      {space ? (
        <>
          <p>Anyone with this link can see and edit the series published here. Keep it within your team.</p>
          <LinkBox url={location.origin + "/draft#space=" + space.secret} />
          <div class="between">
            <b>Shared series</b>
            <button
              aria-label="Refresh team space"
              disabled={pending}
              onClick={() => run(async () => set(await connect(space.secret)))}
            >
              <RefreshCw />
            </button>
          </div>
          {!space.rows.length && <p>Open a series and choose Publish to team to add it here.</p>}
          {space.rows.map((row) => (
            <div class="row">
              <button
                class="grow"
                data-op="open-team"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const v = await request(space.secret, { action: "read", id: row.id });
                    load(decode(v.link), { id: v.id, version: v.version });
                  })
                }
              >
                {row.title}
                <ChevronRight />
              </button>
              <button
                class="icon"
                aria-label="Remove shared series"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    if (!confirm("Remove this series for everyone in the space?")) return;
                    await request(space.secret, { action: "remove", id: row.id, version: row.version });
                    set(await connect(space.secret));
                  })
                }
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            onClick={() => {
              set(null);
              close();
            }}
          >
            Leave space on this device
          </button>
        </>
      ) : (
        <>
          <p>
            Share plans and champion pools with your team. Anyone who has the link can see, edit or remove the
            series you publish.
          </p>
          <label>
            Team space name
            <input maxLength={48} value={title} onInput={(e) => name(e.currentTarget.value)} />
          </label>
          <button
            class="primary"
            data-op="create-space"
            disabled={!title.trim() || pending}
            onClick={() =>
              run(async () => {
                const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
                  b.toString(16).padStart(2, "0"),
                ).join("");
                set(await connect(secret, title.trim()));
              })
            }
          >
            <Users />
            Create team space
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}
