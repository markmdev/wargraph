export type Role = "TOP" | "JNG" | "MID" | "BOT" | "SUP";
export type Tag = "early" | "scaling" | "engage" | "poke" | "peel" | "pick";

export const ROLES: readonly Role[] = ["TOP", "JNG", "MID", "BOT", "SUP"];

export const ROLE_LABEL: Record<Role, string> = { TOP: "Top", JNG: "Jungle", MID: "Mid", BOT: "Bot", SUP: "Support" };

export interface Champion {
  id: string;
  name: string;
  role: Role;
  flex: readonly Role[];
}

export interface InventedChampion extends Champion {
  tempo: number;
  tags: Tag[];
}

export interface Catalog {
  champions: readonly Champion[];
  byName: ReadonlyMap<string, Champion>;
}

export const catalog = (champions: readonly Champion[]): Catalog => ({ champions, byName: new Map(champions.map((c) => [c.name, c])) });

const TABLE = `
Basalt TOP - -0.3 engage,peel
Cairn TOP JNG 0.4 engage,early
Halbrecht TOP - 0.6 early,pick
Ironvale TOP SUP -0.6 scaling,engage
Kestrin TOP MID 0.5 early,pick
Morrow TOP - -0.5 scaling
Obelisk TOP SUP -0.4 peel,engage
Palisade TOP JNG 0.1 engage
Ravelin TOP MID 0.3 poke
Sunder TOP JNG 0.7 early
Talus TOP - -0.2 scaling,peel
Vantor TOP MID -0.7 scaling
Greave TOP - 0.2 engage,pick
Rampart TOP SUP -0.1 peel
Corvid JNG - 0.8 early,pick
Dusk JNG MID 0.5 pick
Fenwick JNG TOP -0.3 engage,scaling
Gloam JNG - 0.7 early,engage
Harrow JNG - 0.9 early,pick
Lynx JNG - 0.3 pick
Mire JNG SUP -0.4 engage,peel
Nettle JNG TOP 0.2 engage
Quarry JNG - -0.6 scaling
Rook JNG TOP 0.0 engage
Sable JNG MID 0.6 early,pick
Thicket JNG SUP -0.2 engage,peel
Vesper JNG - -0.5 scaling
Wraithe JNG - 0.4 early
Aether MID - -0.6 scaling,poke
Cipher MID BOT -0.2 poke
Ember MID - 0.6 early,pick
Flux MID TOP 0.3 pick
Glint MID BOT -0.4 scaling,poke
Helix MID SUP -0.1 peel,poke
Iridel MID - -0.7 scaling
Lumen MID SUP 0.0 engage,poke
Nocta MID JNG 0.7 early,pick
Prism MID - -0.3 poke
Quasar MID - 0.4 engage
Rune MID BOT -0.5 scaling
Sigil MID SUP 0.2 pick
Tessera MID - 0.5 early
Arbalest BOT - -0.6 scaling,poke
Bolt BOT - 0.6 early
Comet BOT MID -0.3 poke
Dart BOT - 0.7 early,pick
Falcon BOT - -0.7 scaling
Ferro BOT - 0.2 engage
Kite BOT - -0.4 peel,scaling
Lance BOT - 0.5 early
Meteor BOT MID -0.1 poke
Quill BOT - -0.5 scaling
Ricochet BOT - 0.4 early,pick
Salvo BOT MID 0.0 poke
Strafe BOT - 0.3 early
Volley BOT - -0.2 scaling
Anchorite SUP - 0.5 engage,early
Beacon SUP MID -0.3 peel,poke
Bulwark SUP TOP -0.2 peel,engage
Cantor SUP - -0.5 peel,scaling
Chime SUP MID 0.0 poke
Halo SUP - -0.4 peel
Lantern SUP - 0.6 engage,pick
Mender SUP - -0.6 peel,scaling
Oriel SUP - 0.3 engage
Psalm SUP - -0.1 peel
Solace SUP MID -0.3 poke,peel
Tether SUP - 0.7 engage,early
Tidebell SUP - 0.2 engage,pick
Vigil SUP TOP 0.4 engage
`;

export const CHAMPIONS: readonly InventedChampion[] = TABLE.trim()
  .split("\n")
  .map((line) => {
    const [name, role, flex, tempo, tags] = line.trim().split(/\s+/);
    return { id: name, name, role: role as Role, flex: flex === "-" ? [] : (flex.split(",") as Role[]), tempo: Number(tempo), tags: tags.split(",") as Tag[] };
  });

const BY_NAME: ReadonlyMap<string, InventedChampion> = new Map(CHAMPIONS.map((c) => [c.name, c]));

export const EXAMPLE = catalog(CHAMPIONS);

export function champ(name: string): InventedChampion {
  const c = BY_NAME.get(name);
  if (!c) throw new Error(`Unknown champion ${name}`);
  return c;
}

export function playsRole(name: string, role: Role): "primary" | "flex" | "off" {
  const c = champ(name);
  if (c.role === role) return "primary";
  return c.flex.includes(role) ? "flex" : "off";
}
