# Great Olm — Facts Spec

Authoritative simulation facts for the solo Great Olm encounter (`kind: 'great_olm'`, slug `/olm`),
derived from OSRS Wiki ([`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm),
[`Chambers_of_Xeric/Strategies#Great_Olm`](https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm)),
Mod Ash Twitter confirmations (linked inline below), Synq's Remastered Solo Raids Guide
([`klhBxOH8reQ`](https://www.youtube.com/watch?v=klhBxOH8reQ), Olm chapters `1:49:02–2:14:50`),
OpenRS2 cache 2772 (build 242, map square `50,89` / region `12889`),
RuneLogs Normal-mode Chambers of Xeric combat logs (228 Olm encounters, including 101 verified
unscaled solo Normal kills), RSProx database packet captures (`sub-843`, `sub-3282`, `sub-3285`,
`sub-3389`, and `sub-820`), and outside.wiki encounter recordings (local archive, revisions 242/243;
one solo raid covering P1 and group raids of 2-5 players covering every phase). Facts marked
*(recordings)* come from the last.

## Arena & Coordinates (Direct OSRS Space)

- **Map square**: `(50, 89)` (`region 12889`), direct OSRS coordinates (`+X` east, `+Y` north, `+Z` up).
- **Combat floor**: all 183 contiguous walkable tiles of map `50,89` — `x ∈ [28..37]`, `y ∈ [35..52]` (excluding NE crystal rock `(37, 52)`), plus Mystical Barrier entrance `x ∈ [31..34]`, `y = 34`; center symmetry axis `y = 44`.
- **Player start**: `[32, 38]` (south-center entrance inside the barrier).
- **Shadow alcoves**:
  - Olm on **East** wall: `[27, 40]` is walkable (used in 12:0 Shadow cycles); `[38, 48]` is blocked.
  - Olm on **West** wall: `[38, 48]` is walkable (used in 8:1 Shadow cycles); `[27, 40]` is blocked.
- **5×5 NPC clickboxes** (cache 2772 model `32709`, invisible cube; Head and Right Claw sit one tile deeper than the wall pocket LOCs):
  - East (`facingAngle = 512`, West): Right Claw (`7553`, Mage) `[39, 47]`, Head (`7554`) `[39, 42]`, Left Claw (`7555`, Melee) `[38, 37]`.
  - West (`facingAngle = 1536`, East): Left Claw (`7555`, Melee) `[23, 47]`, Head (`7554`) `[22, 42]`, Right Claw (`7553`, Mage) `[22, 37]`.
- **Animated wall-pocket LOCs** (`sizeX = 5, sizeY = 8`):
  - East (`rotation = 1`): Head `[38, 42]`, Left Claw `[38, 37]`, Right Claw `[38, 47]`.
  - West (`rotation = 3`): Head `[20, 42]`, Left Claw `[20, 47]`, Right Claw `[20, 37]`.
  - Active/Hidden/Empty LOC IDs: Head `29881/29880/29882`, Left Claw `29884/29883/29885`, Right Claw `29887/29886/29888`.
  - Static empty pockets (`29882`, `29885`, `29888`) are excluded from static map rendering and managed by `OlmSceneObjectController`.

## 4-Tick Cycle & Head Turning

- Olm acts once every **4 ticks** (`AUTO_1 -> NULL_1 -> AUTO_2 -> NULL_2` in the base encounter), executing in **Band 3** (`completeNpcBand`, pre-player-movement and pre-player-attack, matching live OSRS packet captures): Olm's head turning and attack on tick `T` evaluate the player's start-of-tick tile (where they stood at the end of tick `T - 1`) and prior-tick claw hits before Band 4 executes any movement, drag, or player swing queued for tick `T`.
- Signed lateral offset `s`: `44 - y` when Olm is East; `y - 44` when Olm is West (`s < 0` Mage / `LEFT`, `s = 0` Center / `MIDDLE`, `s > 0` Melee / `RIGHT`).
- **LOS membership** (symmetric around center row `y = 44`):
  - `LEFT` (LHS / Mage): `s <= 0` (East `y >= 44`, West `y <= 44`; first tile outside is `Mage Back` `s = +1`: East `[37, 43]`, West `[28, 45]`)
  - `MIDDLE` (Center): `s ∈ [-5, +5]` (East & West `y ∈ [39..49]`; first tiles outside are `Mage Far` `s = -6`: East `[37, 50]`, West `[28, 38]` and `Pinky` `s = +6`: East `[37, 38]`, West `[28, 50]`)
  - `RIGHT` (RHS / Melee): `s >= 0` (East `y <= 44`, West `y >= 44`; first tile outside is `Mage Mid / Turn` `s = -1`: East `[37, 45]`, West `[28, 43]`, moving onto LHS out of RHS LOS)
- **Head turning (solo, verified across East and West walls in RSProx `sub-843`, `sub-3282`, `sub-3285`, `sub-3389`)**:
  - **Outside current LOS (`!visible`)**: Olm skips the scheduled attack and turns (setting `shiftedAuto = true` when the skipped slot is `AUTO_1` or `AUTO_2`):
    - From `MIDDLE` (or when exclusively outside `MIDDLE` LOS `|s| >= 6`): turns toward the player's outer side (`Mage Far -> LEFT`, `Pinky -> RIGHT`).
    - From `RIGHT` into LHS/MIDDLE overlap (`Mage Mid / Turn` `s <= -1`): snaps `RIGHT -> LEFT` (`7343`/`7379`) if Mage Hand (Right Claw) took a non-splash hit since the last cycle action (canonical 12-tick 3:0 Mage Hand); otherwise turns `RIGHT -> MIDDLE` (`7342`/`7378`, e.g., when 3:0 Hit #1 splashes or during 4:1 Melee Turn).
    - From `LEFT` into RHS/MIDDLE overlap (`s >= +1`): snaps `LEFT -> RIGHT` (`7344`/`7380`) if Melee Hand (Left Claw) took a non-splash hit; otherwise turns `LEFT -> MIDDLE` (`7340`/`7382`).
  - **Inside current LOS (`visible`) on Auto slots** (`AUTO_1`, `AUTO_2`, or deferred `shiftedAuto` firing on `NULL_1`/`NULL_2`): Olm always keeps its current facing, attacks, and preserves pending claw-damage flags across the tick.
  - **Inside current LOS (`visible`) on non-auto slots** (unshifted `NULL_1` or `NULL_2`):
    - From `MIDDLE` (`s ∈ [-5, +5]`): non-splash Mage Hand damage with `s <= 0` turns `MIDDLE -> LEFT`; non-splash Melee Hand damage with `s >= 0` turns `MIDDLE -> RIGHT`; claw damage from strictly the opposite half (`s > 0` for Mage, `s < 0` for Melee) keeps `MIDDLE`.
    - On the center axis `s = 0` (`y = 44`): non-splash damage to the opposite claw snaps directly across (`RIGHT -> LEFT` on Mage hit, `LEFT -> RIGHT` on Melee hit).
    - In every phase: non-auto slots return `LEFT`/`RIGHT -> MIDDLE` when standing near center (`|s| <= 2`) without a fresh hit on the faced side's claw *(recordings: three solo P1 returns, no counter-example)*.
- **Double Auto (`shiftedAuto` catchup)**: Turning while `!visible` on `AUTO_1` or `AUTO_2` sets `shiftedAuto = true`, deferring the skipped Head auto onto the following `NULL_1` or `NULL_2` slot; leaving LOS on that catchup slot skips the deferred auto.

## Combat & Attacks (Base)

- **NPC Stats (Solo)**: Head `7554` (800 HP, Magic 250, Ranged def 50, Melee/Magic def 200), Right Claw `7553` (600 HP, Magic 87, Magic def 50, Melee/Ranged def 200), Left Claw `7555` (600 HP, Melee def 50, Magic/Ranged def 200), all tagged `dragon` and `xerician`.
- **Style damage rules** ([`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm#Miscellaneous_Attacks/Traits): "66% damage mitigation"; the off-style maxima in same-weapon RuneLogs comparisons fit `floor(dmg / 3)`):
  - Right Claw (`7553`): full Magic damage; Melee/Ranged reduced to `floor(dmg / 3)` (66% mitigation).
  - Left Claw (`7555`): full Melee damage; Magic/Ranged reduced to `floor(dmg / 3)`; `0` while clenched (`blockStatDrains: true`).
  - Head (`7554`): full Ranged damage; Melee/Magic reduced to `floor(dmg / 3)`. Before Head Phase the hit lands and heals back in full on the next tick (a heal splat of the tick's total) *(recordings)*; no chat message.
  - Stat drains apply only to the part hit, and Olm's stats reset when a new phase starts ([`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm): "If stat draining attacks — such as dragon warhammer special attack — are used, they only affect the part of him that was hit. His stats also reset when a new phase starts."). The reset comes with the burrow between phases (the fall and rise from P1 to P2 and P2 to P3), so drains must be applied again each phase. Olm does not burrow between P3 and the head phase, so drains on the head in P3 carry into the head phase; the simulator does not model this yet ([open question 12](./great-olm-open-questions.md)).
- **Left Claw Clench**: when the Right Claw is alive in P1/P2 and the Left Claw takes ≥ `floor(baseClawHp / 20)` Melee damage (solo `30`, Mod Ash [`1298675860111798274`](https://twitter.com/JagexAsh/status/1298675860111798274)) within a fixed 8-tick window between Olm's non-auto steps (`NULL_1` / `NULL_2`, i.e. `NULL` and `SPECIAL` — confirmed by RSProx `sub-3282`/`sub-3285` and RuneLogs duo `b62734a2` P2; Wiki [`Chambers_of_Xeric/Strategies#Great_Olm`](https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm)), it clenches for **44 ticks** (3/3 RSProx `7360 -> 7362`, Synq [`klhBxOH8reQ`](https://www.youtube.com/watch?v=klhBxOH8reQ); immune to damage and defence/stat drains from DWH/Elder Maul). The counter is checked and reset to `0` on each `NULL_1`/`NULL_2` step; a threshold-crossing hitsplat landing on the `NULL`/`SPECIAL` tick itself triggers the clench on that same tick *(RSProx `sub-3285@16378` and `sub-3282@7092`: player swung at `t - 1`, hitsplat + `7360` + clench message + attack-refusal message all arrived at `t`; confirmed by main-game RuneLogs P2 fights `d84e6a2c`, `b62734a2`, `08337367`)*, while a melee swing launched on the check tick itself has its 1-tick hitsplat land in the following window. The chat line is "The Great Olm's left claw clenches to protect itself temporarily."; the claw opens again silently. While clenched the claw refuses attacks: a click (or an attack already under way) does not swing, and the player gets "The Great Olm is currently protecting its left claw! You cannot see a way to attack it successfully." and stops attacking *(recordings: that line on an attack at a clenched claw, and no player hitsplat on the claw during any of the 6 clenches)*. A projectile already in flight when the clench starts still lands, for `0`.
- **Unattackable windows**: after a rise every part transforms from `*_spawning` (`7550–7552`) to active (`7553–7555`) at `+6` ticks (`21/21` RSProx rises), with earliest player attack clicks at `+7` and earliest damage at `+8` (RSProx + RuneLogs `22/22` P1, `203/203` P2/P3), and a P3 regained claw is likewise unattackable for 6 ticks; hits landing in an unattackable window or between the last claw's death and the rise deal `0` *(recordings: 25/25 rises, 3/3 regains)*.
- **Standard Auto Timing & Projectiles (RSProx `MAP_PROJANIM`, recordings)**:
  - Head projectiles launch from the **mouth tile**, on the floor-side column in front of the head, offset two rows toward the faced side: East `MIDDLE [38, 44]`, `RIGHT [38, 42]`, `LEFT [38, 46]`; West `MIDDLE [27, 44]`, `RIGHT [27, 46]`, `LEFT [27, 42]`.
  - Head autos (`1339` Magic / `1340` Ranged) launch with `startDelayCycles = 32`, `slope = 5`, `startOffset = 0`, `startHeight = 340` (`MIDDLE`) / `355` (`RIGHT`) / `360` (`LEFT`), `endHeight = 160`, and `endDelayCycles = 46 + 5 * dist`, `dist` being the Chebyshev distance from the mouth tile to the player's tile *(recordings: exact on 1555/1555 autos)*; the hitsplat lands `max(1, floor((endDelayCycles - 1) / 30))` ticks after launch (`dist <= 2 -> 1t`, `dist 3..8 -> 2t`, `dist >= 9 -> 3t`).
  - The prayer is checked at launch *(recordings)*. The matching protection prayer reduces damage by **75%** (`floor(raw / 4)`), and solo Normal max hits are phase-scaled: **`27`** (P1/P2), **`28`** (P3), and **`29`** (Head Phase) (OSRS Wiki infobox, verified on 101 unscaled solo Normal RuneLogs kills and RSProx `sub-820`).
- **Head attack roll & style switching**:
  - **Style switch**: every head attack (standard auto, Prayer Sphere, or phase-specific attack — not turns) rolls a **1/5 (`20%`)** chance to switch Olm's active auto style (Mod Ash [`1287733801398009857`](https://twitter.com/JagexAsh/status/1287733801398009857), confirmed by RSProx `N = 502` model comparison).
  - **Special vs standard / Prayer Sphere roll**: each head attack first rolls **`1/3`** (P1/P2) or **`1/2`** (P3/Head) for the phase-specific special pool (Mod Ash [`1434921194860519431`](https://twitter.com/JagexAsh/status/1434921194860519431), [`1562157994384805888`](https://twitter.com/JagexAsh/status/1562157994384805888)), gated by a shared **16-tick cooldown** (`20t` minimum spacing via catch-up, `24t` unshifted) and a 3-attack phase-start elemental lockout (`0/63` across RSProx). On a failed special roll or while the special pool is on cooldown, the standard-attack branch rolls **`1/12`** for a Prayer Sphere if its independent **16-tick cooldown** (`20t` minimum spacing; RuneLogs `1,385` sphere saps) is off, otherwise firing a standard Magic/Ranged auto. Observed Prayer Sphere frequency: RSProx `5.8%` of head attacks, solo recording `5/69 = 7.2%`, and a P3/Head rate `0.926×` that of P1/P2 across 212 full RuneLogs raids. What the base encounter fires for a special roll before the phase-specific attacks exist is policy ([`great-olm-policy.md`](./great-olm-policy.md)).
- **Prayer Spheres** *(recordings)*:
  - Magic (`1341`/`1342`), Ranged (`1343`/`1344`), and Melee (`1345`/`1346`): `startDelayCycles = 32`, `endDelayCycles = 180` (**6 ticks** in solo), `slope = 5`.
  - At launch, only if a protection prayer is on: it is switched off and prayer points are halved; other prayers stay on.
  - At impact the prayer then on is checked. The matching protection prayer blocks the sphere with no other effect; otherwise it deals `floor(HP / 2)` typeless, judged on the HP at the impact tick before that tick's other damage, with the hitsplat one tick after the impact graphic.
  - Chat (colour tags as sent): `@mes_hl_blu@The Great Olm fires a sphere of magical power your way.`, `@mes_hl_gre@...accuracy and dexterity your way.`, `@mes_hl_red@...aggression your way.`, each followed by ` Your prayers have been sapped.` only when a protection prayer was on.
- **Audio (`src/audio/olmAudioRules.ts`, recordings)**:
  - Magic auto `3749` (12-cycle delay, range 13), Ranged auto `1784` (12, range 15), Prayer Sphere launch `1784` (10, range 15), Rise `3405` (15, range 15; the `1021` sometimes heard at a rise is a coincident falling-crystal shatter), Fall `3405` (0, range 15).
- **Phase Progression**:
  - `P1 -> P2 -> P3 -> Head -> Victory`.
  - In `P1` *(5/5 RSProx, 7/9 recordings, `d3mGPAE2M9C0wqIw0EclVA`)*: the spawning parts appear at `t = 0`, transform to active attackable IDs at `+6`, and the first P1 head action fires at **`+7`** (`headActionTimer = 7` on P1 start in the simulator).
  - In `P1`/`P2` *(recordings, 16 transitions)*: Olm stops acting when the last claw dies; the head falls **4 ticks** later and the parts rise on the opposite wall (`east` ↔ `west`) **34 ticks** after the fall. They are unattackable for **6 ticks**, the rise animations start a tick after the rise, and the first head action comes **10 ticks** after the rise (48 after the death).
  - In `P3`, killing one hand cripples it for **34 ticks (20.4 s)** (`2/2` RuneLogs, `3/3` recordings); if the other hand is not killed within 34 ticks, the crippled hand revives at full HP ("The Great Olm regains control of its right claw!" / "...left claw!") and is unattackable for 6 ticks. Killing both within the window enters **Head Phase** ("The Great Olm is giving its all. This is its final stand."), with no pause in the action cycle.
  - Defeating the Head (`7554`) in Head Phase completes the encounter ("As the Great Olm collapses, the crystal blocking your exit has been shattered.").

## Natural HP regeneration

[Mod Ash's CoX regeneration list](https://reldo.runescape.wiki/i/27964246#chat-messages-434286997360738305-1524701424460628080) gives a
100-tick default for unlisted NPCs, including Olm's parts. The
[ten solo RuneLogs recordings in issue #90](https://github.com/scimgg/scimgg/issues/90) show
33 claw lifetimes at 601–614 damage and six head lifetimes at 801–804, assuming 600 and 800 starting
HP respectively. Damage plus capped 1 HP regeneration per 100 ticks fits all 39 observed deaths.
P3 left claws were excluded because of the healing-hand mechanic. The head sample excludes
recordings where other healing could be identified. See [the timing limitations](./great-olm-open-questions.md#natural-hp-regeneration).

## Head stat drains

Valid head hits can drain stats before the head phase even though their HP damage is restored
on the next tick. P1/P2 burrow-and-rise resets drains through new part actors; P3 retains the
head actor and its drains into the head phase. Transition and unattackable hits remain blocked.
Source: the correction recorded in item 12 of great-olm-open-questions.md at e0248c2, approved
in [#83](https://github.com/scimgg/scimgg/issues/83#issuecomment-7488646204). No new capture is
claimed. Engine regression coverage is in specialsAndPhases.test.ts. This encounter-only change
bumps great_olm replay version 1 to 2; the engine stays at 23 and old digest entries are retained.
