# Leaguepedia snapshot

The snapshots in this folder are data from [Leaguepedia](https://lol.fandom.com/), the League of Legends esports wiki. They are licensed under the [Creative Commons Attribution-ShareAlike 3.0 Unported licence (CC BY-SA 3.0)](https://creativecommons.org/licenses/by-sa/3.0/), the same licence as Leaguepedia's own content. The MIT licence in this repository covers the code only; it does not cover these files.

If you reuse or adapt these files, credit Leaguepedia, link the licence, say what you changed, and share your version under CC BY-SA 3.0.

## Where it comes from

- **Source:** Leaguepedia's Cargo tables, read through its public API at `https://lol.fandom.com/api.php` (`action=cargoquery`).
- **Retrieved** on 1 December 2026 (games and drafts) and 29 December 2026 (players).
- **Pages covered:** every game whose overview page is one of
  - [LCS/2026 Season/Lock-In](https://lol.fandom.com/wiki/LCS/2026_Season/Lock-In) (59 games)
  - [LCS/2026 Season/Spring Season](https://lol.fandom.com/wiki/LCS/2026_Season/Spring_Season) (69)
  - [LCS/2026 Season/Spring Playoffs](https://lol.fandom.com/wiki/LCS/2026_Season/Spring_Playoffs) (29)
  - [LCS/2026 Season/Summer Season](https://lol.fandom.com/wiki/LCS/2026_Season/Summer_Season) (64)
  - [LCS/2026 Season/Summer Playoffs](https://lol.fandom.com/wiki/LCS/2026_Season/Summer_Playoffs) (39)
  - [LCS/2027 Season/Promotion](https://lol.fandom.com/wiki/LCS/2027_Season/Promotion) (23)

  Showmatches are left out. That is 283 games, played between 24 January and 12 October 2026.

## What was exported

| File | Cargo tables | Fields |
|---|---|---|
| `lcs_2026_games.json` | `MatchScheduleGame`, joined to `MatchSchedule` on `MatchId` and to `ScoreboardGames` on `GameId` | Overview page, game and match IDs, game number in the match, blue and red team, winner, first pick, who held First Selection, who chose the side, who chose the pick order, VOD link, patch, date and time (UTC), best-of, tab |
| `lcs_2026_drafts.json` | `PicksAndBansS7`, joined to `MatchScheduleGame` on `GameId` | Game ID, the team picking first and the other team, and each team's five bans and five picks in Leaguepedia's order |

The third file, `lcs_2026_players.txt`, contains 2,830 tab-separated rows from `ScoreboardPlayers`. Fields include game ID, player link, team, in-game role, champion and UTC time. All three files retain Leaguepedia values under shortened field names.

The [build script](../scripts/library.mjs) joins the tables, removes parenthetical disambiguators from display names, omits missing bans, orders picks by role and reconstructs the featured draft sequence. The resulting library and match-derived statistics remain under CC BY-SA 3.0 with credit to Leaguepedia contributors.
