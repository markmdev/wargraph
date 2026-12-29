import { decode, encode } from "./links.ts";
import type { Series } from "./series.ts";
import type { Membership, Remote } from "./storage.ts";

export type Row = { id: string; title: string; version: string; updated: number };
export class Conflict extends Error {}
export class Removed extends Error {}
const offline = "Can’t reach the team space. Check your connection and try again.";
export async function request(secret: string, body: object) {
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
  if (!response.ok)
    throw Error(response.status === 404 ? "This team space or series is unavailable." : offline);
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
  return {
    series: decode(row.link),
    remote: { id: row.id, version: row.version, space: space.id, dirty: false },
  };
}
