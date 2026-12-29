import { useState } from "react";
import { ChevronRight, RefreshCw, Trash2, Users } from "lucide-react";
import { Button } from "./components/ui/button.tsx";
import { Input } from "./components/ui/input.tsx";
import { LinkBox, Modal, Choice, useDecision } from "./forms.tsx";
import type { Series } from "./series.ts";
import type { Membership, Remote } from "./storage.ts";
import { connect, request, loadShared } from "./space-api.ts";
import { useSharedSeries } from "./shared-hooks/use-team-spaces.ts";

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
  load: (s: Series, row: Remote) => Promise<void>;
  creating: boolean;
}) {
  const [title, name] = useState(""),
    [fresh, create] = useState(creating),
    [error, warn] = useState(""),
    [pending, busy] = useState(false);
  const space = fresh ? undefined : rooms[0];
  const { rows, refresh } = useSharedSeries(space, warn);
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

  const [decide, prompt] = useDecision();
  return (
    <Modal
      title={space?.name ?? "Create a team space"}
      close={() => {
        if (!pending) close();
      }}
    >
      {rooms.length > 0 && (
        <label className="grid gap-1">
          Team spaces
          <Choice
            label="Team spaces"
            op="spaces"
            disabled={pending}
            value={space?.id ?? "new"}
            choices={[
              ...rooms.map((r): [string, string] => [r.id, r.name]),
              ["new", "Create another space…"],
            ]}
            onChange={(v) => {
              const target = rooms.find((room) => room.id === v);
              if (target) select(target);
              warn("");
              create(!target);
            }}
          />
        </label>
      )}
      {space ? (
        <>
          <p>Anyone with this link can see and edit the series published here. Keep it within your team.</p>
          <LinkBox key={space.id} url={location.origin + "/draft#space=" + space.secret} />
          <div className="flex items-center justify-between border-t pt-3">
            <b>Shared series</b>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Refresh team space"
              disabled={pending}
              onClick={() => refresh()}
            >
              <RefreshCw />
            </Button>
          </div>
          {!rows && !error && <p>Loading series…</p>}
          {rows?.length === 0 && <p>Open a series and choose Publish to team to add it here.</p>}
          <div className="max-h-[36dvh] divide-y overflow-auto">
            {rows?.map((row) => (
              <div className="flex items-center gap-2 py-1" key={row.id}>
                <button
                  className="flex grow items-center justify-between gap-2 rounded-lg p-2 text-left hover:bg-accent"
                  data-op="open-team"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      const { series, remote } = await loadShared(space, row.id);
                      await load(series, remote);
                    })
                  }
                >
                  {row.title}
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  data-op="remove-team"
                  aria-label="Remove shared series"
                  disabled={pending}
                  onClick={() =>
                    run(async () => {
                      if (
                        !(await decide(
                          "Remove shared series?",
                          row.title + " will be removed for everyone in this space.",
                          "Remove",
                        ))
                      )
                        return;
                      await request(space.secret, { action: "remove", id: row.id, version: row.version });
                      refresh();
                    })
                  }
                >
                  <Trash2 />
                </Button>
              </div>
            ))}
          </div>
          <Button
            variant="outline"
            data-op="leave"
            disabled={pending}
            onClick={async () => {
              if (
                await decide(
                  "Leave " + space.name + " on this device?",
                  "You’ll need the link to get back in. Cancel to copy it first.",
                  "Leave",
                )
              )
                leave(space);
            }}
          >
            Leave space on this device
          </Button>
        </>
      ) : (
        <>
          <p>
            Share plans and champion pools with your team. Anyone who has the link can see, edit or remove the
            series you publish.
          </p>
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (pending || !title.trim()) return;
              void run(async () => {
                const secret = Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) =>
                  b.toString(16).padStart(2, "0"),
                ).join("");
                select(await connect(secret, title.trim()));
                create(false);
                name("");
              });
            }}
          >
            <label className="grid gap-1.5">
              Team space name
              <Input maxLength={48} value={title} onChange={(e) => name(e.currentTarget.value)} />
            </label>
            <Button data-op="create-space" disabled={!title.trim() || pending}>
              <Users />
              Create team space
            </Button>
          </form>
        </>
      )}
      {error && (
        <p className="text-rival" role="alert">
          {error}
        </p>
      )}
      {prompt}
    </Modal>
  );
}
