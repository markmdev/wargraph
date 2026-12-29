const reply = (value, status = 200) =>
  Response.json(value, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
export async function space(request, env) {
  const secret = request.headers.get("X-Team-Space");
  if (!env.SPACES) return reply({}, 503);
  if (
    request.method !== "POST" ||
    request.headers.get("Origin") !== new URL(request.url).origin ||
    request.headers.get("content-type") !== "application/json" ||
    !secret?.match(/^[0-9a-f]{64}$/)
  )
    return reply({}, 403);
  const length = Number(request.headers.get("content-length"));
  if (!length || length > 100000) return reply({}, 413);
  const id = env.SPACES.idFromName(secret);
  return env.SPACES.get(id).fetch(request);
}

export class TeamSpace {
  constructor(ctx) {
    this.store = ctx.storage;
  }
  async fetch(request) {
    const body = await request.json().catch((error) => {
      if (error instanceof SyntaxError) return null;
      throw error;
    });
    if (!body) return reply({}, 400);
    const { action, id, version, link, title } = body;
    const info = await this.store.get("info");
    if (action === "create") {
      if (info) return reply({}, 409);
      if (typeof title !== "string" || !title.trim() || title.length > 48) return reply({}, 400);
      const room = { id: crypto.randomUUID(), name: title.trim() };
      await this.store.put("info", room);
      return reply({ ...room, rows: [] }, 201);
    }
    if (!info) return reply({}, 404);
    if (action === "list") {
      const list = await this.store.list({ prefix: "summary:" });
      return reply({ ...info, rows: [...list.values()].sort((a, b) => b.updated - a.updated) });
    }
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/.test(id)) return reply({}, 400);
    const key = "summary:" + id;
    const row = await this.store.get(key);
    if (action === "read") return row ? reply({ ...row, link: await this.store.get(id) }) : reply({}, 410);
    if (action === "save" && !row && typeof version === "string") return reply({}, 410);
    if ((row?.version ?? null) !== version) return reply({}, 409);
    if (action === "remove" && row) {
      await this.store.delete([id, key]);
      return reply({});
    }
    if (
      action !== "save" ||
      typeof title !== "string" ||
      !title ||
      title.length > 120 ||
      typeof link !== "string" ||
      !/^#series=2\.[\w-]+&check=[a-z0-9]+$/.test(link)
    )
      return reply({}, 400);
    const summary = { title, id, updated: Date.now(), version: crypto.randomUUID() };
    await this.store.put({ [key]: summary, [id]: link });
    return reply(summary);
  }
}
