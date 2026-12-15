# General Graardor (Bandos) open questions

What the sources in [`bandos-facts-spec.md`](./bandos-facts-spec.md) do not settle. Each question
names the simulator's choice, which is recorded as policy in
[`bandos-policy.md`](./bandos-policy.md), and the observation that would settle it.

Four captures were read ([facts spec](./bandos-facts-spec.md), Sources): K12, a normal-mode
session of 12 kills on the altar-door lap; P, its last 81 ticks; A-3282, 62 melee kills on
instanced entries in Grid Master; and A-1461, 12 ticks standing inside the door in normal mode.
K12 settles questions 1 to 5, 9 and 11 and most of 7, and it raises two of its own, 12 and 13. One
video of a second player on the same lap was stepped over four respawns (source V). It agrees with
K12 on the lap and raises 14 and part of 5.

## 1. The clean lap holds by one tick, three times

**Settled by K12 for the lap as played.** In the 7 kills that open on his spawn tile with a shot on
T1, Graardor makes no attack, for 40 to 96 ticks each, and the simulator puts him on the captured
tile on every tick from the same clicks. The three one-tick margins the lap rests on
([facts spec](./bandos-facts-spec.md), Why he does not swing) are each observed:

- the Shoot-Altar and Shoot-Door shots are fired from distance 3 and their hitsplats show three
  ticks later; the shots from the tiles beside him show theirs two ticks later (203 of 203 shots
  follow `1 + floor(end / 30)`);
- after the T16 hitsplat he does not swing on T17 or T18 with the player beside him;
- he steps again on T7 and T19.

The kills that go wrong test the same rules from the other side: his 13 attacks in them fall on the
ticks the shared clock and flinch rules give, each replayed.

**Simulator choice.** The shared rules, unchanged. Nothing is tuned to make the lap clean.

**Still open.** Only what K12 did not do: a lap in other gear (another weapon speed or projectile),
and a shot fired from distance 2 at either end, where the rules say he swings.

## 2. The southbound route

**Settled by K12.** The Wiki markers put the southbound shots on D (54, 51) and D (54, 45), and
its text says to click later along the row or on the wall after them, not the door. The cache puts the door at (47, 42) with (48, 42) as its only approach
tile, and the player's breadth-first route there from (54, 51) leaves x 54 at (54, 48). In K12 the
player clicks the door after the Shoot-Door shot (34 of 34) and then the floor: 31 of 32 times from
D (54, 51) and 29 of 29 from D (54, 45). The one door click made from D (54, 51) ran the player to
(51, 45), where the next shot was fired, which is the route the engine's search takes. So the lap
needs the door click only for the crossing under him, and the simulator's reference lap, which
clicks the door once and the floor after it, is the lap as played.

The floor clicks are inferred: the transcript has no row for one, so each is read from a run that
no object or attack click explains.

**Still open.** What the door does when the player arrives beside it with Open still pending. K12
never reaches it. See question 8.

**Simulator choice.** The engine's own search decides where a door click goes; nothing is hardcoded
to the row. The door is inert on arrival. See policies 2 and 3.

## 3. The opening: when Graardor first moves and can first swing

**Settled by K12.** On all 11 in-room respawns he takes his first step on the tick after he is
added, toward the player, one tile a tick. His first attack can come on T3: a slam on T3 at a
player who had not shot, and a punch on T3 in the kill where he appeared north-west. A shot on T1
flinches him: its hitsplat shows on T4 and he does not swing on T5 or T6 with the player beside him
(7 kills). A-3282's 62 instanced entries agree on the first step.

**Simulator choice.** He targets the player on the tick he appears, takes his first turn on T1, and
is ready from then with a clock old enough to flinch. See policy 4.

**Still open.** Where he appears: question 12.

## 4. Sergeant projectile flight time

**Settled.** The spell's projectile ends `46 + 10d` cycles after the cast at every distance from 1
to 10 tiles, and the axe's `46 + 5d` after the throw at 1 to 8 and 10 (K12, 303 casts and 285
throws in normal mode; P, A-3282 and A-1461 agree where they overlap). Every landing that can be
paired agrees with `floor(end / 30)`.

**The gap.** An axe from exactly 9 tiles is not seen. It follows the same line.

**Simulator choice.** The captured flight timing, `floor(end / 30)` ticks. See policy 5.

## 5. When the sergeants appear and first act

