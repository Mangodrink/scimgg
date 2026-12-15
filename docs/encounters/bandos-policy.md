# General Graardor (Bandos) simulator policy

What the simulator does where the sources in [`bandos-facts-spec.md`](./bandos-facts-spec.md) stop.
Each policy is a decision of this simulator, not a claim about the game, and names the open
question in [`bandos-open-questions.md`](./bandos-open-questions.md) whose answer would replace it.
The encounter is listed as Beta while any of them stands.

The fight uses the shared rules for everything it can: player pathing, NPC pursuit and collision,
the red-X hold, retaliation and flinching, the NPC attack pipeline and projectile queue. Nothing
below scripts the reference lap; the lap is what those rules produce from the clicks.

## 1. Shared timing, untuned

The lap's three one-tick margins (the bow's hit delay onto an NPC, the 8-tick flinch window and the
3-tick flinch delay) are the shared engine's values. No Bandos-specific constant moves any of them.
Capture K12 shows the hitsplats, his tiles and his attacks where these rules put them, over 11
kills replayed tick for tick; a capture that showed otherwise would be a reason to change the
shared rule, with its own evidence. [Open question 1.]

## 2. A click on an object is routed by the engine

A click on the altar or the door queues an object interaction. Each tick the player takes the
shared breadth-first route to whichever of the object's approach tiles the search reaches first:
the three floor tiles south of the altar, or the one floor tile east of the door. A floor click on
the same tile walks the same route with no hold.

While the click is pending it is a red-X interaction, which holds the NPC the player last
interacted with: if it is targeting the player and has the player under it, it does not step away.
Shooting Graardor makes him that NPC until the player attacks or clicks an option on another one,
however long ago the shot was; an NPC the player has not interacted with steps off as it would
under a floor click. This is the engine rule Mod Kieren described
([NPC combat movement](../architecture/npc-combat-movement.md)), not a Bandos rule. Captured (K12):
the click held Graardor on 136 of 136 ticks, each two to six ticks after a shot at him, and never
held a sergeant the player had not attacked, 44 of 44. [Open question 13.]

The route is never bent to the marked row. A door click from D (54, 51) leaves the row, as the one
such click in K12 did; the reference lap in the tests clicks the door from Shoot-Door and the floor
after that, as K12's player does. [Open question 2.]

## 3. The altar and the door do nothing

Arriving on an approach tile with the click still pending ends the interaction and prints
"Nothing interesting happens." Prayer is not restored and the door does not open. The method needs
the walk and the hold, and what the objects do mid-fight is not sourced.

