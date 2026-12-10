# Great Olm — Open Questions

Tracked fidelity gaps, resolved verification items, and follow-ups for `great_olm`.

Evidence sources:
- **"The recordings"**: outside.wiki encounter recordings (local archive, revisions 242/243): nine
  raids, one solo (P1 only) and the rest groups of 2–5.
- **RuneLogs CoX batch**: 228 Normal-mode Chambers of Xeric Olm encounters from `api.runelogs.com`
  (`content=Chambers of Xeric`), including **101 verified unscaled solo Normal** kills
  (`partySize = 1`, claw HP `~600`, head HP `~800`) plus 2–5 player scaled raids (`212` full 3+ phase
  raids).
- **RSProx database batch**: all 5 Great Olm packet captures on `rsprox.net/database` (`sub-843`,
  `sub-3282`, `sub-3285`, `sub-3389` at solo 600-HP claw scale; `sub-820` at high scale with
  10,200-HP claws; recorded on Grid Master worlds rev 234–235).

Chambers of Xeric scaling changes Olm's stats with the raid's party (OSRS Wiki
[`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm): "many of Olm's stats scale between its
claws and head depending on the stats and amount of players in the raid"), so damage magnitudes from
scaled group raids do not give base-scale (solo) values. Timing, cadence, and message facts carry over.

## Resolved on `olm-base`

1. **Protection reduction (implemented: 75%, `floor(raw / 4)`)**:
   - *Implemented*: `OLM_AUTO_PROTECTED_SHARE = 0.25` (`floor(raw / 4)`).
   - *Evidence*: Both solo Normal RuneLogs (`101` kills) and high-scale RSProx (`sub-820`) rule out
     80% and fit **75% (`floor(raw / 4)`)**:
     - Solo Normal RuneLogs (`PROT_ON`, damages `1..9`):
       - P1: `1:115, 2:90, 3:124, 4:100, 5:122, 6:79 | 7:16, 8:12, 9:16` (protected cliff at **`6`**)
       - P2: `1:103, 2:110, 3:93, 4:87, 5:129, 6:79 | 7:14, 8:16, 9:10` (protected cliff at **`6`**)
       - P3: `1:110, 2:104, 3:123, 4:122, 5:134, 6:111, 7:42 | 8:21, 9:17` (protected cliff jumps to **`7`**)
       - Head: `1:75, 2:85, 3:80, 4:83, 5:77, 6:88, 7:45 | 8:22, 9:18` (protected cliff at **`7`**)
       Under 80% (`floor(raw * 0.2)`), solo max hits of `27/28/29` could never exceed **`5`**.
     - RSProx `sub-820`: P1–P8 unprayed auto max is `46` with `13` prayed hits of **`11`**
       (`floor(46 / 4) = 11`; 80% would cap at `9`), and P9/Head prayed hits jump to **`12`** (`5×`).
     - Matches the outside.wiki recordings (protected `7` alongside unprotected `~29`) and OSRS Wiki
       ([`Great_Olm#Standard_Attacks`](https://oldschool.runescape.wiki/w/Great_Olm#Standard_Attacks): "roughly 75-80%").

2. **Solo Normal max hit (implemented: phase-scaled `27` / `28` / `29`)**:
   - *Implemented*: P1/P2 **`27`**, P3 **`28`**, Head Phase **`29`** (replacing flat `33`, which was
     a ~4–5 man scaled Normal value).
   - *Evidence*: Matches the OSRS Wiki [`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm)
     Normal infobox (`27 / 28 / 29`) and `101` verified unscaled solo Normal RuneLogs kills (`99` HP,
     filtering overload/burn/sphere-miss/shoves):
     - **Head Phase**: `24:12, 25:13, 26:7, 27:6, 28:5, 29:9 | 30:0, 31:0, 33:0` (lone `32` in
       `728cd24c@83325` was a sphere miss at `64 HP -> floor(64/2) = 32`). Protected cliff **`7`**
       (`floor(29 / 4) = 7`).
     - **P3**: `24:8, 25:12, 26:12, 27:9, 28:6 | 29:0`. Protected cliff **`7`** (`floor(28 / 4) = 7`).
     - **P1 & P2**: `24:21, 25:24, 26:17, 27:3`, protected cliff **`6`** (`floor(27 / 4) = 6`).
       *(Minor open nuance: protected `6` bucket counts and the standard NPC formula
       `floor(((250 + 9) * 64 + 320) / 640) = 26` slightly favour `26` vs Wiki's `27` for P1/P2;
       `27` is used per the Wiki infobox and gives the same `floor(27 / 4) = 6` protected max.)*

3. **Style switch (implemented: `1/5` on every head attack — autos, Prayer Spheres, Life Siphon, and phase attacks; not turns)**:
   - *Implemented*: `rollHeadAttackStyle()` runs at the start of every head attack (`AUTO_1`, `AUTO_2`,
     and deferred `shiftedAuto` catch-ups), including Prayer Spheres and Life Siphon, and never on turns
     or free `NULL`/`SPECIAL` steps.
   - *Evidence*: Mod Ash ([`1287733801398009857`](https://twitter.com/JagexAsh/status/1287733801398009857)):
     *"the head has a 1/5 chance of switching, each time it performs an attack from the head."*
     Model comparison across `N = 502` consecutive same-phase auto pairs in RSProx (`121/502 = 24.10%`
     overall):
     - `k = 0` intervening spheres/phase attacks: **`75/355 = 21.13% ± 2.17%`** (theory `20.00%`;
       `dt == 8`: `73/347 = 21.04%`; with `>= 1` turn and `k = 0`: `9/65 = 13.85%`, ruling out turns
       rolling).
     - `k = 1` intervening sphere or phase attack: **`44/136 = 32.35% ± 4.01%`** (theory
       `2 * 0.2 * 0.8 = 32.00%`; `1` sphere only `7/26 = 26.92%`, `1` phase attack only
       `37/110 = 33.64%`; `dt == 16`: `42/129 = 32.56%`).
     - Two-proportion z-test (`k >= 1` vs `k = 0`): `21.13%` vs `31.29%`, `z = 2.423` (`p = 0.0154`).
     - AIC comparison (0-param `p = 0.20` theoretical models): all head attacks (`m = 1 + spheres +
       phaseAtks`) `AIC = 550.31` (expected `118.8` vs `121` observed) beats constant `p_MLE` (`556.48`,
       `ΔAIC = +6.17`), autos+spheres only (`559.51`), autos only (`559.52`), and all head attacks +
       turns (`561.86`, `ΔAIC = +11.55`).

4. **Head attack roll, Prayer Sphere frequency & cooldown (implemented: `1/3` / `1/2` special roll + `1/12` Sphere fallback on `20t` CD)**:
   - *Implemented*: Every head attack first rolls `1/3` (P1/P2) or `1/2` (P3/Head) for the special
     pool (elemental phase-specific attacks gated by a shared `20t` cooldown and a 3-attack phase-start
     lockout, plus Head Phase `Life Siphon` on its independent `80t` cooldown / `76t` lockout). On a
     failed roll or while no special is eligible, the standard-attack branch rolls **`1/12`** for a
     Prayer Sphere when its own `20t` cooldown is off.
   - *Evidence*:
     - **Base special roll**: Mod Ash ([`1434921194860519431`](https://twitter.com/JagexAsh/status/1434921194860519431),
       [`1562157994384805888`](https://twitter.com/JagexAsh/status/1562157994384805888)) confirmed `1/3`
       normally and `1/2` in the enraged final phase subject to cooldowns. In RSProx (`N = 693`),
       conditioning on the shared 16-tick elemental cooldown being off (excluding Sphere/Siphon) gives
       `37.1%` (`56/151`) when `1/2` elemental attacks are off individual cooldown and `34.4%` (`32/93`)
       when `2/2` are unlocked (`36.1%` combined, confirming filter-then-pick), jumping to `51.4%`
       (`37/72`, `p = 0.020`) in Penultimate + Head Phase (`0/55` when `0/2` are unlocked; `0/63` on
       `atk #0–#2` at phase start).
     - **Prayer Sphere decoupling & `1/12` fallback**: RSProx shows **26** `Sphere ↔ PhaseSpec` pairs
       within `≤ 16t` (`10` at `8t`, `16` at `16t`) and **`0`** `PhaseSpec → PhaseSpec` or
       `Sphere → Sphere` pairs within `≤ 16t`; Sphere rate is flat whether the elemental `16t` CD is
       locked (`17/285 = 5.96%`) or unlocked (`23/337 = 6.82%`). Across **212 full RuneLogs raids
       (`1,381` spheres)**, P3 Penultimate Sphere rate is **`0.926×`** of P1/P2 (`0.950×` in 41 team
       raids, `0.917×` in team Head — rejecting putting Sphere inside the `1/3 -> 1/2` branch at
       `z = -7.17` and matching the standard-attack `1/12` fallback model's `0.935×` ratio at
       `z = -0.15`). Monte Carlo simulation (4,000 trials over all 21 RSProx phase schedules) matches
       every slice within `|z| ≤ 1.0` (All Basic `75.7%` vs `75.5%`, Sphere `6.1%` vs `5.8%`, PS
       `17.4%` vs `18.0%`).
     - **Prayer Sphere cooldown (`20t` minimum spacing = `16t` CD)**: Across **`1,385` Prayer Sphere
       saps in 228 RuneLogs fights**, inter-sphere gaps are `4t: 0`, `8t: 0`, `12t: 0`, `16t: 0`,
       **`20t: 8`** unique same-phase solo pairs (via `shiftedAuto`), **`24t: 24`**, `28t: 26`, `32t: 27`
       (RSProx min `24t`).
     - **Follow-up notes for elemental & Life Siphon**: RSProx (`N = 693`) + RuneLogs (`720+`
       Fire Wall & solo Deep Burn pairs) show elemental repeats are independent of the Left Claw special
       cycle (`rsprox-3285 P1` repeats `Acid Spray` in `48t` with only `CrystalBurst` fired;
       `rsprox-820 P9` Penultimate repeats `Acid Spray` in `48t` before `AutoHeal`) and split cleanly
       into two per-attack tick-cooldown tiers (Fisher exact `p = 5.0 × 10^-7`):
       - **`> 40t` (`44t`–`48t`)**: `Acid Spray` & `Crystal Bomb` (min `48t` unshifted).
       - **`> 72t` (`76t`–`80t`)**: `Acid Drip`, `Targeted Crystals`, `Flame Wall` (RuneLogs `N = 393`,
         min `75t–80t`), & `Deep Burn` (RuneLogs `N = 327`, min `76t–80t`).
       - **`Life Siphon` (Head Phase)**: not blocked by the shared `16t` elemental cooldown (`3/4`
         observed casts in RSProx fired `8–16t` after an elemental attack when the elemental pool was
         empty; separate `76t` CD / `80t` min spacing matches `4.85–5.59` expected vs `4` observed with
         `~80–83%` firing within `≤ 16t` of an elemental).

5. **Clench window & trigger step (implemented: single fixed 8-tick counter checked & reset on `NULL` / `SPECIAL`)**:
   - *Implemented*: Single Melee damage counter (`leftClawWindowDamage`) checked and reset to `0` on
     every `NULL` (`m16 = 4`) and `SPECIAL` (`m16 = 12`) step (`>= 30` solo threshold). Because Band
     3 resolves queued hitsplats on the claw before `completeNpcBand` runs Olm's step, a
     threshold-crossing hitsplat landing on the check tick itself triggers the clench on that same
     tick (and immediately refuses Band 4 attacks on that tick), while a melee swing launched on the
     check tick has its hitsplat land next tick in the following window.
   - *Evidence*:
     - Threshold is `floor(baseClawHp / 20)` (Mod Ash [`1298675860111798274`](https://twitter.com/JagexAsh/status/1298675860111798274):
       solo `600 -> 30`, duo `900 -> 45`, trio `1200 -> 60`, 4-man `1500 -> 75`, 5-man `1800 -> 90`);
       clench duration is **44 ticks** (3/3 RSProx `7360 -> 7362`, Synq [`klhBxOH8reQ`](https://www.youtube.com/watch?v=klhBxOH8reQ)).
     - RSProx (`sub-3282`, `sub-3285`, 600-HP claw) shows clenches on **both `NULL` (`m16 = 4`) and
       `SPECIAL` (`m16 = 12`)**, and **2 of 3 clench on the exact hitsplat tick (`dt = 0` from
       hitsplat, `dt = 1` from melee swing)**: `sub-3282@7092` (`m16 = 4`; prior `11 + 6 = 17 < 30`,
       swung at `7091`, hitsplat `46` + `7360` + clench and refusal messages all on `7092`),
       `sub-3285@16322` (`m16 = 12`; hit `39` at `-5` did not clench on `AUTO_2` at `-4`, clenched
       at `SPECIAL`), and `sub-3285@16378` (`m16 = 4`; `0` prior damage since unclench at `16366`,
       swung at `16377`, hitsplat `43` + `7360` + clench and refusal messages all on `16378`).
     - Main-game RuneLogs P2 raids confirm same-tick-hitsplat clenches with zero counterexamples
       while Right Claw is alive (`NULL`/`SPECIAL` at `NPC Changed + 8k`): solo `d84e6a2c`
       (`0 + 36 >= 30` at `r+8`, next swing at `+51t < 52`), duo `b62734a2` (`20 + 25 = 45` at
       `r+80`, next swing at `+48t < 52`), and trio `08337367` (`31 + 42 = 73 >= 60` at `r+56`, next
       swing at `+50t < 52`) — each would still be clenched until `+52t` if a `NULL`-tick hitsplat
       deferred `+8t`.
     - RuneLogs duo fight `b62734a2` P2 (`900` HP claw -> threshold `45`) also discriminates all
       three window models: `20 + 25 = 45` inside one 8-tick bucket (`m16 = 7, 12`) clenched (`+49t`
       gap), while `29 + 15 = 44` inside one bucket did not clench; rolling 8-tick sums `>= 45`
       straddling a check boundary did not clench (`16 + 33 = 49` at `m16 = 9, 14`; `20 + 27 = 47`
       at `m16 = 4, 9`); and 16-tick `NULL`-to-`NULL` buckets of `51`, `50`, `79`, and `49` did not
       clench. This also explains the `75` and `91` non-clenching rolling 8-tick totals in the 2–5
       player recordings (scaled thresholds + fixed 8-tick reset on `NULL`/`SPECIAL`, matching OSRS
       Wiki [`Chambers_of_Xeric/Strategies#Great_Olm`](https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm):
       "specifically the eight ticks between null and special").
     - *Open nuance*: Whether non-melee damage contributes to the clench threshold remains unverified in
       packet logs (solo/duo players overwhelmingly melee Left Claw); solo P1/P2 `e8795d96` confirms
       exact `26 + 4 = 30` melee clench.

6. **Off-style damage (verified empirically as `floor(dmg / 3)`)**:
   - *Implemented*: `floor(dmg / 3)` on off-style hits against claws and head.
   - *Evidence*: Documented on OSRS Wiki ([`Great_Olm#Miscellaneous_Attacks/Traits`](https://oldschool.runescape.wiki/w/Great_Olm#Miscellaneous_Attacks/Traits):
     "66% damage mitigation"). The integer form `floor(dmg / 3)` fits the off-style maxima in RuneLogs
     same-player, same-weapon, same-fight attack-animation-matched hits:
     - Eclipse atlatl (`29000`, Ranged): on-style Head max `30` (`N = 36`, `floor(30 / 3) = 10`) vs
       off-style Left Claw max **`9`** (`N = 26`, fight `ac4c0d62`).
     - Eye of Ayak (`31113`, Magic): on-style Right Claw max `37` (`N = 179`, `floor(37 / 3) = 12`) vs
       off-style Head max **`12`** (`N = 4`, fight `4cadcee2`); also max `42` (`floor / 3 = 14`) vs
       off-style Left Claw max **`12`** (`N = 10`, `07f38ea1` and `N = 7`, `ed1ebd48`).
     - Twisted bow (`20997`, Ranged): off-style Right Claw (Magic 87, on-style max `~40`) max **`13`**
       (`N = 9`, fight `283fbe2f`).
     - Tonalztics of Ralos (`28922`, Ranged): on-style Head max `22` (`floor / 3 = 7`) vs off-style
       Left Claw max **`6`** (`N = 3`, fight `c24b61ee`).
   - *Open nuance*: Melee vs Right Claw / Head had no clean non-gear-switch samples in the RuneLogs
     batch; kept at `floor(dmg / 3)` per OSRS Wiki.

7. **P1 opening (first head action implemented at `+7`; barrier/rise intro remains policy)**:
   - *Implemented*: P1 opens with `headActionTimer = 7` (first P1 head action on tick `7`, matching
     the `+7` offset after spawn; parts still start risen/targetable so solo drills begin immediately
     until Mystical Barrier entry / P1 rise intro is modelled).
   - *Evidence*: **5/5 RSProx P1 openings** (`sub-820`, `sub-843`, `sub-3282`, `sub-3285`, `sub-3389`),
     7/9 outside.wiki recordings, and outside.wiki recording `d3mGPAE2M9C0wqIw0EclVA` (`spawn 4482 ->
     npc_changed 4488 (+6) -> Magic auto 1339 + sound 3749 at 4489 (+7)`, with `AUTO_2` Prayer Sphere
     at `4497 (+15)` and P2/P3 first actions at `+10`) all match identically:
     - `t = 0`: `7550–7552` (`*_spawning`) spawn (`loc_anim` rise plays at `+1` or `+2`, which is why
       an earlier note measuring from `loc_anim` read `5–6t`).
     - `t = +6`: all three parts transform to active attackable IDs (`7553–7555`).
     - `t = +7`: **first player attack clicks (`opnpc2`)** AND **first P1 head action** (`5/5` RSProx;
       earliest player damage hitsplat lands at `t = +8`, confirmed across `22/22` P1 and `203/203`
       P2/P3 RuneLogs rises where `firstAnim` relative to `7551->7554` is `>= +1` and `firstPosDmg` is
       `>= +2`, zero hits at `+0`/`+1`).
     - By contrast, P2/P3+ transitions keep transform `+6` / attackable `+7` but delay the first head
       action to **`t = +10`** (`16/16` RSProx, `16/16` recordings, `d3mGPAE2M9C0wqIw0EclVA`).

## Remaining Open Items

8. **Sphere chat colour**: `@mes_hl_blu@` renders as `#0000ff` (`CHAT_HIGHLIGHT_COLORS.blue`), the
   example expansion in RuneLite's `macroExpand` documentation (provisional); no capture shows the
   expanded colour, nor a transparent-chatbox variant.

9. **Group scaling**: only solo values are implemented: `800` head / `600` claw HP, solo 1-portal
   behavior (`8t` duration vs `9–10t` paired group portals in RSProx `sub-820`), `6t` sphere flight
   (group raids also show `4t` for a second sphere launched the same tick), solo clench threshold
   (`30` = `floor(600 / 20)`), and solo auto max hits (`27`/`28`/`29`).

10. **Thralls and burns**: OSRS Wiki
    [`Chambers_of_Xeric/Strategies#Great_Olm`](https://oldschool.runescape.wiki/w/Chambers_of_Xeric/Strategies#Great_Olm)
    says the head-turn rule "factors in all damage, such as thralls and burns".
    - *Implemented*: thrall launches count as claw hits for head turning (the engine reports them to
      `onPlayerAttackStarted`); burn damage does not, since turn flags come from attack launches only.
    - *Unverified*: whether Olm's part damage rules (off-style `floor(dmg / 3)`, `0` while clenched or
      unattackable) apply to thrall damage. The engine applies `resolveTargetHitDamage` to the
      player's own hits only, so thrall hits currently deal full damage. Also unverified: whether
      thrall or burn damage counts toward the clench threshold (melee thrall damage currently does).

11. **Head regeneration ending at the head phase**: before the head phase, damage on the head lands
    and is healed back in full on the next tick (implemented; recordings). OSRS Wiki
    [`Great_Olm`](https://oldschool.runescape.wiki/w/Great_Olm) says the head "will automatically
    recover any damage taken shortly afterwards in all but the final phase", so it is effectively
    unkillable until then.
    - *Unverified*: what happens at the switch into the head phase: whether a hit landing in the last
      P3 ticks, or on the tick the second claw dies, is still healed, and whether the head enters the
      head phase at full HP.
    - *Implemented*: the head keeps its P3 actor and HP into the head phase (`enterHeadPhase` only
      changes the phase). A hit resolved before the switch is still healed on the following tick,
      since `completeNpcBand` applies pending head heals in every phase; a hit resolved after the
      switch is not healed.
    - *Practice note*: a head hit outside the head phase is lethal only if the practice HP slider
      puts the head below that hit (the phase chips rebuild their phase). The simulator does not guard against this, by choice: the
      head cannot die there in a normal fight.

12. **Head stat drains before the head phase (resolved)**: Valid, targetable head hits now allow
    stat drains in P1-P3, independently of the next-tick HP restoration. Drains reset when Olm
    burrows between P1/P2 and P2/P3 because the risen parts are new actors. P3 drains carry into
    the head phase because the head actor is retained. Transition and unattackable hits still
    do 0 and block drains. This implements the correction documented in this item's original
    version ([e0248c2](https://github.com/scimgg/scimgg/blob/e0248c21347349d3c35722c18d131818bf1f2512/docs/encounters/great-olm-open-questions.md)),
    approved in [#83](https://github.com/scimgg/scimgg/issues/83#issuecomment-7488646204).
    Engine regression tests exercise a real Elder maul special, HP restoration, both burrow
    boundaries, P3-to-head persistence and the unattackable window; these are synthetic tests
    of the documented rule, not new gameplay observations.

13. **Right Claw Death `+8t` Special-Slot Shift (resolved)**:
    - *Implemented*: When Right Claw dies (`7352`) while Left Claw lives, Left Claw's solo-grip
      transition (`7363` `crippleFromOpen` or `7364` `crippleFromClench`) is scheduled for Olm's
      next 2-tick heartbeat `>= death + 3` (`3` or `4` ticks). If it lands on a `NULL` or `SPECIAL`
      step, the Left Claw step on that tick is suppressed without advancing `specialIndex`, and
      `NULL`/`SPECIAL` swap for the rest of the phase (`+8t` special shift while Head `AUTO`s stay
      unshifted). Left Claw clenches never shift the special slot.
    - *Evidence (RSProx all 5 raids + outside.wiki)*:
      - `7352 -> 7363/7364` lands on `nextHeartbeatTick(death + 3)` on **22/22** Right Claw deaths
        (20/20 RSProx, 2/2 outside.wiki; including `dt = 4` whenever `death + 3` is off-beat).
        Specials cast during the 1–2 ticks before `7363` still play paired seqs (`sub-820 P1`:
        `7352@5065 -> 7356@5066 -> 7363@5068`).
      - **3/3** grips landing on `NULL` or `SPECIAL` shifted remaining specials by `+8t` without
        advancing the rotation: `sub-820 P4` (`7363@6536` on `SPECIAL` -> Lightning `7368@6544` +
        14 specials at `m16 = 8`), `sub-820 P6` (`7363@7458` on `SPECIAL` -> Crystal Burst
        `7366@7466` + 13 specials at `m16 = 8`), and `sub-3282 P1` (`7364@7140` on `NULL` ->
        no special at `7148`, Crystal Burst `7366@7156`).
      - **0/16** grips landing on `AUTO` (`0/6`) or `2 mod 4` half-beats (`0/10`), and **0/2**
        Left Claw clenches (`sub-3285 P1` at `16322` `SPECIAL` and `16378` `NULL`), shifted the
        special slot.

14. **Capture-fitted hazard values (partially resolved)**:
    - *Resolved (implemented)*:
      - *Lightning damage, freeze bind & prayer lockout* (Normal RuneLogs `N = 100` confirmed hits:
        `46` solo, `54` group; `N = 90` single hits): damage is **`5–15`** in P1/P2 (`n = 40`, zero
        `< 5` or `>= 16`) and **`5–16`** (`floor(15 * 1.08)`) in P3 (`n = 50`, four `16`s, zero
        `< 5` or `> 16`; matches RSProx `5–13` under Leagues V 15% DR). Movement bind is **`4`
        ticks** in P1/P2 (`n = 42`: `firstMove` `+4: 20, +5: 5, +6: 2`, zero at `+1..+3`) and **`6`
        ticks** in P3 (`n = 58`: zero at `+1..+5`, **`+6: 31`**, `+7: 8`). Protection prayer lockout
        is confirmed **8 ticks** (`0` re-enabled at `+7`, `16` at `+8` in solo RuneLogs; RSProx
        `sub-820@5484` clicked at `+7` and enabled at `+8`).
      - *Teleport Portal damage* (clean 3-phase Normal RuneLogs `N = 207` non-lethal warps: `115`
        solo, `92` group, `d = 3..11`): 100% deterministic and uncapped at 50 — **`5 * d`** in
        P1/P2 (`109/109` + 1 transition, `0` exceptions) and **`floor(5.4 * d)`**
        (`floor(27 * d / 5)`, +8% empowered scaling) in P3 (`95/95` + 2 transitions, `0`
        exceptions; solo hits include `d = 10 -> 54`, `d = 11 -> 59`, and RSProx `sub-3282@7260` P2
        `d = 13 -> 56 = 65 - floor(65 * 0.15)` under 15% DR). Explains all 5 outside.wiki hits
        (`d = 1 -> 5`, `d = 4 -> 20` P1/P2 / `21` P3, `d = 8 -> 40` P1/P2 / `43` P3).
      - *Crystal Burst damage*: **`20–40`** typeless — RSProx `N = 38` verified `30034` hits span
        `17–34` (`sub-843` solo hit `17`; `sub-3282`, `sub-3285`, `sub-820` hit `34` in P2 and Head
        Phase), which under Leagues V Tier IV 15% DR (`raw - floor(raw * 0.15)`) maps 1:1 to
        `20–40`. Independently, main-game solo Normal RuneLogs non-transition P1–P3 stationary
        diagonal shoves with protection prayer up reach `35, 36, 36, 36, 37, 37, 38, 39, 40` (zero
        `> 40`).
      - *Falling crystal wave order & fall delay*: driven by Olm's **2-tick heartbeat** aligned to
        its 4-tick action beat: `0 mod 4` waves spawn `1` targeted crystal and
        `2 mod 4` waves spawn `3` random (`24/24` across all 5 RSProx raids + outside.wiki). Last
        claw death to head fall (or P3 final stand) is the next 2-tick heartbeat `>= death + 3`
        (`3` or `4` ticks; `21/21`), which determines both `fall + 6` opening polarity (`0 mod 4`
        fall -> `3`, `2 mod 4` fall -> `1`) and whether `rise + 10` shifts the next phase's 4-tick
        clock by `+2`.
    - *Still provisional / open*:
      - *Life Siphon damage*: kept at `floor(HP / 5) + 1`; exact on 5 of 7 outside.wiki hits (the
        other two were 1 higher) and corroborated by RSProx head heals (`sub-3282@7504` `preHp = 47
        -> heal 50 = 5 × 10`; `sub-3389@5044` `preHp = 56 -> heal 60 = 5 × 12`; `outside-fight@5645`
        `16 -> heal 80`), though `sub-820@9230` (`preHp = 124 -> hit 24, team heal 350`) leaves
        overhealed/group rounding unverified.
      - *Crystal Burst detonation tick*: cast (`7356`/`7366`) to `30033` is always `0t` (`291/291`
        RSProx, `10/10` `outside-fight`), while `30033 -> 30034` is `3t` (`110/289` RSProx, `5/10`
        `outside-fight`) or `4t` (`179/289` RSProx, `5/10` `outside-fight`). Sibling crystals within
        a multi-crystal wave always erupt in lockstep (`92/92`), and successive waves cluster in
        ~100–150t runs (`3->3: 18, 4->4: 35` vs `3->4: 10, 4->3: 8`); kept at `4t` in the simulator
        until the underlying state/timer toggle is identified.

15. **Crystal Burst facing, standalone walk queue and shatter graphic**: Crystal Burst shoves
    are forced moves (`exactmove`), not walked steps and not snapping teleports.
    - *Observed (RSProx `N = 38`: `sub-820` 29, `sub-3282` 3, `sub-3285` 3, `sub-3389` 2, `sub-843`
      1; `11` east, `27` west)*:
      - Every `"shunts you"` chat message matches 1:1 with a `player_info` `[teleport]` op paired
        with `[exactmove]` (`to1 = from`, `delay1 = 0`, `to2 = to`, `delay2 = 30` client cycles =
        1 tick) and player sequence `1114` (`agilityarena_player_spikedback`), with no player
        spotanim.
      - True tile updates to `to` immediately on the eruption tick `t`, with a **1-tick action lock
        on tick `t` itself** (matching `delay2 = 30` cycles / `p_delay(1)`) and full control on
        `t + 1` (`17/38` walk or run on `t + 1`). Across `16` shoves where a 2-tick weapon's attack
        was due on tick `t`, `0/16` fired on `t` (`12/16` automatically shifted 1 tick to `t + 1`
        with no re-click; the other `4` moved/acted on `t + 1`), while attacks due on `t + 1` fired
        on schedule (`11` cases, zero extra delay). Unlike a scripted teleport, combat targeting
        stays intact: `24/38` leave `face_pathingentity` unchanged, and `18/38` attack on `t + 1`
        with no `opnpc` packet on `t` or `t + 1` (including `5` melee cases that automatically walk
        1 tile back into range and swing on `t + 1`, e.g. `sub-820@6163`, `sub-820@6211`,
        `sub-820@8020`, `sub-3285@16686`, `sub-3389@5012`). *Unverified*: whether a standalone
        walk-only queue survives tick `t`, since these RSProx transcripts omit `move_gameclick` /
        `move_minimapclick` packets.
      - Destination selection fits uniform random over walkable 8-neighbors regardless of Olm's wall
        (`χ² = 5.03`, `df = 7`, `p ≈ 0.66`; `toward = 9` vs `7.50` exp, `parallel = 15` vs `12.20`
        exp, `away = 14` vs `18.30` exp; all 8 directions occur, including `6/20` diagonals on
        interior tiles `x ∈ [29..36]`, and `1/38` — `sub-820@6115` — landed on a sibling erupting
        `30034`). *Unverified nuance*: interior sample size is small (`n = 20`), and late in
        `sub-820` (`t = 7731..9126`, phases 7 and 9) `7/7` interior west shoves went `(-1, 0)` or
        `(-1, -1)` (whereas `0/11` did earlier in that same raid at `t = 4974..6970`).
      - East vs. west wall affects only the visual `exactmove.angle`: `west` (`27/27`) sends
        `256 * k - 1` aligned with `(dx, dy)`, while `east` (`11/11`) sends a cardinal multiple of
        `512` (`0`, `512`, or `1536`) that stays fixed per source tile independent of `(dx, dy)`.
      - One tick after the eruption (`loc_del` of `30034`), alongside `sound_area` `3821`, `map_anim`
        `1338` (`raids_olm_central_shattercrystal`) plays on every crystal tile (`289/289` across
        RSProx; also `20/20` in the sampled recording).
    - *Implemented*: Crystal Burst uses `pushPlayer` to place the true tile immediately, slide over
      30 cycles with sequence `1114`, preserve the attack target, and suppress movement and attack
      launches for the eruption tick. The attack cooldown and pending hits continue normally.
    - *Still open*: the full facing rule (particularly the east-side cardinal angle by source
      tile) and whether the standalone walk queue survives. The shatter graphic `1338` is a
      separate presentation change.
