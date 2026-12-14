# Blue Moon spear, Break Shackles and Frostweaver

> The spear, its Bladed Staff styles and Break Shackles are simulated; the spear is offered with
> accepted limitations (`WEAPON_VERIFICATION_LIMITATIONS` in `src/data/equipmentVerification.ts`).
> Frostweaver is not simulated. [Implemented](#implemented) says where each rule lives and which
> choices are unverified.

Covers the Blue Moon spear (`ItemID.FROSTMOON_SPEAR = 28988`) and the set it completes with the Blue
Moon helm, chestplate and tassets. Gameval names are from RuneLite (BSD-2-Clause),
`runelite-api/src/main/java/net/runelite/api/gameval/`, commit
`31bc6440d20f26b0df355491bf03e6b20d78d77e`. Wiki pages were read on 2026-11-29 at the revisions
given.

## Items

- Spear: `FROSTMOON_SPEAR = 28988`.
- Armour, gameval `FROST_MOON_HELM = 29019`, `FROST_MOON_CHESTPLATE = 29013`,
  `FROST_MOON_TASSETS = 29016`, and their `_DEGRADED` copies 29041, 29037 and 29039 (the catalog's
  "New" and "Used" versions). Either version should fill its slot.
- The `_BROKEN` pieces (29064, 29058, 29061) are not in the equipment catalog.
  [/w/Blue_Moon_armour](https://oldschool.runescape.wiki/w/Blue_Moon_armour) (rev 15347382) says the
  set effect still works with broken pieces.
- The Last Man Standing copies (`BR_FROSTMOON_SPEAR`, `BR_FROST_MOON_*`) are separate items and do not
  count.

## Combat

From [/w/Blue_Moon_spear](https://oldschool.runescape.wiki/w/Blue_Moon_spear) (rev 15355018):

- A two-handed bladed staff: +70 stab, +62 slash, +62 crush, +30 magic, +71 strength, 5% magic
  damage. Speed 5, range 1. The pinned cache matches these.
- It autocasts the standard spellbook's elemental spells, the Arceuus combat spells and the Ancient
  Magicks, through the ordinary autocast styles.

Styles: [Module:CombatStyles](https://oldschool.runescape.wiki/w/Module:CombatStyles) (rev 15399017),
`Bladed Staff`: Jab (stab, Accurate), Swipe (slash, Aggressive), Fend (crush, Defensive), and the two
Spell styles. With no default autocast, Swipe would be the default style. The wiki's
`CombatStyles (bladed staff, *)` icons are pixel-identical to the staff ones.

[/w/Bladed_staff](https://oldschool.runescape.wiki/w/Bladed_staff) (rev 15355048) also lists the
Staff of the dead family as bladed staves; the simulator keeps those on the `staff` category.

## Animations and sounds

Observed in game (community encounter recordings), one recording of another player who wore the spear
without the rest of the set:

- Poses on 51 pose sets: ready 1713, turn 1702, walk 1703, walk back 1704, sideways 1706 and 1705,
  run 1707. These are the Zamorakian spear's (`HUMAN_ZAMORAKSPEAR_*`).
- Block `HUMAN_STAFF_BLOCK = 415`, 9 times.
- Undead Grasp autocasts, 62 times: `HUMAN_SPELLCAST_GRASP = 8972` with the spell's own
  `UNDEAD_GRASP_CAST_SPOTANIM = 1862`, and `area_sound 5055` 30 cycles later on 60 of them (227, the
  splash, on 2). These are the spell's, not the spear's.

Captured in one Yama session with the spear and the full set (yama-bluemoonspear-full-session-packet-data.txt;
facts in `src/data/__tests__/fixtures/blueMoonSpearCapture.ts`). The capture has no worn-items packets,
so the weapon is read off `combat_weapon_category` (varbit 357), which is 22 while the spear is worn:

- Break Shackles, tick 888, thrown with Swipe selected (`com_mode` 1): `human_zamorakspear_lunge`
  (1710) on the player, `special_spell_spear_spotanim` (2791) on Yama at delay 10 (RuneLite gameval
  `SPECIAL_SPELL_SPEAR_SPOTANIM`, commit 133ef297847e01144bf3e8223a9c7c2b5fb1d4c8), and `newstaff`
  (2555) alone at delay 0, in place of a swing sound. Strength and Hitpoints experience only; Yama is
  hit a tick later (889, a 74). The spotanim's own clip carries frame sound 7906, which the client
  plays (pinned cache 2772, `extracted-frame-sounds.json`).
- So Fend, whose animation the special uses, is 1710. That is the Zamorakian spear's Pound clip, and
  2555 its sound.
- Wield: each of the three ticks the category turns 22 plays `equip_staff` (2247) beside one
  `equip_fun` (2238). Outside a bank deposit, 2247 otherwise plays only when a staff goes on, and 2238
  plays alone when the Emberlight does, so 2247 is taken as the spear's.
- No ordinary spear swing and no block while it is worn. Every `human_sword_slash` (390) with
  `hacksword_slash` (2500) in the session, 101 of them, is on category 9, the Emberlight. That includes
  tick 913 of the shorter yama-bluemoonspear-packet-data.txt, the tail of this session, which an earlier
  version of this page misread as the spear's Swipe.

Jab and Swipe have never been observed, and no public source names their clips or sounds. The spear's
wiki page has no sound table.

## Break Shackles

The special attack (/w/Blue_Moon_spear § Special attack;
[/w/Special_attacks](https://oldschool.runescape.wiki/w/Special_attacks), rev 15410960):

- 50% energy. It needs the full Blue Moon set; without it the special should be refused (no energy
  spent, an ordinary attack made), like the Scorching bow's on a non-demon.
- +1.5% accuracy and damage for every tick of bind on the target. The damage is capped at +112.5%
  (75 ticks), and the accuracy is uncapped, since the 30 October 2025 hotfix. Exact per-mille stages
  on the attack roll and the max hit, floored, express it.
- The ticks are those left on the bind when the special is launched. An Ice Barrage cast the tick
  before gives 32, the most an ordinary target can hold.
- "After dealing damage, the binding effects are removed from the target." **Policy:** the
  bind ends on the hit tick and the shared freeze immunity runs from there, as from a natural thaw;
  the wiki names no immunity for Break Shackles. A bind reserved for a later tick (the Scorching
  bow's) is not active yet and is left alone.
- It "uses the Fend animation": 1710, with graphic 2791 on the target and sound 2555 (captured above).
- It is a melee special: while the spear casts, a toggled special should be neither fired nor spent,
  and stay armed for the next melee attack (`SpecialAttackDef.attackType`, melee by default).
- "Yama is considered indefinitely bound in his final phase, guaranteeing a hit and granting the
  maximum damage increase" (/w/Blue_Moon_spear, fetched 13 December 2026).
- "The special attack ... actually grants Strength experience."
- Since 3 December 2025 it unfreezes only NPCs that are legitimately frozen or bound
  (/w/Blue_Moon_spear § Changes).

Open: the combo, "When the special attack is used while casting movement impairing attack spells,
the next activation of the Frostweaver effect will also trigger the special." It needs Frostweaver.

## Frostweaver

From /w/Blue_Moon_armour § Set effect: with the spear and the full set, after a cast that "would bind,
freeze or root a target", there is a chance of "a melee attack instantly, without any action delays":

- 20% after a standard spellbook Bind spell or an Ancient Ice spell, "even if it does not bind a
  target";
- 50% after an Arceuus Grasp spell, likewise.

The wiki leaves these open; the first attempt's choices:

- **Successful cast.** A cast whose accuracy roll succeeds. The page's strategy counts "spells that
  land", and the chance applies "even if it does not bind", which a splash would not need to say. The
  chance is drawn on every eligible cast, landed or not, so a cast's accuracy cannot shift the rolls
  after it.
- **Timing.** On the cast's own tick, outside the attack cooldown, so the cast keeps its five-tick
  delay.
- **Reach.** It is the "automatically performed" attack, which "can hit targets across diagonal
  spaces and over small fences or walls": the target within one tile, diagonals included, walls
  ignored.
- **Style.** The page names the hit's animation, the Jab, and says it gives Strength experience: stab
  with the Aggressive stance (Swipe's).
- **Theoretical DPS.** Its chance, reach and landed-cast rule are policies, not a stable share of the
  damage, so the HUD's theoretical DPS would rate the cast alone.

Missing inputs:

- Bind, Snare and Entangle are not in the spell catalog, so they cannot be cast.
- Grasp spells do not bind here (their bind chance and duration, from
  [/w/Grasp_spells](https://oldschool.runescape.wiki/w/Grasp_spells), rev 15393916, are not
  modeled), so Break Shackles would find no Grasp bind to scale from.
- Ice spells freeze as `src/core/combat/player/spellHitEffects.ts` models them
  ([/w/Ice_spells](https://oldschool.runescape.wiki/w/Ice_spells), rev 15410917).

The set effect was never observed: the recording has no Blue Moon armour, and the captured session
shows no Frostweaver attack.

## Implemented

- Styles and data: `bladed_staff` in `src/types/attackStyles.ts`, for 28988 and for 29849, the Last
  Man Standing copy that `itemAliases.json` aliases to it. That metadata alias does not reach the
  combat lookups, so 29849 has its own category row and swings like the spear. It is not offered as
  verified. Its special is unsupported (no registry row): it scales at 1% a tick
  ([/w/Blue_moon_spear_(Last_Man_Standing)](https://oldschool.runescape.wiki/w/Blue_moon_spear_(Last_Man_Standing))),
  and the LMS armour copies do not count. Neither rule is modeled.
  With no default autocast, Swipe is the default style. Stats are the catalog's. Autocasting
  goes through the ordinary Spell styles. As for every staff here, the spellbooks it may autocast are
  not enforced.
- Animations and sounds (`BLADED_STAFF_ANIMS` and `BLUE_MOON_SPEAR_STYLE_ANIMATIONS` in
  `src/data/weaponAnimations.ts`, `BLUE_MOON_SPEAR_STYLE_SOUNDS` in `src/audio/coreAudioRules.ts`): the
  recorded poses and block, and Fend's captured 1710 and 2555. **Unverified:** Jab and Swipe take the
  Zamorakian spear's stab and slash (1711 with 2562, 1712 with 2556). The spear shares that spear's
  poses, and its Fend is that spear's Pound. The wield sound is the captured 2247.
- Break Shackles (`BREAK_SHACKLES` in `src/core/combat/player/specialAttacks/registry.ts`):
  - **Cost and gate:** 50%. `requiredEquipment` refuses it without the set (new or used pieces), like
    `targetAttribute`.
  - **Melee only:** it is a melee special, so an autocast holds it.
  - **Scaling:** `breakShacklesProfile` reads `remainingNpcBindingTicks` on the launch tick and uses
    per-200 stages, floored: accuracy (200 + 3t)/200, uncapped; max hit (200 + min(225, 3t))/200. An
    indefinitely bound target (t = Infinity) is hit for sure with the capped bonus. Its damage is
    still rolled, not maxed.
  - **Presentation:** as captured. Clip 1710 whatever style is selected, `targetGraphic` 2791 at
    delay 10, height 0, and sound 2555 in place of the style's (`BLUE_MOON_SPEAR_SPEC`). The hit lands
    a tick after the swing, as an ordinary melee hit does.
  - **Experience:** `experienceCombatStyle: 'Aggressive'` makes it grant Strength experience
    whatever style is selected.
  - **Defence roll:** the selected style's, because /w/Special_attacks gives it no "Defence roll"
    row.
  - **Release:** the `release_binding` post-hit effect calls `releaseNpcBinding` on the hit tick, as
    proposed above. It keeps the damaging-hit requirement of every non-freeze special effect, since
    the wiki says "after dealing damage". So a miss, or a landed hit an encounter reduces to 0,
    leaves the bind. That miss behaviour is unverified.
- Yama: Phase-3 Yama spawns with `NpcActor.indefinitelyBound` (every variant but Contract of
  sensory clouding), so `remainingNpcBindingTicks` is Infinity until `releaseNpcBinding` clears it.
  That call also ends any live timed bind that tick. Once released, he uses the sensory-clouding
  pursuit. Replayed from the full session's special on tick 888, he is released on the tick-889 hit and
  matches every captured tile and attack through tick 925, including no step on 889 (the player
  already touches his north edge) and his first step on 890. See
  [Yama facts, Bind and release](../encounters/yama-facts-spec.md#bind-and-release) and
  `src/encounters/yamaP3/__tests__/phase3Bind.test.ts`.
- Not simulated: Frostweaver and its combo, which lack the inputs listed above.
