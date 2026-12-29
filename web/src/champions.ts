export type Role = "TOP" | "JNG" | "MID" | "BOT" | "SUP";

export const ROLES: readonly Role[] = ["TOP", "JNG", "MID", "BOT", "SUP"];

export const ROLE_LABEL: Record<Role, string> = {
  TOP: "Top",
  JNG: "Jungle",
  MID: "Mid",
  BOT: "Bot",
  SUP: "Support",
};

export interface Champion {
  id: string;
  name: string;
  role: Role;
  flex: readonly Role[];
}

export interface Catalog {
  champions: readonly Champion[];
  byName: ReadonlyMap<string, Champion>;
}

export const catalog = (champions: readonly Champion[]): Catalog => ({
  champions,
  byName: new Map(champions.map((c) => [c.name, c])),
});
