import { useState, useEffect } from "preact/hooks";
import { ChevronRight, RefreshCw, Trash2, Users } from "lucide-preact";
import { LinkBox, Modal } from "./ui.tsx";
import { decode, encode } from "./links.ts";
import type { Series } from "./series.ts";
import type { Membership, Remote } from "./storage.ts";

type Row = { id: string; title: string; version: string; updated: number };
export class Conflict extends Error {}
export class Removed extends Error {}
const offline = "Can’t reach the team space. Check your connection and try again.";
async function request(secret: string, body: object) {
  let response: Response;
  try {
    response = await fetch("/api/space", {
      method: "POST",
      headers: { "X-Team-Space": secret, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    if (error instanceof TypeError || error instanceof DOMException) throw Error(offline);
    throw error;
  }
  if (response.status === 410) throw new Removed("This series was removed from the team space.");
  if (response.status === 409)
    throw new Conflict("Someone changed this series. Load their version or keep yours as a separate copy.");
  if (!response.ok) throw Error(response.status === 404 ? "This team space or series is unavailable." : offline);
  return response.json();
}
export async function connect(secret: string, title?: string): Promise<Membership> {
  const { id, name } = await request(secret, title ? { action: "create", title } : { action: "list" });
  return { id, name, secret };
}
export async function publish(space: Membership, s: Series, shared?: Remote) {
  if (shared && shared.space !== space.id) throw Error("Open the original team space to update this series.");
  return (await request(space.secret, {
    action: "save",
    link: encode(s),
    title: s.title || s.teams.map((t) => t.name).join(" vs "),
    version: shared?.version ?? null,
    id: shared?.id ?? crypto.randomUUID(),
  })) as Row;
}
export async function loadShared(space: Membership, id: string) {
  const row = await request(space.secret, { action: "read", id });
  return { series: decode(row.link), remote: { id: row.id, version: row.version, space: space.id, dirty: false } };
}

export function SpaceDialog({
  rooms,
  close,
  select,
  leave,
  load,
  creating,
}: {
  rooms: Membership[];
  close: () => void;
  select: (space: Membership) => void;
  leave: (space: Membership) => void;
  load: (s: Series, row: Remote) => void;
  creating: boolean;
}) {
  const [title, name] = useState(""),
    [fresh, create] = useState(creating),
    [error, warn] = useState(""),
    [pending, busy] = useState(false);
  const space = fresh ? undefined : rooms[0];
  const [rows, list] = useState<Row[] | null>(null);
  const [reload, refresh] = useState(0);
  useEffect(() => {
    if (!space) return;
    let ignore = false;
    list(null);
    warn("");
    request(space.secret, { action: "list" }).then(
      (data) => {
        if (!ignore) list(data.rows);
      },
      (err) => {
        if (!ignore) warn(err.message);
      },
    );
    return () => {
      ignore = true;
    };
  }, [space?.id, reload]);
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
      {rooms.length > 0 && (
        <label>
          Team spaces
          <select
            data-op="spaces"
            disabled={pending}
            value={space?.id ?? ""}
            onChange={(event) => {
              const target = rooms.find((room) => room.id === event.currentTarget.value);
              if (target) select(target);
              list(null);
              warn("");
              create(!target);
            }}
          >
            {rooms.map((room) => (
              <option key={room.id} value={room.id}>
                {room.name}
              </option>
            ))}
            <option value="">Create another space…</option>
          </select>
        </label>
      )}
      {space ? (
        <>
          <p>Anyone with this link can see and edit the series published here. Keep it within your team.</p>
          <LinkBox key={space.id} url={location.origin + "/draft#space=" + space.secret} />
          <div class="between">
            <b>Shared series</b>
            <button aria-label="Refresh team space" disabled={pending} onClick={() => refresh((n) => n + 1)}>
              <RefreshCw />
            </button>
          </div>
          {!rows && !error && <p>Loading series…</p>}
          {rows?.length === 0 && <p>Open a series and choose Publish to team to add it here.</p>}
          {rows?.map((row) => (
            <div class="row" key={row.id}>
              <button
                class="grow"
                data-op="open-team"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    const { series, remote } = await loadShared(space, row.id);
                    load(series, remote);
                  })
                }
              >
                {row.title}
                <ChevronRight />
              </button>
              <button
                class="icon"
                data-op="remove-team"
                aria-label="Remove shared series"
                disabled={pending}
                onClick={() =>
                  run(async () => {
                    if (!confirm("Remove this series for everyone in the space?")) return;
                    await request(space.secret, { action: "remove", id: row.id, version: row.version });
                    refresh((n) => n + 1);
                  })
                }
              >
                <Trash2 />
              </button>
            </div>
          ))}
          <button
            data-op="leave"
            disabled={pending}
            onClick={() => {
              if (
                confirm(
                  "Leave " +
                    space.name +
                    " on this device? You’ll need its link to get back in. Cancel to copy the link first.",
                )
              )
                leave(space);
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
                select(await connect(secret, title.trim()));
                create(false);
                name("");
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
