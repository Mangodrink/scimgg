# Webweaver bow

Implemented: the charged bow, its ordinary shot and Swarm. The Wilderness passive and revenant ether are not.

Covers the charged Webweaver bow (`ItemID.WILD_CAVE_WEBWEAVER_CHARGED = 27655`); the uncharged bow
(`WILD_CAVE_WEBWEAVER_UNCHARGED = 27652`) cannot fire. Gameval names are from RuneLite
(BSD-2-Clause), `runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Wiki pages were read on 2026-11-29 at the revisions
given.

## Combat

From [/w/Webweaver_bow](https://oldschool.runescape.wiki/w/Webweaver_bow) (rev 15309891):

- A bow (`bow` category): speed 4, so Accurate 4, Rapid 3 and Longrange 4 ticks, and attack range 9,
  10 on Longrange, from the pinned cache's stats (+85 ranged attack, +65 ranged strength). It
  "generates its own ammo", so it needs no arrows.
- **Revenant ether.** It "requires revenant ether to fire", 1 per shot.
- **Wilderness passive.** "When attacking any NPC in the Wilderness, an additional 50% ranged
  accuracy and damage boost is applied." The simulator has no Wilderness.

## Swarm

"Swarm, which consumes 50% of the player's special attack energy. The special attack hits an enemy
four times in succession with doubled accuracy" (/w/Webweaver_bow § Special attack), rolled
separately: "It doubles the value used for the accuracy roll on all four. Yes, they're rolled
separately" (Mod Ash, 8 April 2023, cited there): four independent hits, each with the ordinary
attack roll doubled.

- **Damage.** Each hit deals "up to 40%, rounded up, of the player's max hit" (/w/Webweaver_bow § Special
  attack): the simulator caps each hit at `ceil(max × 2 / 5)` everywhere but where an encounter imposes its own
  damage roll (`EncounterEngineRules.playerDamageRoll`), which replaces the cap. No recorded Swarm tests the cap:
  every one was cast at the Awakened Leviathan from inside its pathfinder's area, whose roll it is, and there the cap
  does not hold. Observed in game (community encounter recordings), 7 specs in 5 recordings; for every spec the
  ordinary max hit was computed with this repository's formula from the recorded gear, prayer and Ranged level
  (Rigour but for the 28, cast without it):

  | Max hit | Hits    |
  |--------:|---------|
  | 35      | 17, 14, 18, 34 |
  | 34      | 29, 24, 25, 27 |
  | 34      | 9, 26, 30, 13  |
  | 28      | 28, 22, 26, 20 |
  | 35      | 35, 19, 35, 14 |
  | 37      | 30, 37, 33, 36 |
  | 37      | 10, 35, 31, 29 |

  No hit exceeds the computed max, all four max-hit splats (28, 35, 35, 37) equal it, and 23 of the
  28 are above 40% of it rounded up (12 to 15). All seven were cast inside the pathfinder's area (recordings of 25
  and 26 November 2026), as were the five below, so every recorded Swarm hit had the area's perfect accuracy and roll
  (`LEVIATHAN_AREA_RANGED_HITS`).
- **At the Awakened Leviathan.** Five more specs by the recording's player, in the pathfinder's area, from the two Awakened packet logs (P1 7134 and 7138, P2 2856 and 2859) and one recording (30 November 2026, tick 495). The packet logs carry no equipment, but their hits fit elite void (or) with Dizana's quiver, Necklace of rupture, Avernic treads (max), Venator ring, Rigour, Ranged 112 and Rapid, whose ordinary max hit in this repository is 37 for Swarm and 88 for the Twisted bow: P1's Swarm showed a max-hit splat of 37 (7137), and its Twisted bow hit 83 on 7157 without one, so that bow's max was above 83. P2's 35 (2862) was not shown as a max hit either. With Masori (f) and Zaryte vambraces in place of the void, as the same player wore in a recording of 1 December 2026, the maxes are 35 and 83.

  | Source | Hits |
  |---|---|
  | P1 7134 | 15, 37 (max-hit splat), 35, 16 |
  | P1 7138 | 36, 33, 25, 32 |
  | P2 2856 | 19, 28, 11, 26 |
  | P2 2859 | 25, 35, 32, 31 |
  | Recording, 30 November | 19, 33, 32, 18 |

  Every hit landed, none below 11 (the area's 20% minimum is 7), and the first hit came 2 ticks after the cast and the other three a tick later, as above. No hit exceeds 37. The same player's Twisted bow in Masori, outside the area, showed max-hit splats of 83 (recording 1 December 2026, twice), the 83 this repository computes for that gear. Every recorded max-hit splat at the Leviathan equals this repository's max for its setup: the Twisted bow's 83 (Masori, rupture, treads), 88 (void, rupture, treads), 77 (Masori, no necklace or boots) and 81 (void, Phoenix necklace, no boots), and Swarm's 35 and 37, and 28 without Rigour.
- **Damage roll inside the area (Fitted).** The hits run high for one uniform roll: their mean is 0.737 of the
  computed max for the seven specs above and 0.727 of 37 for the five at the Leviathan, where one roll uniform from
  the area's 20% minimum gives 0.60. The area's other ranged hits run as high (a mean of 0.74 of the max for 434
  normal-mode blowpipe hits), and two rolls from 20% keeping the higher fit them all better than one
  ([Leviathan open question 14](../encounters/leviathan-open-questions.md)): for the 48 Swarm hits at their computed
  max (the five at 37), log-likelihood −155.0 against −162.7. So inside the area each Swarm hit takes the area's roll,
  two rolls from 20% of the full max hit, in place of the 40% cap (maintainer decision; [Leviathan open question
  18](../encounters/leviathan-open-questions.md)). Earlier fits of best-of rolls lifted to 20% put the best of 3
  first (one roll −172.4, best of 2 −157.2, best of 3 −155.8, best of 4 −160.1, one roll uniform from the minimum
  −162.7). Whether the cap holds outside the area, as the Wiki says, is untested: settled by Swarm hits away from the
  Leviathan.
- **Poison.** "Each hit also has a chance to inflict poison, starting at four damage." Severity 20
  starts at 4, since poison damage is `floor((severity + 4) / 5)`
  ([/w/Poison](https://oldschool.runescape.wiki/w/Poison), rev 15409179). The page gives no chance;
  each hit takes /w/Poison's ranged one, "1/8 for ranged" (Mod Ash, 5 July 2017: "Damage must be
  non-zero"). Using that chance would be a simulator policy.
- **Timing.** Observed in game on all 11 recorded specs, 4 to 5 tiles from the size-7 Leviathan (the 7
  above, and P1 7134 and 7138, P2 2856 and 2859): the first hit lands 2 ticks after the cast and the other
  three together a tick later, where an ordinary Twisted bow arrow from the same tiles lands 3 ticks after
  its launch. The special's own hit delay of 2 (`hitDelayTicks`, registry.ts) replaces the bow's timing, the
  other three hits a tick after it. The same 2 from 6 or more tiles, unrecorded, is a simulator policy.

## Visuals and sounds

Observed in game (community encounter recordings), 7 specs by the recording's own player:

- **Swarm.** `HUMAN_SPECIAL01_WEBWEAVER = 9964` with `FX_WEBWEAVER01_LAUNCH_SPOTANIM = 2354` on the
  player at height 0, on the cast cycle, 7/7. The 50% energy drop is visible on 7/7. No sound plays,
  local or `area_sound`, that is attributable to the spec, and no projectile attributable to it.
  `FX_WEBWEAVER01_IMPACT_SPOTANIM = 2355` was never seen, so it is not shown.
- **Ordinary shot.** Never observed: no recording has one, by its player or any other (all 122
  recordings scanned; the recordings' player used another bow for ordinary shots). No recording
  shows the cache's wild cave bow arrows (1574, 1611, 2282, 2283) or `FX_WEBWEAVER01_IMPACT_SPOTANIM`
  at all. The wiki gives no graphic: the bow "is identical in function to Craw's bow" (/w/Webweaver_bow),
  and [/w/Craw's_bow](https://oldschool.runescape.wiki/w/Craw%27s_bow) (rev 15411947) describes no
  projectile either; Craw's bow is not in the repository. Nor do the wiki's sound ID lists name a
  sound for either bow.
  - **Arrow and launch graphic (unconfirmed).** RuneLite gameval names two "wild cave" bow arrows, the
    revenant ether bows': `WILD_CAVE_BOW_ARROW_TRAVEL = 1574` / `_LAUNCH = 1611`, and
    `WILD_CAVE_BOW_ARROW_TRAVEL02 = 2282` / `_LAUNCH02 = 2283`. In the pinned cache the first pair is
    model 3473, an older model from Craw's bow's era, and the `02` pair model 47410, which sits between
    the Venator bow's arrow (46991, 46993) and Swarm's own graphics (`FX_WEBWEAVER01_*`, 47227) from
    the Webweaver's release, so it is likely the Webweaver's: 2283 on the player, 2282 in flight. Its
    launch graphic uses sequence 366, as dragon arrows' 1116 does.
  - **Animation (unconfirmed).** The uncharged bow's generated attack animation is `HUMAN_BOW = 426`.