A later walk click, attack click or click on the other object replaces the interaction. Any click
on an inventory item (eating, drinking, wielding or dropping) calls it off, whether or not the item
then does anything, and the walk goes on to the tile the click marked; unequipping from the
equipment tab does not. An object clicked after the item in the same tick stands. A stun, a teleport or an action
lock ends it. Source: [osrs-docs, Entity Interactions](https://osrs-docs.com/docs/mechanics/entity-interactions/)
(community research): inventory item interactions hard-cancel the active interaction, and
equipment-tab interactions are the exception. [Open question 8.]

## 4. The respawn preset

The run opens in the cleared room on Shoot-Altar, 10 ticks before Graardor appears (`leadInTicks`,
at least 9). That stands for the last 10 of the 157 ticks from the start of his death sequence to
his reappearance (K12: removed after 8, added 149 later); the encounter's snapshot reports the
other 147 as skipped, and they are not counted as elapsed ticks. [Open question 14.]

T0 is the tick he appears. He is visible and can be clicked on T0, targets the player at once,
takes his first step on T1, and is ready to attack from T0 with a clock old enough that his first
hitsplat flinches him. All of that is as captured on K12's 11 respawns. [Open question 3.]

"Graardor's spawn" defaults to Random. Each run draws from the encounter seed using K12's counts:
8 on his usual tile, 2 one tile south-east and 1 one tile north-west. The same lap took hits in
the three off-tile starts. Players can pin any of the three tiles to repeat a particular start.
The weights are for practice: what puts him off his usual tile is not known, and 11 respawns do
not make a rate. [Open question 12.]

## 5. Sergeant projectiles

Flight is the captured one (K12, P, A-3282, A-1461): the spell's projectile ends `46 + 10d` client
cycles after the cast and the axe's `46 + 5d` after the throw, with `d` the Chebyshev distance
between the sergeant's tile and the player's at launch, and the result is due `floor(end / 30)`
ticks after launch: 1 to 4 ticks for the spell and 1 to 3 for the axe over distances 1 to 10. The
spell's figures are seen at every distance and the axe's at all but 9.

The result is decided on the launch tick, by the shared rule: accuracy and the protection prayer
are both read then, and what is prayed when it lands does not matter. K12 has it both ways for the
axe (182 thrown into Protect from Missiles all showed a zero, 34 of them landing under another
prayer; 3 thrown into another prayer hit while landing under it) and for the spell. A spell cast
into Protect from Magic fails, as all 89 in K12 and all 12 in P did. A failed spell shows the
splash graphic where it lands and no hitsplat; a spell that hits shows graphic 166 there and its
hitsplat; an axe that misses or is prayed shows a zero.

Once launched a projectile lands on its tick wherever the player goes, and after its thrower
dies, as the captured axe thrown on Grimspike's last tick did. A restart clears every pending
impact. [Open questions 4 and 11.]

## 6. When the sergeants appear and act

They appear together, in the order Strongstack, Steelwill, Grimspike, which is also their turn
order. In the game that is the first tick of a five-tick cycle at or after Graardor's, 0 to 4 ticks
after him (K12, 11 respawns). Where a respawn falls in the cycle depends on when the kill was made,
so each run draws its offset from the encounter seed, each of the five equally likely, on a stream
of its own that leaves the NPCs' rolls where they were. `sergeantSpawnOffsetTicks` pins it: the
traces pin 4, the first captured kill's, and 5 reproduces one of A-3282's instanced entries tick
for tick. A delay of 5 was also seen once on video in normal mode; the draw does not include it
until the rule behind it is known. [Open question 5.]

Each targets the player at once and may first attack on the tick after he appears, as the two with
missiles do on every captured respawn. Each keeps his own 5-tick clock. Strongstack needs a
cardinal tile beside the player and applies his result on the tick he swings (P, 7 of 7); the other
two attack from up to 10 tiles with line of sight. A step that gains reach may be followed by the
attack in the same turn (A-1461: Steelwill steps from 11 tiles to 10 and casts; Strongstack steps
beside the player and swings).

A sergeant, like Graardor, dies by the engine's hit-queue rule: he keeps the turn he is killed on,
so an attack due that tick is still made (K12, 6 of 6), unless a second hit lands on him with the
killing one, which ends his turn at once (P's Steelwill). They do not respawn, and killing them is
optional: the fight ends with Graardor. [Open questions 5 and 6.]

## 7. Graardor's attacks

Both styles need melee reach. Each attack is a seeded 2-in-3 melee, 1-in-3 slam choice, rolled
through the shared NPC attack pipeline with the Wiki's stats. The melee applies on its tick, up to
60, and Protect from Melee blocks it. The slam is a ranged attack that lands two ticks after its
launch for 15 to 35 on a hit and a zero hitsplat on a miss, lands wherever the player is by then,
and is blocked by Protect from Missiles. Six ticks pass between his attacks. The attack clip starts
on the launch tick, which is the cue the recovery uses.

Captured in A-3282 and, in normal mode, K12: the punch's result on its tick, the slam's two ticks
and its zero hitsplat on a miss, that it rolls to hit, and that Protect from Melee does not stop
it. K12's two slams into Protect from Missiles both failed, which is what the policy draws, and its
one hit, a 20, is inside the Wiki's range. Not captured, and so policy: that the slam needs melee
reach (the Wiki's statement; every captured slam was from beside his target) and the ends of its
15 to 35. [Open question 7.]

`graardorStyles` pins the style of his first attacks for tests and traces; it is not offered in
the interface.

## 8. The room's NPCs walk through one another

None of the four respects another NPC's tiles when he steps, as captured (A-1461: Graardor onto
Strongstack's tile while chasing; A-3282: sergeants onto his tiles and onto each other's). The
sergeants always do. Graardor's part is an option, `graardorPassesThroughNpcs`, on by default and
kept so the other behaviour can be compared: with it off, a sergeant in the middle row holds him up
and he swings. [Open question 9.]

## 9. Presentation

The room, the door, the altar and the four NPCs are the cache's own, drawn by the common scene on
plane 2. The door is a multiloc with no model of its own, so its first child (40419, "Big door",
first option Open) is drawn where the map places it.

Every cue is drawn as the captures send it (P, A-3282, A-1461): each attack's sequence; the
graphic on the attacker (1216 at height 30 on Steelwill, 1219 on Grimspike, 1203 at height 30 on
Graardor); each projectile with its own start and end time, launch offset and heights; and the
result graphic on the player at height 124, sent with the attack and delayed to the projectile's
end (85 for a failed spell or slam, 166 for a spell that hits, 160 for a slam that hits). A graphic
on an actor rides that actor and turns with it.

The slam's projectile leaves his middle tile nearest the player, as in both captures; with the
player to his east, which no capture has, it is the same rule mirrored. A death sequence starts
where the captures put it: on the tick after the killing hit, or three ticks after the NPC's last
step if that is later.

Three choices past the captures. The slam projectile's angle differed from slam to slam (8 to 23)
with nothing else changing; every slam is drawn at A-3282's median, 16. A slam thrown into Protect
from Missiles is drawn with the failed graphic, as K12's two were. The simulator keeps a dead NPC's
actor for the engine's usual ten ticks, where the captures remove a sergeant four ticks after his
death sequence and Graardor eight. None of this changes a tick. The sergeants' three captured
sounds are not played yet. [Open question 10.]

## 10. Loadout and markers

The loadouts are the Wiki's three solo setups: Ranged (bow of Faerdhinen on Rapid with crystal
armour, the default), Melee (Osmumten's fang) and Magic (Tumeken's shadow). Each carries the Wiki's
Blood Barrage switch for the sergeants and the supplies its tab lists. The middle row of the
Wiki's altar-door tile markers is on by default as a tile pack; the module's full set, with the
west row the Wiki uses for the first kill, is a second pack, off by default. All are ordinary
settings the player can change. The simulator offers no timing assistance in the fight itself.

## 11. Victory

The fight is won four ticks after the last of its enemies dies, the delay the other bosses use:
Graardor and the three sergeants, in any order, or Graardor alone when the run opened without
them. The sergeants fight on after Graardor dies, as in K12, until the player kills them, so a run
can practise the clean-up. Nothing respawns within a run, however long the clean-up takes: the
room's respawn timer is only the preset's lead-in (policy 4). The victory screen's kill time runs
to the last death and its damage dealt counts all four. A player killed during the clean-up loses
the attempt, as mid-fight, even on the tick the last enemy dies.

## Practice toggles

Mechanics groups two switches, both on by default. Turning off "Graardor attacks" leaves him
chasing without attacking; the sergeants still attack, the clean-up included. Turning off
"Sergeants" leaves the three sergeants out when the run opens, not mid-fight, and the fight is then
won on Graardor's death. A run with either off is practice, not the fight. "Graardor's spawn", also
read as the run opens, is policy 4's choice of the tile he appears on.
