import { createOwnSeries } from "./own.ts";
import type { SeriesState } from "./scenario.ts";
import { applyAction } from "./series.ts";

const opening = createOwnSeries({
  nameA: "Cloud9",
  nameB: "Northern Lights Esports",
  firstSide: "blue",
  firstPick: "red",
  pools: {
    teamA: {
      TOP: ["Aatrox", "K'Sante", "Rumble", "Gnar", "Ambessa"],
      JNG: ["Lee Sin", "Vi", "Xin Zhao", "Viego", "Wukong", "Sejuani"],
      MID: ["Ahri", "Azir", "Orianna", "Taliyah", "Sylas"],
      BOT: ["Jinx", "Kai'Sa", "Ezreal", "Xayah", "Varus"],
      SUP: ["Rakan", "Nautilus", "Alistar", "Rell", "Leona"],
    },
    teamB: {
      TOP: ["Renekton", "Jax", "Camille", "Ornn"],
      JNG: ["Maokai", "Nocturne", "Pantheon", "Vi"],
      MID: ["Aurora", "Yone", "Galio", "Hwei", "Syndra"],
      BOT: ["Ashe", "Corki", "Miss Fortune", "Lucian", "Zeri"],
      SUP: ["Thresh", "Braum", "Neeko", "Poppy"],
    },
  },
  earlier: [
    { side: "blue", winner: "blue", picksA: ["Gnar", "Vi", "Azir", "Jinx", "Leona"], picksB: ["Jax", "Maokai", "Yone", "Ashe", "Thresh"] },
    { side: "blue", winner: "red", picksA: ["Rumble", "Viego", "Orianna", "Varus", "Rell"], picksB: ["Ornn", "Pantheon", "Galio", "Corki", "Braum"] },
  ],
});

export const SHOWCASE_SERIES: SeriesState = [
  "Ahri", "Aurora", "Lee Sin", "Renekton", "Sylas", "Neeko",
  "Nocturne", "K'Sante", "Jarvan IV", "Syndra", "Lucian",
].reduce((series, champion) => applyAction(series, champion), opening);

const entered = ({ nameA, nameB, pools }: SeriesState) => JSON.stringify([nameA, nameB, pools]);

export const isShowcase = (series: SeriesState) => entered(series) === entered(SHOWCASE_SERIES);
