# The Leviathan — facts spec

Sourced facts for the Awakened Leviathan. Simulator choices that no source settles are in the [open questions](./leviathan-open-questions.md).

Sources:
- **W** = [The Leviathan](https://oldschool.runescape.wiki/w/The_Leviathan), revision 15413671 (23 November 2026).
- **S** = [The Leviathan/Strategies](https://oldschool.runescape.wiki/w/The_Leviathan/Strategies), revision 15416382 (26 November 2026).
- **RL** = RuneLite gameval (BSD-2-Clause), at `9af7b54deaac35b3153af06195d66c1d68fbea5a`. The animation and spotanim names were read at `5d515bc6bc2dc3b1d79629088858ecb48b5a3ae4`.
- **C** = pinned cache 2772.
- **R1** = a normal-mode (post-quest) kill recorded with the Scim recorder (schema 6): `20261130-201117-region-8291.jsonl`, 1:31.80. Its ticks are quoted as recorded. Awakened mode shares the animations; R1's timings are corroboration for Awakened.
- **R2** = an Awakened attempt that ended in death, recorded the same way: `20261130-202706-region-8291.jsonl`. Its ticks are quoted as recorded.
- **P1** = an RSProx text dump of the server stream of a complete Awakened kill through the enrage, `leviathan-awakened-packet-data-1.txt` (boss spawn on tick 6604, death on 7162). Its ticks are quoted as recorded. The stream carries no date; it is the oldest of the packet logs (its hit sound 7031 has range 15 where P2, N and every recording from 2026-11-25 on have 10).
- **P2** = a packet log of the end of an Awakened attempt that died in the enrage, `leviathan-awakened-packet-data-(incomplete-death)-2.txt` (ticks 2754–2875; the enrage wound on 2852, the killing hit on 2869).
- **N** = a packet log of part of a normal-mode fight, `leviathan-normal-packet-data-1.txt` (ticks 1420–1479: two volley roars, four bites and one stun). Its ticks are quoted as recorded.
- **R3–R7** = five more of the contributor's Scim recorder recordings of 2026-12-01 (region 8291). R3 shows bites (ticks 140, 204, 217 and 312), a roar's rubble and a spit pushing the player (184 and 205) and a Smoke Blast telegraph (156); R4 a Lightning Barrage telegraph (60); R7 is an Awakened fight, with the tornado's spawn (389) and a spit push (113); R3–R6 show the Tails. The recordings are not in the maintainers' copy of the captures and their file names were not given, so these labels cannot be mapped to files and their ticks cannot be checked here. The fixtures cite five 2026-12-01 recordings by file stem (`20261201-105540`, `-145249`, `-150346`, `-150653` and `-153558`), which may include some of them; which, if any, is not recorded.
- **L** = a community Line Markers export (RuneLite's Line Markers plugin) for the fight, shared 2026-12-08: the lines cutting the platform into the eight wedges round the pool that the wound's sections follow (`SECTION_EDGES` in `arena.ts`).
- **Third-party recordings** = the 76 community RuneLite recordings of 2026-11-25 to 2026-12-01 (both modes), cited by date and start time, their ticks relative to each recording's start.

Tick bases: P1, P2 and N ticks are as logged. R1 and R2 ticks are quoted as recorded (absolute) unless marked relative. R1's boss spawned on absolute tick 357 and R2's on 1239; a relative tick is the absolute tick minus that spawn tick (R1's 489 is relative 132, R2's 1739 is relative 500). The fixtures use relative ticks; the policy and the open questions follow this page's rule, absolute unless marked relative.

## Identity and arena

| Fact | Value | Source |
|---|---|---|
| NPC | 12214 `LEVIATHAN`, "The Leviathan", size 7, models 49285 and 49283, idle 10276. The infobox gives 12214 for both post-quest and Awakened. | C; RL `NpcID`; W infobox `id1`, `id2` |
| Map square | 32_99, region 8291 | RL `DiscordGameEventType.BOSS_THE_LEVIATHAN`; R1 header region 8291 |
| Footprint | South-west tile (30, 33), the 7×7 gap in the platform's floor slabs | C, map square 32_99 |
| Platform | 320 tiles under the 1×1 floor slabs: LOCs 49225–49227 (model 48891, a flat slab 182–185 units up), with side walls 49224. The loc type scales the slab to 75/128 of its height, so its top is 108 units up. The tiles under them are bridge tiles whose overlay (300) is hidden, so the slab tops are the floor: the scene stands actors, graphics, projectiles, rubble and tile markers on them (`floorLocs`) | C |
| Rubble | LOC 47590 `LEVIATHAN_RUBBLE`. It becomes 29733 7 ticks after the death, the tick after the Leviathan is removed (R1: death on 504, rubble gone on 511; P1: death clip on 7162, removed on 7168, 46 rubble tiles turned to 29733 on 7169) | RL `ObjectID1`; R1 ticks 386–511; P1 7162–7169 |
| Abyssal pathfinder | NPC 12220 `LEVIATHAN_BUFF_NPC`, spawn animation 10296 | RL `NpcID`; R1 tick 493 |
| Tornado | NPC 12222 `LEVIATHAN_TORNADO` | RL `NpcID` |

## Stats

These are synced into `src/data/osrs/monsters.json` from the Wiki's `infobox_monster` bucket, version "Awakened". The W infobox numbers its versions `1` post-quest, `2` Awakened, `3` quest.

| Stat | Awakened (`2`) | Post-quest (`1`) | Source |
|---|---|---|---|
| Combat level | 1,157 | 798 | W `combat1`, `combat2` |
| Hitpoints | 2,700 | 900 | W; S Awakened mode |
| Attack, Strength, Defence | 525, 630, 287 | 300, 360, 250 | W |
| Magic, Ranged | 280, 280 | 160, 160 | W |
| Max hit: melee orb and bite, ranged orb, magic orb, Smoke Blast | 86, 41, 55, 75 | 50, 24, 32, 60 | W `max hit2`, `max hit1` |
| Ranged defence: light, standard, heavy | 50, 50, 25 (heavy 50 → 25 on 29 May 2024) | same | W infobox and Changes |

Other Awakened modifiers: it is "immune to stat drains" (S, Awakened mode). The boulder max hit, 25, is the normal value (S, Fight overview); no source gives an Awakened one. It does not regenerate hitpoints: P1's 71 HP updates (varbit 6099) from the spawn on 6605 to the kill on 7162 never rose, each continuing from the last, and P2's 17 neither, so the simulator opts it out of the default NPC regeneration ([NPC regeneration](./npc-regeneration-open-questions.md)).

## Animations and graphics

Names come from RL `AnimationID` and `SpotanimID`. Lengths come from C. "How it plays" is from R1.

| Name | Id | Length | How it plays (R1) |
|---|---|---|---|
| Idle | 10276 (10277 alternate) | 4 ticks | Its pose between actions |
| Projectile start | 10278 | 1 tick | On the launch tick of an orb in a 2- or 3-tick volley, and of the first orb in a 1-tick volley |
| Projectile single | 10281 | 1 tick | On the tick after a start |
| Projectile loop | 10279 | 1 tick, looping | Held through every later orb of a 1-tick volley |
| Projectile end | 10280 | 1 tick | On the tick after a loop's last orb |
| STUN_01 | 10282 | 3 ticks | The roar after each volley, the enrage roar, and the break from a stun when the wound is hit |
| Stun idle | 10294 | 4 ticks | Its pose while stunned |
| Melee (bite) | 10283, 10284 | 2 ticks | Not in R1 |
| 360 start, loop, end | 10285, 10286, 10287 | | Not in R1 (Lightning Barrage) |
| Spit start, loop | 10288, 10289 | | Not in R1 (Smoke Blast) |
| Explosion start | 10290 | 5 ticks | Not in R1 |
| Spawn | 10291 | 3 ticks | As it appears |
| Death | 10293 | 6 ticks | As it dies |
| Launch flash, single form: ranged, melee, magic | Graphics 2484, 2485, 2486 | 1 tick | On it, with each start |
| Launch flash, loop form: ranged, melee, magic | Graphics 2481, 2482, 2483 | 1 tick | On it, with each looped orb |
| Orbs: ranged, melee, magic | Projectiles 2487, 2488, 2489 | | Packet start 30 cycles after launch, slope 30, start offset 124, height 550 → 100 |
| Orb impacts: ranged, melee, magic | Graphics 2490, 2491, 2492 | | |
| Falling rock that breaks | Graphics 2475, 2476 | 7 ticks | At a roar, on random tiles, 20, 50 or 80 cycles after it |
| Falling rock that stays | Graphics 2477–2480 | 7 ticks | At a roar, 50 cycles after it, on the player's tile |
| Stun impact | Graphic 2379 `SHADOW_BARRAGE_IMPACT_LARGE` | | On it, on the tick after the stun message |
| Pathfinder spawn | Graphic 2298 `LEVIATHAN_BUFF_SPAWN` | | 20 of them at the enrage roar |
| Explode | Graphic 2494 | 3 ticks | Not in R1 |
| 360 ground, lightning | Graphics 2503, 2504 | | Not in R1 |

## Mechanics

| Fact | Value | Source |
|---|---|---|
| Volley sequence | 1: "3 tick attacks with magic and ranged". 2: "2 tick attacks with magic and ranged". 3: "2 tick attacks with all three styles". 4: "1 tick attacks with magic and ranged". 5: "1 tick attacks with all three styles". 6: all three styles, "2 ticks to react". 7: all three styles, "1 tick to react". | S, Fight overview |
| Progression | It moves down the list "whether you stun or not" | S, Fight overview |
| Recorded volleys | Steps 1–6 fired 6, 8, 8, 12, 10 and 10 orbs. Each hit landed 5, 5, 4, 3, 3 and 2 ticks after its launch: the packet starts 30 cycles after launch, and the flights were 120, 120, 90, 60, 60 and 30 cycles. Step 7's two orbs (cut short by a stun) flew 20 cycles. R2 confirms the Awakened counts and flights: step 3 fired 8 orbs with 90-cycle flights, step 4 fired 12 with 60-cycle flights. R2's first orbs came 4 and 6 ticks after the spawn (2-tick gap, 120-cycle flights) where R1's came 4 and 7, so the Awakened fight opens on step 2. | R1 ticks 361–477; R2 |
| Prayer | "protection prayers will fully block these attacks" | S, Fight overview |
| Roar | "debris to fall around the arena, with one falling down on the player's location as a permanent spawn". "up to 7 chip damage from the roar". The debris is avoided "by moving at least 1 tile away". | S, Fight overview |
| Recorded roar | The debris falls one volley interval after the last orb (3 ticks after step 1's, 2 after a 2-tick step's, 1 after a 1-tick step's). The roar's chip hit lands the next tick. The next volley starts 5 ticks after the debris after a 2- or 3-tick step, and 6 after a 1-tick step. Each roar dropped 13–28 rocks; exactly one "stays" rock fell on the player's tile, and rubble LOC 47590 appeared there 7 ticks after the roar. The first roar dropped two more "stays" rocks elsewhere. | R1 ticks 376–477 |
| Awakened blocker | "increased, from one to five dropped in a "+" style formation on the player" | S, Awakened mode |
| Recorded bite | A bite animation on tick 1724 landed a 53 on 1725, one tick later. A bite does not count toward the volley's orbs: step 4 still fired its 12 around it. | R2 ticks 1724–1725 |
| Bite | Only when the player is "directly next to the pool (including diagonal tiles)". No warning animation; Protect from Melee fully blocks it; rarely used, since it "interrupts the volley sequence". | S, Fight overview |
| Melee | "Your melee attacks can't reach the lure!" | W, Fight overview |
| Stun | "any type of shadow spell". It "will stay still for 15 ticks (9 seconds)". "Damage against it is capped at 10 when stunned". In Awakened mode, "Stuns are 50% shorter in length". | S, Fight overview and Awakened mode |
| Recorded stun | "Your spell stuns the Leviathan!" on tick 478. Stun idle from 479 until the wound hit on 489. | R1 |
| Wound | During a stun, "attack the gaping wound on its backside". Ranged deals at least "~65% of your maximum hit"; magic rolls accuracy but "will deal double damage". It then "will break out of its stun" and uses a special attack. | S, Fight overview |
| Progress reset | "Stun and attack the gaping wound … OR Stun and have done 25% of The Leviathan's health in damage". It then resets "to the 2nd attack style on the list", and to the 3rd on the second stun (normal mode). In Awakened mode R2's eight post-wound volleys all fired 2-tick, 90-cycle orbs, the 3rd step every time, so the simulator resets to it on every wound or 25% reset. | S, Fight overview; R2 |
| Stun and attack delay | "Stunning the Leviathan resets the player's attack delay" | S, Awakened mode |
| Specials | Lightning Barrage and Smoke Blast alternate. The first is the Lightning Barrage if the debris appears east and west, the Smoke Blast if north and south ("assuming that the Leviathan was not stunned before a volley ended"). Damage to it "is reduced by 33% for the duration of each special attack". | S, Special attacks |
| Lightning Barrage | Lightning chases the player ("Run in a tight circle"), while orbs land across the arena with a 1×1 area, "never on the tiles surrounding the pool". Since 7 February 2024 it launches 1 tick later if the player has more than 25 HP. | S, Special attacks; W Changes |
| Smoke Blast | It spits debris onto the player's tile "every tick". Each takes "two ticks to land". "After throwing ten debris", it discharges a smoke blast that standing behind the left-behind debris avoids. Up to 59 (S) or 60 (W `max hit1`) in normal mode; "70+" (S) or 75 (W `max hit2`) in Awakened. "Beginning the enrage phase during this special attack will NOT interrupt the smoke blast" (S), which R1 contradicts (Recorded wound and enrage, below). | S, Special attacks and Awakened mode; W |
| Recorded wound and enrage | The wound hit of 57 on absolute tick 489 (relative 132) took it from 36/140 to 27/140 of its health. On the same tick came "You hit the Leviathan right in its weak spot!", "The Leviathan begins to spit out debris..." and STUN_01: the Smoke Blast began, and its 2494 never came. The enrage roar's set of debris fell on 490 (relative 133), as in P1 (wound 7129, debris 7130) and P2 (2852, 2853), and its chip hit landed on 491. On 493 (relative 136), "The Leviathan focuses on you intensely..." appeared and the pathfinder spawned at (27, 42) (client tile). The first enraged orb launched on 495 (relative 138). | R1 |
| Tornado | Awakened: at 50% (1,350) a tornado "will spawn in the arena and move towards the player", dealing "40+ damage" on contact | S, Awakened mode |
| Enrage | At 20% (180 normal, 540 Awakened) it roars, drops "one set of debris", and an abyssal pathfinder spawns. Debris then "will continually drop from above, including the permanent blocker debris". Normal: attack speed 2, magic and ranged orbs only, bites still possible. Awakened: "attack speed is doubled to one tick". | S, Enrage phase and Awakened mode; W |
| Recorded enrage (Awakened) | Orbs every tick from 7136 to 7161, magic and ranged, with a 60-cycle flight, landing 3 ticks after launch | P1 |
| Recorded enrage start (Awakened) | From the wound: its clip on 0, the debris set and the pathfinder's arrival graphics on 1, the roar clip and the chip on 2, the pathfinder on 4, the first orb on 7 | P1 (7129), P2 (2852) |
| Recorded pathfinder spawns | 77 enrages (70 normal-mode roars between volleys, 7 Awakened wounds): the pathfinder 3 ticks after the enrage debris every time, its 20 arrival graphics on its spawn corner every time. 72 on (27, 42); 5 Awakened on (39, 42), each with (27, 42) free and rubble on (25, 40)–(25, 43). Every corner it skipped had rubble within 2 tiles of its centre, and every corner it took had none (`LEVIATHAN_PATHFINDER_SPAWNS`) | Third-party recordings 2026-11-25 to 2026-12-01; P1 (7130), P2 (2853) |
| Recorded piercing (Awakened) | Correctly prayed orbs outside the pathfinder's area: magic 17, 15, 27, 24, 16 of 55, ranged 10 of 41. The ranged 0 on 2868 was inside the area (3 tiles from its centre as the tick began) | P2 (2862–2868) |
| Recorded enrage (normal mode) | Orbs every 2 ticks from 495 (relative 138, 6 ticks after the enrage roar), magic and ranged, with a 120-cycle flight | R1 ticks 495–503 |
| Recorded stuns (Awakened) | 11 stuns. Unbroken stuns held the stun idle for 8 and 9 ticks (1687–1694 and 1714–1722). Nine wound hits landed, each on the 9th, 10th or 11th tick after the stun message (relative 389 → 398 the 9th; `LEVIATHAN_STUNS`). | R2 |
| Recorded specials | Lightning Barrage and Smoke Blast alternated, Lightning first. Lightning: 10285 three ticks after the break, the 10286 loop for 35 ticks, then 10287. Smoke Blast: 10288 +3, 10289 +4, 10290 +13, 10287 +16, with projectile 2472 landing in 60 cycles. Rubble appears on the player's tiles every 2 ticks, 5–6 per blast. | R2 |
| Recorded Lightning Barrage | Five barrages. The beam (graphic 2503, 2 cycles later per ring out) shows from 7 to 41 ticks after the wound, with spotanim 2493 on the boss each tick. It points in 20 directions, 18° apart and half a step off the cardinals, starts beside the player's quadrant and turns one step a tick towards the player's tile two ticks before, holding within half a step. Each beam hit (18, 22, 22, 19, 18) came on the tick the beam lit the tile the player stood on as it began. Orbs (projectile 2506 from the boss centre, marker 1446, landing 2504) launch in bursts as the beam turns onto every fourth direction (45 of 46), 1–13 per burst, landing 4–6 ticks later on only 28 tiles; one hit the player for 11. | R2, wounds on 1257, 1351, 1448, 1541 and 1637; beam hits on 1656, 1658, 1659, 1667 and 1668, the orb hit on 1657 |
| Recorded tornado | NPC 12222 spawned on tick 1520 at (34, 41) with the boss at 70/140, moved 1 tile per tick towards the player (diagonals included), and despawned on tick 1740. On 1610 it reached the player's tile; its contact hit of 44 landed on 1611 and it stood still until 1617. | R2 ticks 1520–1740; fixture `LEVIATHAN_TORNADO` |
| Recorded plus | The plus of five centres on the player's server tile on the roar tick (absolute 1709, relative 470, gives (27, 45); absolute 1739, relative 500, gives (27, 28)). The 1709 roar's rubble appeared 7 ticks later, on 1716. The 1739 roar has no recorded rubble (fixture `LEVIATHAN_PLUS` `rubbleTick` null): the player died at roar + 7, on 1746. | R2 ticks 1709–1746 |
| Pathfinder | It spawns in the north-west corner of the arena; if debris blocks that tile, the next corner clockwise. Its area is 5×5, or 7×7 in Awakened. Outside it, the Leviathan's attacks "pierce through protection prayers". Inside it, the player has "perfect accuracy and an increased minimum hit" (magic: "doubled damage instead of perfect accuracy"); the minimum is 20% of the max hit (W, from Mod Ash). Since 16 August 2023 the orbs don't pierce prayer between the enrage and the pathfinder's spawn. | S, Enrage phase and Awakened mode; W Changes |
| Recorded pathfinder | It spawned at (27, 42) on absolute tick 493 (relative 136), stood for 4 ticks, then moved 1 tile east per tick from 497 (relative 140). It despawned on the death tick, 504. These ticks and tiles are the client's: the server is one tick ahead (its tile stood through relative 138 and stepped from 139), and its server tile is the south-west tile, the centre − 1 on each axis ((26, 41) at spawn). | R1 |
| Death | All debris is removed | S, Enrage phase; R1 tick 511 |

Most of the R1 and R2 facts above that carry ticks are pinned as data in [`leviathanCapture.ts`](../../src/encounters/leviathan/__tests__/fixtures/leviathanCapture.ts), with ticks relative to each boss spawn: R1's volleys for steps 1–6, its stun (`LEVIATHAN_WOUND_SHOTS`), enrage roar, first enraged orb and pathfinder; R2's opening and step-3 volleys, stuns, wound hits and specials, first Lightning Barrage and Smoke Blast, tornado, "+" roars and orb tiles. These are not, and rest on the recordings themselves: R1's step-7 orbs and their 20-cycle flight, its roar rock counts, chip ticks, the wound hit's 57 and the rubble's removal on 511; R2's step-4 volley of 12 orbs and the bite inside it (1724–1725), the post-wound volleys after the first, the unbroken stuns' idle ticks and resumes (1687–1695, 1714–1723), the other four Lightning Barrages and the beam and orb hits (1656–1668).
