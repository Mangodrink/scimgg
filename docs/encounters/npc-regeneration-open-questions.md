# NPC natural HP regeneration · open questions

[Mod Ash’s Chambers of Xeric list from July 9, 2026](https://reldo.runescape.wiki/i/27964246#chat-messages-434286997360738305-1524701424460628080)
gives a default interval of 100 ticks outside CoX and for CoX NPCs beyond the listed exceptions.
[Issue #90](https://github.com/scimgg/scimgg/issues/90#issuecomment-7597230682) adopts that default
for the simulator. Each NPC heals 1 HP per interval while alive and below maximum. World
registration starts the clock on the next tick, so the first opportunity is add + 101 at the
default interval. Sol's captures support that offset and Inferno's hit budgets fit it.
A full-HP opportunity expires, and an NPC can override the interval or opt out.

| Encounter | Remaining evidence gap |
| --- | --- |
| Awakened Duke | Duke and his adds use the default until an exact HP trace establishes their cadence. |
| Awakened Leviathan | The Leviathan opts out (Recorded): in `leviathan-awakened-packet-data-1.txt` its 71 HP updates from the spawn to the kill (ticks 6605–7162, five 100-tick intervals) never rose, each continuing from the last, nor did the 17 of the incomplete second packet log. |
| Awakened Vardorvis | Vardorvis and his adds use the default until a trace isolates natural regeneration from scripted mechanics. |
| Fortis Colosseum | Sol's cadence is capture-backed. Other wave NPCs use the default where the captures have no distinct fit. Both minotaur variants opt out because their own passive heal accounts for the captured HP budgets. |
| Great Olm | The solo kill budgets fit the default. The first heal tick is policy and P3 left-claw regeneration is extrapolated. See the [Olm open questions](./great-olm-open-questions.md#natural-hp-regeneration). |
| Inferno | Wave combatants have a capture-based fit. Zuk's clock runs from his add at C-8 and matches his captured heals in phase; the last two gaps (103 and 98) are still open. By simulator policy his set clock stays paused when regeneration lifts him back above 600 before Jad ([Zuk open questions § 2](./zuk-open-questions.md#2-set-schedule-branches--opening-skipped-opening-recovery-cap)). Pillars opt out. In the P capture, pillar damage varbit 5657 stays at 4 from t493 through t820. The glyph uses the default pending direct timing evidence. Visual-only demonstration actors have no HP clock. |
| Yama | Yama and his adds use the default until a trace isolates the cadence, including contract variants. |
| Zulrah | Zulrah and snakelings use the default until a trace establishes the interval and its origin across dives and resurfaces. |

A controlled recording can resolve these questions by recording actor add, exact damage and HP changes over several intervals. Take account of queued damage and all scripted
healing before fitting a natural regeneration clock.
