# General Graardor (Bandos) facts spec

Solo, normal-mode General Graardor in the God Wars Dungeon, played with the Wiki's altar-door
method on the middle row. This file holds the sourced facts. What the sources do not settle is in
[`bandos-open-questions.md`](./bandos-open-questions.md), and what the simulator decided past the
evidence is in [`bandos-policy.md`](./bandos-policy.md).

Every fact carries one of these evidence classes:

| Class | Meaning |
|---|---|
| cache | Read from the game cache (ids, sizes, map data) |
| wiki | OSRS Wiki article text, infobox or tile-marker module |
| runelite | RuneLite `gameval` constant names (BSD-2-Clause) |
| video | Gameplay video (V) stepped one frame per tick and read against the uploader's tile markers and true-tile overlays; the timestamp is given |
| derived | Follows from the facts above by a shared engine rule; the rule is named |
| regression | What the simulator does, pinned by a named test. A statement about the simulator, not about the game |
| packet | Read from a packet capture (K12, P, A-3282 or A-1461); the ticks are that capture's own |
| inferred | Follows from packet rows without being one. Used for K12's floor clicks: the transcript has no row for a click on the floor, so each is read from the run it starts and the tile where that run ends |

K12 is the one capture of the method itself: a normal-mode session of 12 kills on the altar-door
lap, with every shot, altar click, door click, hitsplat and NPC tile on every tick. It covers the
lap, the holds, the bow's hit delay, his attacks when the lap goes wrong, in-room respawns and the
sergeants' appearance. The other three captures cover the sergeants and, from the archive, his slam
packets and tile sharing. A-3282 is Grid Master, so its timings and graphics carry over but its
damage and spawn schedule do not. The video is a second player on the same lap. It agrees with K12
on the shot ticks, the shot tiles and both holds. It differs on the sergeants' delay in one respawn
of four and by one tick on when Graardor disappears; both are in the open questions.

## Sources

