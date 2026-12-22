import { teamById } from "./history.ts";
import { seriesTeamName, type SeriesState } from "./scenario.ts";

export interface TeamLabel {
  name: string;
  tag: string;
  roster: string | null;
}

function abbreviate(name: string): string {
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const digits = words.length === 1 ? words[0].replace(/\D/g, "") : "";
  if (digits) return (words[0][0] + digits).slice(0, 3).toUpperCase();
  const letters = words.length > 1 ? words.map((word) => Array.from(word)[0]).join("") : (words[0] ?? "");
  return Array.from(letters).slice(0, 3).join("").toUpperCase();
}

export function teamLabel(series: SeriesState, id: string): TeamLabel {
  const team = teamById(id);
  const name = seriesTeamName(series, id);
  if (name === team.name) return { name, tag: team.tag, roster: null };
  return { name, tag: abbreviate(name) || team.tag, roster: series.pools ? null : team.name };
}
