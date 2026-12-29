import { ROLES, type Champion, type Role } from "./champions.ts";
import { other } from "./fearless.ts";
import type { Team } from "./history.ts";
import { openRoles } from "./policy.ts";
import { sideTeam } from "./scenario.ts";
import { applyAction, landingRole } from "./series.ts";
import { hasPool, pools, project } from "./warroom.ts";
import type { DeskView } from "./view.ts";

export interface PoolFit {
  seat: "us" | "them";
  team: Team;
  role: Role | null;
  comfort(champion: string): boolean;
  plays(champion: Champion, role: Role): boolean;
}

export function openRole(view: DeskView, role: Role | null): Role | null {
  const { step, current } = view;
  return role && step?.kind === "pick" && openRoles(current.actions, step.side).includes(role) ? role : null;
}

export function poolFit(view: DeskView, filter: Role | null): PoolFit | null {
  const { room, current, step } = view;
  if (!step) return null;
  const team = step.kind === "pick" ? step.team : sideTeam(room.game, other(step.side));
  const seat = team.id === room.series.teamA ? "us" : "them";
  const pools = room.pools[seat];
  const role = view.target ?? openRole(view, filter);
  const judged = (champion: string): readonly Role[] => {
    if (step.kind === "ban") return filter ? [filter] : ROLES;
    return [role ?? landingRole(room.series, current.actions, step.side, champion)];
  };
  return {
    seat,
    team,
    role,
    comfort: (champion) => judged(champion).some((r) => pools[r].includes(champion)),
    plays: (c, r) => c.role === r || c.flex.includes(r) || pools[r].includes(c.name),
  };
}

export function previewPick(view: DeskView, champion: string, role?: Role) {
  const { room, current, step } = view;
  if (!view.editable || step?.kind !== "pick" || !current.pools.next || (!hasPool(room, "us") && !hasPool(room, "them"))) return null;
  const series = { ...room.series, game: { ...room.game, actions: current.actions } };
  const game = applyAction(series, champion, view.target ?? role).game!;
  const projection = project({ ...room, game });
  return pools(room, game.actions, projection.actions).next;
}