**Settled by K12.** On an in-room respawn in normal mode the three are added together, on their
spawn tiles, on the first tick of a five-tick cycle at or after Graardor's: 0 to 4 ticks after him
(4, 1, 0, 1, 3, 1, 3, 0, 3, 1, 4 over 11 respawns, each on a capture tick divisible by five).
Steelwill and Grimspike attack on the next tick, 11 of 11. The simulator, given each kill's offset,
puts all three on the captured tiles and starts every one of their attacks on the captured tick.
A-3282's instanced entries have five every time, which is that mode's own schedule.

**The gap.** What the cycle is counted from. It is the same phase across the whole session, so it
is not counted from Graardor's death or reappearance. Where a respawn falls in it follows from when
the player made the kill.

The video adds a case K12's rule does not cover. Over four respawns the sergeants appear 4, 4, 4
and 5 ticks after him (T0 at 7:19.9, 9:31.9, 11:53.0 and 14:19.4). Their appearances are 220, 235
and 245 ticks apart while his are 220, 235 and 244, so the five-tick phase holds on the video too.
But on the fourth he appears on a cycle tick and the sergeants come a full cycle later, where K12's
two such respawns have them on the same tick. The sergeants had died later before that respawn
than before any of K12's, so a minimum time dead is one reading. It is not established.

**Simulator choice.** The offset is drawn per run from the encounter seed, 0 to 4, each as likely
as the others, and the encounter's options can pin it. See policy 6.

## 6. Within-tick order and overlapping hits

**The gap.** Whether a sergeant's same-tick melee result is applied before or after a projectile
arriving on that tick, and how overlapping hitsplats in the footage map to their sources (the
uncertain tick-30 melee impact in capture 1461).

P shows the punch's result on the swing tick 7 times out of 7, and on tick 3732 an axe and a
spell due together with one hitsplat between them, which fits the spell having failed on its cast
tick. It has no tick where a punch and a projectile both show a hitsplat. A-1461 was read for the
tick-30 swing: no hitsplat follows it, or Graardor's punch on 32, before the player's teleport
lands on 33, so its attribution stays uncertain.

**Simulator choice.** The engine's shared order: each NPC's turn in spawn order, queued hits on
the player before the player moves. Nothing Bandos-specific.

## 7. Graardor's slam

**Mostly settled.** A-3282 (26 slams, Grid Master) gives its sequence, his own graphic, its
projectile (start 31, end 70), the result graphic on the player, and the hitsplat two ticks after
the launch, and shows that it rolls to hit: 10 of the 24 with a result graphic failed. K12 has 4 in
normal mode with the same packets: two launched into Protect from Missiles, both with the failed
graphic and a zero; one with no prayer on, failed; one into Protect from Melee, a 20.

**The gap.** Every captured slam was made from beside his target, so whether he can use it from
range is still the Wiki's word. Two slams into Protect from Missiles both failing fits the prayer
stopping it, and also fits two failed rolls. One hit in normal mode, for 20, sits inside the
Wiki's 15 to 35 and does not test its ends.

**Simulator choice.** A ranged attack rolled through the shared NPC attack pipeline, 15 to 35 on a
hit, landing when its captured projectile ends. A slam thrown into Protect from Missiles shows a
zero hitsplat and is drawn as a failed one. See policy 7.

**Settles the rest.** More slams in normal mode, some under Protect from Missiles and some not.

## 8. The altar and the door as interactions

**The gap.** What Pray and Open do mid-fight (the game messages, whether the altar can be used in
combat, whether the door can be opened from inside without a prompt). The cache gives only the
option names.

The Wiki says healing is not possible during the red-X click. That fits food calling the
interaction off, which the simulator does, but the Wiki does not say what happens to the walk.

**Simulator choice.** Both resolve on arrival and do nothing but end the interaction, with a game
message. Any inventory item click (eating, drinking, wielding or dropping, even one that does
nothing) calls the interaction off and the walk goes on, as osrs-docs' community research describes
for every interaction. See policy 3.

## 9. Graardor and the sergeants in the row

**Settled.** The room's NPCs do not block one another. In normal mode Graardor stepped onto
Strongstack's tile, beside the player, while chasing (A-1461, tick 32). In A-3282, with no target,
a sergeant stood inside his four tiles on 56 ticks (he stepped onto the sergeant on 25 of them, the
sergeant onto him on 18) and two sergeants shared a tile on 11.

Were he made to respect their tiles, a sergeant in the middle row would hold him up (from T9 of lap
one in the reference run) and he would swing.

**Simulator choice.** All four walk through other NPCs. The option that makes Graardor respect
their tiles is kept for comparison and tested both ways. See policy 8.

## 10. Which graphics play, and where