| Key | Source |
|---|---|
| C | Game cache, the pinned OpenRS2 archive entry 2772 (live, build 242). Every cache row below is asserted against it by `src/encounters/bandos/__tests__/bandosArena.cache.test.ts`, which runs after `npm run setup` and is skipped without it. The facts were first read from entry 2762 (the same build, a week older) and came out identical |
| RL | RuneLite `runelite-api/src/main/java/net/runelite/api/gameval/{NpcID,AnimationID,SpotanimID,ObjectID}.java` at `ad6f3aa791099b9bca4447bd0cf86dd1fba6ae72` |
| W-S | [General Graardor/Strategies](https://oldschool.runescape.wiki/w/General_Graardor/Strategies), section Altar-door, retrieved 2026-12-11 |
| W-TM | [`Module:Tile_markers/General_Graardor_altar-door.json`](https://oldschool.runescape.wiki/w/Module:Tile_markers/General_Graardor_altar-door.json), as shown on W-S, retrieved 2026-12-11 |
| W-G | [General Graardor](https://oldschool.runescape.wiki/w/General_Graardor) infobox and text, retrieved 2026-12-10 |
| W-H | [Hit delay](https://oldschool.runescape.wiki/w/Hit_delay), as cited by `src/core/combat/hitDelay.ts`: an attack onto an NPC lands one tick later than the same attack onto a player. |
| W-1, W-2, W-3 | [Sergeant Strongstack](https://oldschool.runescape.wiki/w/Sergeant_Strongstack), [Sergeant Steelwill](https://oldschool.runescape.wiki/w/Sergeant_Steelwill), [Sergeant Grimspike](https://oldschool.runescape.wiki/w/Sergeant_Grimspike) infoboxes, retrieved 2026-12-11 |
| V | LHCBA, [Bandos door altar 30-60 kill trips](https://www.youtube.com/watch?v=QK9wqXsBjCY&t=712s), 1080p, stepped one frame per tick and sampled 0.3 to 0.5 s into the tick. T0 is the first frame Graardor is visible. Four respawns were stepped: 7:19.9, 9:31.9, 11:53.0 (the clean lap) and 14:19.4. Tiles are read against the uploader's Wiki tile markers, Graardor's 4x4 true-tile square and the player's own tile square. Lunitar's [guide](https://www.youtube.com/watch?v=NN3teCQmFQk&t=263s) shows the same markers and opener, but its lap segment is slowed, so it is not used for timing |
| A-3282 | RSProx archive capture 3282 (recorded 2025-10-17, revision 234, Grid Master; 7,591 ticks), decoded with RSProx's transcriber at `ff7f31d` (MIT). The player stands outside the room, enters an instanced copy by the door 62 times (ticks 3483 to 5008), kills Graardor in melee under Protect from Melee, and leaves. 38 punches, 26 slams, 210 Steelwill casts, 210 Grimspike throws. **No altar click, no ranged attack on Graardor, no in-room respawn.** Not in the repository; the reviewed facts are `CAPTURE_A3282` in the reference fixture |
| A-1461 | RSProx archive capture 1461 (recorded 2024-08-31, revision 224, normal mode; 239 ticks), obtained and decoded the same way. The player walks in by the door on tick 21 under Protect from Melee, stands on (48, 42), and teleports out on tick 33. 3 throws, 2 casts, one Strongstack swing, one Graardor punch. **No attack on Graardor.** Not in the repository; the reviewed facts are `CAPTURE_A1461` |
| P | Private packet capture `general-graador-packet-data-door-altar-multiple-scrubbed.txt`: one session's clean-up after a Graardor kill, 81 ticks, 3729 to 3809, as a scrubbed text transcript. The player stands in the room with a toxic blowpipe and a thrall, switching protection prayers, and kills Grimspike, Strongstack and Steelwill in turn. It contains 12 casts, 3 throws and 7 swings. It contains **no Graardor, no altar or door click and no lap**. The capture is not in the repository; the reviewed facts are `CAPTURE_P` in `src/encounters/bandos/__tests__/fixtures/bandosReference.ts` |
| K12 | Private packet capture `general-graador-packet-data-12-kills-scrubbed.txt`: the whole of that session, as a scrubbed text transcript of RSProx's session view: 2,751 consecutive ticks (1060 to 3810), normal mode, solo. 12 Graardor deaths and 11 in-room respawns; 225 attack clicks on Graardor, 66 altar clicks and 40 door clicks; the bow of Faerdhinen on Graardor, then a toxic blowpipe and a thrall on the sergeants; the protection prayer in force changes on 273 ticks. P is its last 81 ticks. The transcript has no row for a click on the floor. It holds other players' names and is not in the repository; the reviewed facts are `CAPTURE_K12` in `src/encounters/bandos/__tests__/fixtures/bandosCaptureK12.ts`, which `captureReplay.test.ts` replays |

## Coordinates

| Frame | Definition | Example: boss spawn |
|---|---|---|
| World | OSRS world tile, plane 2 | (2872, 5358, 2) |
| Region-local | World minus the south-west tile of map square 44_83 (region id 11347), which is (2816, 5312) | (56, 46) |
| Simulation | Region-local. The descriptor's `mapSquare` is 44_83, so simulation (0, 0) is its south-west tile | (56, 46) |
| Render | Identical to simulation (AGENTS.md: no axis flips). Heights come from level 2 of the square | (56, 46) |

Region id 11347 is `(44 << 8) | 83` (W-TM uses it). The room is on plane 2: levels 0, 1 and 3 of
the square have no walkable tile at the room (C: collision bake per level, seed (54, 46)).

## Room

| Fact | Value | Class |
|---|---|---|
| Walkable floor | The rectangle x 48 to 60, y 39 to 57 on plane 2: 13 by 19 tiles, all 247 walkable, no interior collision flags | cache (C: static collision bake, flood fill from (54, 46)) |
| Altar | Loc 26366 `GODWARS_DUNGEON_BANDOS_ALTAR01`, "Bandos altar", shape 10, rotation 0, 3 by 3 at south-west (53, 58), so tiles x 53 to 55, y 58 to 60, directly north of the north row. Options: Pray, Teleport | cache (C), runelite (RL name) |
| Altar approach | The three floor tiles directly south of it, (53, 57), (54, 57) and (55, 57): no wall between, and the altar's blocked tiles north of each. The alcove's mouth is five tiles wide (x 52 to 56); the rest of row 57 has a north wall | cache (C: collision flags) |
| Door | Loc 26503 `GODWARS_DUNGEON_DOOR_BANDOS`, shape 10, rotation 0, 1 by 1 at (47, 42) in the west wall. A multiloc on varbit 11708 with children 40419 and 40420, both named "Big door"; 40419's options are Open and Peek, 40420's are Open (normal), Open (private) and Peek | cache (C), runelite (RL name) |
| Door approach | (48, 42), the floor tile east of the door, is the only room tile beside it and has no west wall flag; (48, 41) and (48, 43) do | cache (C: collision flags) |

## NPCs

| | General Graardor | Sergeant Strongstack | Sergeant Steelwill | Sergeant Grimspike | Class |
|---|---|---|---|---|---|
| NPC id | 2215 | 2216 | 2217 | 2218 | cache (C), wiki |
| `gameval` name | `GODWARS_BANDOS_AVATAR` | `GODWARS_SERGEANT_GOBLIN1` | `GODWARS_SERGEANT_GOBLIN2` | `GODWARS_SERGEANT_GOBLIN3` | runelite |
| Size | 4 | 1 | 1 | 1 | cache (C), wiki |
| Menu option | Attack | Attack | Attack | Attack | cache (C) |
| Hitpoints | 255 | 128 | 127 | 146 | wiki |
| Attack / Strength / Defence | 280 / 350 / 250 | 124 / 118 / 125 | 80 / 50 / 150 | 80 / 80 / 132 | wiki |
| Magic / Ranged | 80 / 350 | 50 / 50 | 150 / 1 | 50 / 150 | wiki |
| Offensive bonuses | attack +120, strength +43, ranged +100, ranged strength +40 | strength +14 | strength +6 | ranged +20, ranged strength +20 | wiki |
| Defensive bonuses | stab, slash, crush +90; magic +298; ranged +90 | all 0 | all 0 | all 0 | wiki |
| Elemental weakness | Earth, 40% | none | none | none | wiki |
| Poison and venom | Immune | not immune | not immune | not immune | wiki |
| Attack speed | 6 ticks | 5 ticks | 5 ticks | 5 ticks | wiki; packet (A-3282 for Graardor; K12 for Grimspike, 175 of 175 gaps) |
| Style and max hit | Crush 60; ranged slam 15 to 35 | Crush 15 | Magic 15 | Ranged 21 | wiki (W-G, W-S, W-1 to W-3) |
| Aggressive | Yes | Yes | Yes | Yes | wiki |
| Idle / walk sequence | 7017 / 7016 | 6153 / 6152 | 6153 / 6152 | 6153 / 6152 | cache (C: NPC type) |
| Attack sequences | 7018 `GODWARS_BANDOS_ATTACK` (melee), 7021 `GODWARS_BANDOS_RANGED` (slam) | 6154 `SLICE_SURFACE_GOBLIN_SERGENT_ATTACK` | 7071 `GODWARS_SERGEANT_GOBLIN2_SONIC` | 7073 `GODWARS_SERGEANT_GOBLIN3_RANGED` | runelite (names). Sergeants: packet (P: 7 swings, 12 casts, 3 throws; A-3282: 210 casts, 210 throws). Graardor's two: packet (A-3282: 38 punches with 7018, 26 slams with 7021; A-1461: one punch) |
| Defend / death sequence | 7019 / 7020 | 6155 / 6156 | 6155 / 6156 | 6155 / 6156 | runelite (names); packet (P for the sergeants, A-3282 for Graardor) |
| Respawn | Added again 157 ticks after his death sequence starts: removed after 8, added 149 later (packet, K12, 12 removals and 11 respawns). The Wiki gives 150 | With him, on the next tick of a five-tick cycle (packet, K12) | as Strongstack | as Strongstack | packet (K12); wiki (W-G: 150); video (V: his overlay is gone at 10:23.0 and he is back at 11:53.0, 150 ticks) |

The hitpoints, levels and bonuses above are the four rows added to `src/data/osrs/monsters.json`,
transcribed by hand from the four infobox pages on 2026-12-11 (see
[`data-provenance.md`](../legal/data-provenance.md)); the NPCs read them through
`getMonsterFormulaStats`.

Frame sounds (C: the sequences' own frame tables): Graardor's walk 7016 plays 3834, his melee 7018
plays 3843, his slam 7021 plays 3889 and his death 7020 plays 3834 and 3859. The sergeants'
sequences play none.

Synth sounds (packet, P): `goblin_attack` 469 on each of Strongstack's 7 swings, `goblin_death` 471
on each of the 3 deaths, and `goblin_hit` 472 on the ticks a sergeant is hit. No sound packet
accompanies a cast or a throw. The simulator does not play these three yet.

Spot animations (RL names): 1202 `GODWARS_BANDOS_PROJ`, 1203 `GODWARS_BANDOS_SPOT`, 1215
`SERGEANT_GOBLIN2_SONIC`, 1216 `GODWARS_GOBLIN2_SONIC_ATTK_SPOT`, 1217
`GODWARS_GOBLIN2_SONIC_ATTK_PROJ`, 1218 `GODWARS_GOBLIN2_SONIC_IMPACT`, 1219
`GODWARS_SERGEANT_GOBLIN3_RANGED`, 1220 `GODWARS_GOBLIN3_HANDAXE_PROJ`, 85 `FAILEDSPELL_IMPACT`,
160 `WINDWAVE_IMPACT`, 166 `EARTHWAVE_IMPACT`.

| Attack | Graphics | Class |
|---|---|---|
| Steelwill's cast | 1216 on him at height 30; projectile 1217 | packet (P, 12 of 12 casts; A-3282, 210 of 210; A-1461, 2 of 2) |
| Steelwill's spell failing | 85 on the player at height 124, sent on the cast tick and delayed to the projectile's end; no hitsplat | packet (P, 12 of 12; A-3282, 130 of 130) |
| Steelwill's spell landing a hit | 166 on the player at height 124, sent and delayed the same way; a damage hitsplat when it lands | packet (A-3282, 80 of 80; A-1461, 1 of 1) |
| Grimspike's throw | 1219 on him; projectile 1220 | packet (P, 3 of 3 throws; A-3282, 210 of 210; A-1461, 3 of 3) |
| Graardor's slam | 1203 on Graardor himself at height 30 and projectile 1202, on the launch tick | packet (A-3282, 26 of 26 slams) |
| A slam that hits | 160 on the player at height 124, sent on the launch tick and delayed to the projectile's end (70 cycles) | packet (A-3282, 14 slams) |
| A slam that fails | 85 on the player, the same way, and a zero hitsplat two ticks after the launch | packet (A-3282, 10 slams) |
| 1215, 1218 | in none of the three captures; unused | |

On the two remaining slams of the 26, a Steelwill cast on the same tick took the player's one
graphic slot. The cache agrees with where 1203 is sent: its model 27616 has every vertex 134 to 281
units in front of the anchor, the front edge of a size-4 NPC (256 units from his centre) (cache).

Slam projectile 1202 (packet, A-3282, 26 of 26, every one from beside his target; K12, 4 of 4 in
normal mode): start time 31, end time 70, progress 200, start and end heights 0. It leaves the tile
of his middle four nearest the player: one tile in from his south-west tile on an axis where the
player is on that side of his centre, two where the player is past it. From the south-west 28 times
(A-3282's 26, K12's 2) and from the north-west twice (K12); no capture has the player to his east.
The packet's angle ran from 8 to 23 with the geometry unchanged (A-3282's median, 16).

### Graardor's attacks

- Melee about two attacks in three, the ranged slam about one in three (W-G, citing a 2016 Jagex
  statement; W-S).
- The slam is used only when he is in melee range of his target, and hits every player in the room
  for 15 to 35 when it lands (W-G, W-S).
- Six ticks between attacks (W-G; packet, A-3282: both pairs of consecutive attacks in one life are
  six ticks apart).
- The slam lands two ticks after its launch (packet, A-3282: 22 of 22 slams with
  nothing else landing on that tick), which is `floor(70 / 30)` from its projectile's end time.
- The slam rolls to hit: of the 24 slams whose result graphic was sent, 10 failed (packet, A-3282).
  All were taken under Protect from Melee, which did not stop the 14 that hit.
- The punch's result shows on the swing tick: a zero hitsplat under Protect from Melee (packet,
  A-3282, 38 of 38).
- 38 punches to 26 slams in A-3282. Against the Wiki's two in three, 26 or more slams in 64 has
  about a one in seven chance, so the sample does not contradict it.
- Every captured attack was made from beside his target, so the captures do not test whether the
  slam can be used from range.
- Slam damage in A-3282 ran from 13 to 29. That is Grid Master, where damage taken is not
  comparable; the Wiki's 15 to 35 stands for normal mode.
- He is added on his spawn tile and takes his first step on the next tick, one tile a tick,
  diagonally toward the player (packet, A-3282, 62 of 62 entries). He steps and punches on one tick
  when the step brings him beside his target (packet, A-1461, tick 32).
- He is removed eight ticks after his death sequence (packet, A-3282, 62 of 62; K12, 12 of 12).
- In normal mode (packet, K12): 10 punches and 4 slams in 12 kills. A punch into Protect from Melee
  shows a zero on the swing tick (6 of 6); into Protect from Missiles two of four hit, for 34 and
  32. Two slams into Protect from Missiles both show the failed graphic and a zero two ticks later;
  one with no prayer on failed; one into Protect from Melee hit for 20.
- On an in-room respawn he is added on his spawn tile (56, 46) in 8 of 11, one tile south-east of it
  (57, 45) in 2 and one tile north-west (55, 47) in 1, and steps toward the player on the next tick
  in all 11 (packet, K12). Why he is sometimes a tile off is not known (open question 12).
- His first attack can come three ticks after he is added: a slam on T3 against a player who had
  not shot, and a punch on T3 where he appeared north-west (packet, K12).
- His death sequence starts at the later of the tick after the killing hitsplat and three ticks
  after his last step: three ticks after the hitsplat in the 10 deaths where he stepped on that
  tick, one tick after in the 2 where his last step was two ticks before it (packet, K12). He still
  takes his step on the tick of the killing hitsplat (10 of 10).
- He does not respect other NPCs' tiles: he stepped onto Strongstack's tile, beside the player,
  while chasing (packet, A-1461, tick 32), and with no target he stepped onto a sergeant on 25 ticks
  (packet, A-3282).

### Sergeants

| | Spawn (region-local): packet (A-3282, 62 of 62; K12, 11 of 11) | Behavior (packet: the samples below) |
|---|---|---|
| Strongstack | (50, 46) | Chases one tile a step. Against a stationary target he can step into cardinal reach, swing, and apply the result on that tick, including a zero |
| Steelwill | (56, 40) | Can step from distance 11 into range 10 and cast that tick. Arrival 1 to 4 ticks after launch. A splash shows no zero hitsplat |
| Grimspike | (52, 50) | Can throw from range 10. Never left his spawn tile in K12. Axe flight 1 to 3 ticks. A ranged zero is a zero hitsplat |

- Five ticks between each sergeant's attacks (W-1 to W-3; packet, K12: Grimspike, 175 of 175 gaps).
- They attack the last player to damage Graardor (W-S). In a solo fight that is the player.
- On an in-room respawn in normal mode the three are added together, on their spawn tiles, on the
  first tick of a five-tick cycle at or after Graardor's: 4, 1, 0, 1, 3, 1, 3, 0, 3, 1 and 4 ticks
  after him over 11 respawns, every one on a capture tick divisible by five (packet, K12). On the
  video they appear 4, 4, 4 and 5 ticks after him over four respawns, with their appearances 220,
  235 and 245 ticks apart (V). The 5 is not one of K12's values; see the open questions. On
  A-3282's 62 instanced entries it is five every time (packet): a different schedule.
- Steelwill and Grimspike first attack on the tick after they are added (packet, K12, 11 of 11
  each). Grimspike, who never left his spawn tile in K12, throws every five ticks from then on: 175
  of 175 gaps.
- A sergeant killed on the tick his attack is due still makes it (packet, K12, 6 of 6), unless a
  second hit lands on him with the killing one (P's Steelwill: see Packet-observed (P)). His death
  sequence follows the same rule as Graardor's (34 of 36 deaths; the other two show a further
  hitsplat on the sequence's own tick), and he is removed four ticks after it (36 of 36).
- By the prayer on when the attack is launched (packet, K12; hitsplats counted where nothing else
  landed that tick): Steelwill's spell into Protect from Magic failed 89 times in 89, whatever was
  prayed when it landed, against 51 hits in 211 into another prayer or none; one that hit was cast
  under Protect from Missiles and landed under Protect from Magic, for damage. Grimspike's axe into
  Protect from Missiles showed a zero 182 times in 182, 34 of them landing under another prayer;
  into another prayer 4 of 15 hit, 3 of those landing under Protect from Missiles.
- Flight in normal mode (packet, K12): the spell's end time is `46 + 10d` at every distance from 1
  to 10 tiles (303 casts), the axe's `46 + 5d` at 1 to 8 and 10 (285 throws).
- Samples (packet): capture 1461,
  magic launch tick 24 and a 7 on tick 28; throws on 22, 27 and 32, the second landing on 29; a
  melee swing on 30 whose impact attribution is uncertain. Capture 3282, melee step, swing and zero
  on 3490; ranged and magic launched together on 4059, a ranged zero on 4061 and a magic 8 on 4062.

#### Packet-observed (P)

Tiles are region-local. For the three throws and the first four casts the player stood on (51, 48),
2 tiles from Grimspike on (52, 50), his spawn tile, and 4 from Steelwill on (55, 47); from
tick 3746 on (53, 47) and then (55, 49), each 2 tiles from Steelwill.

| Fact | Ticks | Count |
|---|---|---|
| Five ticks between attacks, for each sergeant | Strongstack 3733 to 3763; Steelwill 3730 to 3785; Grimspike 3731 to 3741 | 7 swings, 12 casts, 3 throws |
| Strongstack's result is applied on the tick he swings (a zero hitsplat under Protect from Melee) | each swing | 7 of 7 |
| Strongstack stood diagonal to the player after the player moved, stepped one tile to stand cardinally north of them, and swung on his usual tick | player moves 3746, step 3747, swing 3748 | 1 |
| Spell projectile 1217: start 30, end 66 at 2 tiles and 86 at 4 (46 + 10 a tile), angle 16, progress 64, heights 90 to 124 | each cast | 8 at 2 tiles, 4 at 4 |
| Axe projectile 1220: start 30, end 56 at 2 tiles, angle 15, progress 11, heights 120 to 146 | each throw | 3, one distance |
| An axe lands one tick after its launch from 2 tiles | 3731 to 3732, 3736 to 3737, 3741 to 3742 | 3 of 3 |
| A spell cast into Protect from Magic sends 85 on the player with the cast, delayed to the projectile's end, and no hitsplat follows | each cast | 12 of 12 |
| That result stands whatever is prayed when it lands: Protect from Melee was on instead | casts of 3730 to 3765 | 8 of 8 |
| An axe thrown into Protect from Missiles shows a zero hitsplat on landing, with Protect from Melee on by then | 3736, 3741 | 2 of 2 |
| An axe thrown into Protect from Melee hit 11 | 3731 | 1 |
| An axe thrown on the tick Grimspike's health reached zero still landed | thrown 3741, landed 3742 | 1 |
| Steelwill, due to cast on 3790, was killed by the player's hit on 3790 and did not cast. Hitsplats on him on 3788 (22) and 3790 (18), a dart every other tick: a second hit was on its way with the killing one | 3790 | 1 |
| The NPC is removed four ticks after its death sequence | 3742 and 3746, 3766 and 3770, 3790 and 3794 | 3 of 3 |
| The player's dart (end time 32 + 5 a tile) hits a sergeant two ticks after it is fired from 1 or 2 tiles: `1 + floor(end / 30)` | first hit on each new target: 3745 to 3747, 3768 to 3770 | every paired hit |

What P does not show: a spell or a punch that lands for damage, a splash without the prayer, an
axe from any distance but 2, a spell from beyond 4, a sergeant appearing, or a step and swing on
one tick. The archive captures show most of these.

#### Packet-observed (A-3282, A-1461)

| Fact | Capture and ticks | Count |
|---|---|---|
| Spell end time by distance: 76 at 3, 86 at 4, 96 at 5, 106 at 6; 146 at 10. Start 30, angle 16, progress 64, heights 90 to 124 as in P | A-3282; A-1461 casts on 24 and 29 | 6, 184, 15, 5; 2 |
| Axe end time by distance: 61 at 3; 76 at 6, 81 at 7, 86 at 8. Start 30, angle 15, progress 11, heights as in P | A-1461 throws on 22, 27, 32; A-3282 | 3; 6, 198, 6 |
| A spell from 10 tiles lands four ticks after the cast | A-1461: cast 24, a 7 on 28 | 1 |
| An axe from 3 tiles lands two ticks after the throw | A-1461: thrown 27, a zero on 29 | 1 |
| Launched on one tick from 5 and 7 tiles, the axe lands first | A-3282: both on 4059; the axe's zero on 4061, the spell's 8 on 4062 | 1 |
| Steelwill casts from 10 tiles on the tick his step brings him from 11 | A-1461: 11 tiles on 23, steps and casts on 24 | 1 |
| A spell with no Protect from Magic can still fail | A-3282, all under Protect from Melee | 130 of 210 failed |
| The sergeants are added five ticks after Graardor on an instanced entry, on their spawn tiles | A-3282 | 62 of 62 |
| Steelwill and Grimspike attack on the tick after they are added | A-3282 | 62 of 62 each |
| Strongstack steps beside the player and swings on that tick, the zero showing then | A-3282, two ticks after he is added (for example 3490); A-1461, tick 30 | 61 of 62; 1 |
| All four face the player on the tick after the player walks in | A-1461, tick 22 | 1 |
| A sergeant steps onto Graardor's tiles, and two sergeants share one tile | A-3282, while none has a target | 18 ticks; 11 ticks |

Unresolved in A-1461: the first axe (thrown 22, due 24) shows no hitsplat, and neither Strongstack's
swing on 30 nor Graardor's punch on 32 shows one before the player's teleport lands on 33. The
teleport had started on 30, which may be why for the last two.

The simulator times a sergeant's projectile from its captured flight: end time `46 + 10d` cycles
for the spell and `46 + 5d` for the axe, and a hit `floor(end / 30)` ticks after launch, with no
extra tick because the player is processed after the NPC. Over distances 1 to 10 that gives 1 to 4
ticks for the spell and 1 to 3 for the axe, and it is the same as
the shared formulas `1 + floor((1 + d) / 3)` and `1 + floor((3 + d) / 6)`. The end times are
packet-observed for the spell at 2 to 6 and 10 tiles and for the axe at 2, 3 and 6 to 8, and every
captured landing tick agrees; the other distances follow the same line (open question 4).

## The altar-door route

W-TM lists twelve markers on region 11347, plane 2, in two rows. W-S: the west row (x 48) is for
the first kill, the middle row (x 54) for every later kill. The west row carries the same labels and
colors at the same y as the middle row below. W-TM is the Wiki's only Graardor tile-marker module
(revision 14994143, its only one; checked 2026-12-14).

| Marker | Region-local | Color (ARGB) | W-S instruction |
|---|---|---|---|
| Shoot-Altar | (54, 42) | `#FFFF0000` | Stand here, shoot as he spawns, then click the altar |
| D | (54, 45) | `#FF1DFF00` | Shoot, then click later along the row or on the wall |
| A | (54, 48) | `#FFFF0000` | Shoot, then click later along the row or on the wall |
| D | (54, 51) | `#FF1DFF00` | Shoot, then click later along the row or on the wall |
| A | (54, 54) | `#FFFF0000` | Shoot, then click later along the row or on the wall |
| Shoot-Door | (54, 57) | `#FF1DFF00` | Shoot, then click the door |

Other W-S statements: the method needs an attack speed of 4, most often the bow of Faerdhinen on
rapid; done correctly Graardor never attacks; pray Protect from Missiles on the middle row; healing
is possible between the second and third or the third and fourth attack and not during the red-X
click; out of cycle, run to Shoot-Door or Shoot-Altar under Protect from Melee.

### The clean lap on video (V)

T0 is the first frame Graardor is visible, 11:53.0.

| Tick | Video |
|---|---|
| T0 | He appears. The player stands on Shoot-Altar with an attack click on him |
| T1 | A click mark on the altar. His south-west tile is (55, 45) |
| T2 to T6 | His south-west tile is (54, 44) while the player runs north through him |
| T4 | A zero hitsplat on him. The three sergeants are visible for the first time |
| T5 | Player on A (54, 48); XP drop. Hitsplat on him on T7 |
| T9 | Player on A (54, 54) |
| T12 | Player on Shoot-Door with the door hovered. A zero hitsplat on him |
| T13 | XP drop. Hitsplat on him on T16 |
| T16, T18 | His south-west tile is (54, 52), the player on D (54, 51) directly south of it |
| T17 | XP drop. Hitsplat on him on T19 |
| T21 | Player on D (54, 45); XP drop. His south-west tile is about (54, 49). Hitsplat on him on T24 |
| T25 | Player on Shoot-Altar |

Four shots show an XP drop. The T1 and T9 shots missed and show as zeros three ticks later. The
player takes no damage from T0 to T27. The kill runs into a second lap: the altar is hovered again
at 12:10 and the door at 12:15, 24 ticks after the first time.

### Packet-observed laps (K12)

Eleven respawn kills, 838 ticks from his appearance to the killing hitsplat. The first is the
lap on the video, tick for tick:

| Tick | Packet (K12, capture ticks 1286 to 1311) |
|---|---|
| T0 | Graardor is added on (56, 46); the player stands on Shoot-Altar |
| T1 | Shot from Shoot-Altar, its hitsplat on T4; he steps to (55, 45) |
| T2 | Altar click; he steps to (54, 44) and stays there through T6 |
| T4 | The three sergeants are added |
| T5, T9, T13 | Shots from A (54, 48), A (54, 54) and Shoot-Door (54, 57); hitsplats on T7, T12 and T16 |
| T14 | Door click; he steps to (54, 52) and stays there through T18 |
| T17, T21 | Shots from D (54, 51) and D (54, 45), reached by a floor click (inferred); hitsplats on T19 and T24 |
| T25 | Shot from Shoot-Altar again, the first of lap two |

| Fact | Count | Class |
|---|---|---|
| A shot every four ticks from the six marked tiles in order, lap after lap, and no attack from Graardor | the 7 kills that open on his spawn tile with a shot on T1, 40 to 96 ticks each | packet |
| The bow's projectile 1928 starts at 41 and ends at `46 + 5d`; the hitsplat shows `1 + floor(end / 30)` ticks after the shot: three ticks for end 61 and 66, two for 51 and 56 | 203 of 203 shots at Graardor | packet |
| The click after the Shoot-Altar shot is the altar; after the Shoot-Door shot, the door | 36 of 36; 34 of 34 | packet |
| After the shots between, mostly the floor: from A (54, 48) the altar 14 times and the floor 22; from A (54, 54) the altar 3 and the floor 31; from D (54, 51) the floor 31 and the door once; from D (54, 45) the floor 29 | | packet for the object clicks, inferred for the floor |
| The one door click from D (54, 51) took the player off the row: the next shot was fired from (51, 45) | 1 | packet |
| An altar or door click with the player under Graardor, two to six ticks after the player's last shot at him: he does not step | 136 of 136 ticks | packet |
| The same clicks with the player under a sergeant the player had not attacked: the sergeant steps off, one tile north, south, east or west | 44 of 44 ticks (Strongstack 41, Steelwill 3) | packet |
| A floor click with the player under Graardor: he steps off the same way | 3 of 3 ticks | packet for the step, inferred for the click |
| Graardor attacks in the other four kills: where he appears south-east, T6, T17, T27 and T6, T17, T29, T39, T52; where he appears north-west, T3, T14; where the first shot is late (T10), T3, T10, T18 | 13 attacks | packet |

The simulator replays all 11 kills from the clicks (regression: `captureReplay.test.ts`). Given
the tile he appeared on, the sergeants' tick, the style of each of his attacks and the direction of
each step an NPC took off the player, which are the game's draws, it puts Graardor, Strongstack,
Steelwill and Grimspike on the captured tile on every one of the 838 ticks, starts each of their
attacks on the captured tick, and fires each of the player's shots on the captured tick from the
captured tile with the captured hit delay.

### What the shared rules derive from that

With the shared rules (player BFS in `src/core/pathfinder.ts`, the naive NPC step and red-X hold
in `src/core/npcCombatMovement.ts`, retaliation in `src/core/combat/flinch.ts`, NPC turns before
the player's):

- **Northbound.** From anywhere on x 54 the altar's nearest approach tile is (54, 57), straight
  north, so an altar click from Shoot-Altar travels (54, 44), (54, 46), (54, 48), ... and the shots
  on T1, T5, T9 and T13 fall on Shoot-Altar, A (54, 48), A (54, 54) and Shoot-Door: six, six and
  three tiles apart (derived; regression: `BandosEncounter.test.ts`, the clean lap).
- **Boss holds.** A 4x4 boss that walks one tile a tick along x 54 reaches south-west anchor
  (54, 44) on T2, the tick the player runs under him, and (54, 52) on T14. He is held there while
  the object click is pending and the player is under him (T3 and T15), and stays there until his
  next step on T7 and T19. Both anchors are K12's and the video's (derived; regression;
  packet; video). The hold needs him to be the NPC the player last interacted with (the rule Mod
  Kieren described; [NPC combat movement](../architecture/npc-combat-movement.md)): K12's sergeants,
  not attacked, stepped off under the same clicks.
- **Why he does not swing.** Three shared rules meet, each with one tick to spare:
  1. *Hit delay.* The bow's hit on an NPC lands `1 + floor((46 + 5d) / 30)` ticks after the shot
     (`PROJ_ANIM_TIMINGS.arrow`): three ticks at distances 3 to 8, two at 1 and 2. That is the
     Wiki's bow formula plus the one tick W-H gives attacks onto NPCs. The Shoot-Altar shot on T1
     is fired from distance 3 and lands on T4; the Shoot-Door shot on T13 from distance 3 lands on
     T16.
  2. *Flinch.* A hit flinches an NPC whose readiness is more than 8 ticks old, pushing his next
     attack to `floor(6 / 2) = 3` ticks after the hitsplat: T7 and T19. The T16 hitsplat qualifies
     by exactly one tick (readiness T7, and 7 + 8 < 16).
  3. *Reach.* After each crossing the player stands beside him for the NPC turns of T5 and T6 (and
     T17 and T18). He is not ready until T7 (T19), and by that turn the player is three tiles away.
  A shot from distance 2 on either end would land a tick earlier, flinch him to T6 (T18), and he
  would be ready on a turn the player is still beside him. `BandosEncounter.test.ts` pins the clean
  result, and an otherwise identical run with his readiness one tick younger at the turnaround
  (8 + 8 is not below 16): there the T16 hitsplat does not flinch him and he swings on T17
  (derived; regression). K12 has the hitsplats on T4 and T16 and no swing, and in the kills that go
  wrong his 13 attacks fall on the ticks these rules give (packet). Open question 1.
- **Southbound.** The door's only approach tile is (48, 42). The BFS route there from (54, 57)
  runs south down x 54 to (54, 48) and then south-west. The first three ticks reach D (54, 51), on
  the row. A door click from (54, 51) then leaves the row at (54, 48) and ends its three ticks on
  (51, 45), not the marked D (54, 45), and the lap ends on (48, 42), not Shoot-Altar. So the marked
  southbound row, the door's cache position and the BFS rule do not all agree (derived;
  regression). K12 shows how the lap is played: the door is clicked once, from Shoot-Door, and the
  floor after that; the one door click made from D (54, 51) ran to (51, 45), as the BFS route does
  (packet). Open question 2.