**Settled by the captures:** every sequence, the graphic on each attacker (1216, 1219, and 1203 on
Graardor at height 30), all three projectiles with their start and end times, offsets and heights,
the tile the slam's projectile leaves (his middle tile nearest the player), and the result graphics
on the player at height 124 (85 for a failed spell or slam, 166 for a spell that hits, 160 for a
slam that hits). 1218 and 1215 appear in no capture and are not used.

**The gap.** The slam projectile's angle varied from 8 to 23 between slams with the geometry
unchanged; what sets it is not known. No slam was captured with the player to his east, so the
source tile on that side is the captured rule mirrored. P's sounds for the sergeants (469, 471,
472) are known and not played yet; Graardor's sound packets were not tabulated. The drawn cues
have not been compared side by side with the live game.

**Simulator choice.** Everything as captured, with the slam's projectile at A-3282's median angle,
16. Presentation only. See policy 9.

## 11. A spell into Protect from Magic

**Settled by K12.** Steelwill's spell cast into Protect from Magic failed 89 times in 89 (and 12 in
12 in P): the splash graphic, sent on the cast tick, and no hitsplat, whatever was prayed when it
landed. Cast into another prayer or none, 51 of 211 hit. At that rate 89 failures in a row by
chance is about one in fifty billion.

**Simulator choice.** A spell cast into Protect from Magic fails. See policy 5.

## 12. Where Graardor appears

**The gap.** On 3 of K12's 11 respawns he is not on his spawn tile on the tick he is added: one
tile south-east of it twice, one tile north-west once. Each is a step no pursuit of the player
would take, and on the next tick he steps toward the player as usual. From there the same clicks
do not keep the lap clean: he reaches the player's column a tile off, and in all three kills he
attacks (T6, T6 and T3). The simulator, started on the captured tile, reproduces those attacks tick
for tick, so what follows is understood. What puts him there is not: a wander step taken on the
tick he is added is one reading, and it would allow other tiles than the two seen.

**Simulator choice.** Random by default, drawing from the three tiles by the captured counts
(8, 2, 1). Players can also fix the tile to Usual, SE or NW. Eleven respawns do not make a rate.
See policy 4.

**Settles it.** The tile he is added on over a few dozen in-room respawns, and whether it is ever
any tile but these three. The video's tiles have been read for one respawn so far (11:53.0), where
he is on his spawn tile: (55, 45) on T1 and (54, 44) on T2.

## 13. What an object click holds

**Narrowed.** Jagex's Mod Kieren described the engine rule in October 2022: the NPC trying to
interact with the player stands still, rather than moving towards them, while the player is
attempting any interaction, but only if it is the NPC the player last interacted with. The tweak
that month was reverted. K12 fits it: with an altar or door click in force, Graardor, the NPC last
shot, stayed on 136 of 136 ticks, and a sergeant the player had not attacked stepped off on 44 of
44. There is no time window: the "recently attacked" of the Wiki is the last-interacted NPC. What
the NPC does to the player does not count: Steelwill stepped off five ticks after casting at the
player, 3 times in 3.

It decides the reference recovery, in which a player who has not shot takes his first attack on
Shoot-Altar and clicks the altar: Graardor is not the NPC the player last interacted with, so he
steps off the player in a random direction, and in the simulator about one run in sixteen (two
steps north) leaves him close enough to swing again.

**The gap.** What sets and clears the pointer beyond the player's own attack and NPC-option clicks:
whether auto-retaliate, an item or spell used on an NPC, or Graardor's death and respawn changes it.

**Simulator choice.** The player's attack click on an NPC (as it registers) and an accepted
NPC-option click set it; walking, eating, Take and object clicks keep it; a thrall's attacks do not
set it; a new run clears it, and so does that NPC's removal from the world. The same rule holds for
a Take. See policy 2 and [NPC combat movement](../architecture/npc-combat-movement.md).

**Settles the rest.** An object click under an NPC that attacked the player while auto-retaliate
was on and the player had not clicked it, and an object click under Graardor after the player used
an item on another NPC.

## 14. The tick Graardor disappears

**The gap.** K12 has him removed 8 ticks after his death sequence starts and added 149 ticks after
that, 157 in all (12 removals, 11 respawns). On the video his overlay is gone at 10:23.0 and he is
back at 11:53.0, which is 150 ticks, and the killing hitsplat shows 159 ticks before he is back. The
159 fits K12's rule if his last step was the tick before the hitsplat. The 150 is one tick more
than K12's 149. An overlay that follows the death animation and goes a tick before the removal
would explain it; that has not been checked. The Wiki gives 150 ticks and RuneLite's boss timer 90
seconds.

**Simulator choice.** K12's 157 ticks from the start of the death sequence. See policy 4.

**Settles it.** The removal and respawn ticks in a second capture, or the video stepped on his
model and not the overlay.
