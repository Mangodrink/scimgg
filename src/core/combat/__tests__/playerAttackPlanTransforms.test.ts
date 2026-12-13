import { describe, expect, it, vi } from 'vitest';
import { scalePlayerAttackMaximum, transformPlayerAttackPlan } from '../playerAttackPlanTransforms';
import { projectPlayerAttack } from '../playerAttackProjection';
import { resolvePlayerAttack } from '../playerAttackResolution';
import type { BranchSplitSpec, PlannedHit, ReadyPlayerAttackPlan } from '../playerAttackTypes';

function hit(overrides: Partial<PlannedHit> = {}): PlannedHit {
  return {
    style: 'melee',
    attackKind: 'melee_slash',
    impactDelayTicks: 0,
    gate: { kind: 'always' },
    accuracy: { kind: 'roll', chance: 0.5 },
    damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 10 },
    ...overrides,
  };
}

function plan(hits: ReadyPlayerAttackPlan['hits']): ReadyPlayerAttackPlan {
  return {
    kind: 'ready',
    attackSpeedTicks: 4,
    application: { outgoingDamageMultiplier: 1, specialAttackDamageMultiplier: 1 },
    hits,
  };
}

describe('transformPlayerAttackPlan with a branch selection', () => {
  const SPLIT_IN_HALF = { fraction: { numerator: 1, denominator: 2 }, offset: 0 };

  function branchedPlan(chance: number): ReadyPlayerAttackPlan {
    const splat = hit({
      accuracy: { kind: 'whenDamagePositive' },
      damage: {
        kind: 'bySelectedBranch',
        branches: [SPLIT_IN_HALF, SPLIT_IN_HALF],
        allMiss: [0],
      },
    });
    return {
      ...plan([splat, splat]),
      branchSelection: {
        attempts: [
          { chance, total: { minimumInclusive: 10, maximumInclusive: 10 } },
          { chance, total: { minimumInclusive: 6, maximumInclusive: 6 } },
        ],
        allMissWeights: [1],
      },
    };
  }

  it('guarantees the swing by forcing the first branch, not by overwriting the splats', () => {
    // A void flare sets alwaysAccuratePlayerHit, so a spec fired at one must land. Every accuracy
    // attempt here would otherwise fail, which is what makes this discriminate.
    const transformed = transformPlayerAttackPlan(branchedPlan(0), {
      guaranteedAccuracy: true,
      guaranteedMaximum: false,
    });

    expect(transformed.branchSelection?.attempts[0].chance).toBe(1);
    expect(transformed.hits.map((planned) => planned.accuracy.kind)).toEqual([
      'whenDamagePositive',
      'whenDamagePositive',
    ]);

    const resolved = resolvePlayerAttack(transformed, () => 0.99);

    expect(resolved.selectedBranch).toEqual({ kind: 'landed', index: 0, total: 10 });
    expect(resolved.hits.map((resolvedHit) => resolvedHit.rolledDamage)).toEqual([5, 5]);
  });

  it('lands every counted attempt on a guaranteed swing', () => {
    // /w/Crimson_kisten: on a guaranteed hit Brutal Swing "will act as if all four rolls were successful".
    const counted = branchedPlan(0);
    const transformed = transformPlayerAttackPlan(
      { ...counted, branchSelection: { ...counted.branchSelection!, selection: 'accurateCount' } },
      { guaranteedAccuracy: true, guaranteedMaximum: false },
    );

    expect(transformed.branchSelection?.attempts.map((attempt) => attempt.chance)).toEqual([1, 1]);
  });

  it('leaves the selection rolling when accuracy is not guaranteed', () => {
    const resolved = resolvePlayerAttack(branchedPlan(0), () => 0.99);

    expect(resolved.selectedBranch).toEqual({ kind: 'allMiss', outcome: 0 });
    expect(resolved.hits.map((resolvedHit) => resolvedHit.rolledDamage)).toEqual([0, 0]);
  });

  it('raises a landed swing to the encounter minimum but leaves an all-miss swing alone', () => {
    const withMinimum = transformPlayerAttackPlan(branchedPlan(1), {
      guaranteedAccuracy: false,
      guaranteedMaximum: false,
      minimumDamage: () => 4,
    });

    expect(resolvePlayerAttack(withMinimum, () => 0).hits.map((h) => h.rolledDamage)).toEqual([5, 5]);

    const missed = transformPlayerAttackPlan(branchedPlan(0), {
      guaranteedAccuracy: false,
      guaranteedMaximum: false,
      minimumDamage: () => 4,
    });
    const resolved = resolvePlayerAttack(missed, () => 0.99);

    expect(resolved.selectedBranch).toEqual({ kind: 'allMiss', outcome: 0 });
    expect(resolved.hits.map((h) => h.rolledDamage)).toEqual([0, 0]);
    expect(resolved.hits.map((h) => h.accuracySucceeded)).toEqual([false, false]);
  });

  it('pins guaranteed maximum to the guaranteed branch, not to a mix of branches', () => {
    // Burning barrage's real shape: the later branch gives its FIRST splat a bigger share than
    // branch 0 does (1/2 vs 1/4), so a splat can only take an impossible maximum from a branch
    // that guaranteed accuracy has already made unreachable.
    const splat = (branchZero: BranchSplitSpec, branchOne: BranchSplitSpec) =>
      hit({
        accuracy: { kind: 'whenDamagePositive' },
        damage: {
          kind: 'bySelectedBranch',
          branches: [branchZero, branchOne],
          allMiss: [0],
        },
      });
    const quarter: BranchSplitSpec = { fraction: { numerator: 1, denominator: 4 }, offset: 0 };
    const half: BranchSplitSpec = { fraction: { numerator: 1, denominator: 2 }, offset: 0 };
    const flatTwo: BranchSplitSpec = { fraction: { numerator: 0, denominator: 1 }, offset: 2 };
    const attack: ReadyPlayerAttackPlan = {
      ...plan([splat(quarter, half), splat(half, flatTwo)]),
      branchSelection: {
        attempts: [
          { chance: 0.5, total: { minimumInclusive: 8, maximumInclusive: 8 } },
          { chance: 0.5, total: { minimumInclusive: 8, maximumInclusive: 8 } },
        ],
        allMissWeights: [1],
      },
    };

    const guaranteed = transformPlayerAttackPlan(attack, { guaranteedAccuracy: true, guaranteedMaximum: true });
    const resolved = resolvePlayerAttack(guaranteed, () => 0.99);

    // Branch 0 on a total of 8 is 2-4. Branch 1's 4-2 is unreachable once attempt 0 is
    // guaranteed, so the first splat must not borrow its 4.
    expect(resolved.hits.map((h) => h.rolledDamage)).toEqual([2, 4]);
  });
});

describe('transformPlayerAttackPlan', () => {
  it("starts a plain uniform roll at a damage roll's minimum, where a minimum hit lifts the low rolls to it", () => {
    const attack = plan([
      hit({ accuracy: { kind: 'guaranteed' }, damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 40 } }),
      // Magic's floor of 1 stays around the raised roll.
      hit({
        accuracy: { kind: 'guaranteed' },
        damage: {
          kind: 'minimum',
          base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 40 },
          minimumDamage: 1,
        },
      }),
    ]);
    const minimum = (maximum: number) => Math.floor((maximum * 65) / 100);
    const rolled = transformPlayerAttackPlan(attack, {
      guaranteedAccuracy: false,
      guaranteedMaximum: false,
      damageRoll: { minimumPercent: 65, rolls: 1 },
    });
    const lifted = transformPlayerAttackPlan(attack, {
      guaranteedAccuracy: false,
      guaranteedMaximum: false,
      minimumDamage: minimum,
    });

    expect(rolled.hits[0].damage).toEqual({ kind: 'uniform', minimumInclusive: 26, maximumInclusive: 40 });
    expect(rolled.hits[1].damage).toEqual({
      kind: 'minimum',
      base: { kind: 'uniform', minimumInclusive: 26, maximumInclusive: 40 },
      minimumDamage: 1,
    });
    // Halfway up the roll: 26 + 7 from the minimum, where the lifted roll gives max(26, 20).
    expect(resolvePlayerAttack(rolled, () => 0.5).hits[0].rolledDamage).toBe(33);
    expect(resolvePlayerAttack(lifted, () => 0.5).hits[0].rolledDamage).toBe(26);
    expect(projectPlayerAttack(rolled).hits[0].expectedRolledDamage).toBeCloseTo(33, 10);
    expect(projectPlayerAttack(lifted).hits[0].expectedRolledDamage).toBeCloseTo((26 * 27 + (27 + 40) * 7) / 41, 10);
  });

  it("keeps the highest of a damage roll's rolls, each from its minimum to the max", () => {
    const attack = plan([
      hit({ accuracy: { kind: 'guaranteed' }, damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 40 } }),
      hit({
        accuracy: { kind: 'guaranteed' },
        damage: {
          kind: 'minimum',
          base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 40 },
          minimumDamage: 1,
        },
      }),
    ]);
    const rolled = transformPlayerAttackPlan(attack, {
      guaranteedAccuracy: false,
      guaranteedMaximum: false,
      damageRoll: { minimumPercent: 65, rolls: 2 },
    });
    // 26 to 40, 15 values: the highest of two is the i-th (from 0) with weight (i + 1)² − i².
    const outcomes = Array.from({ length: 15 }, (_, i) => ({ damage: 26 + i, weight: 2 * i + 1 }));
    expect(rolled.hits[0].damage).toEqual({ kind: 'weighted', outcomes });
    expect(rolled.hits[1].damage).toEqual({ kind: 'minimum', base: { kind: 'weighted', outcomes }, minimumDamage: 1 });
    // Halfway through the draw: the highest of two is at most 36 with chance 11² / 15² > 0.5, where one roll gives 33.
    expect(resolvePlayerAttack(rolled, () => 0.5).hits[0].rolledDamage).toBe(36);
    expect(resolvePlayerAttack(rolled, () => 0).hits[0].rolledDamage).toBe(26);
    expect(resolvePlayerAttack(rolled, () => 0.999_999).hits[0].rolledDamage).toBe(40);
    // 26 + Σ i (2i + 1) / 225 for i 0 to 14.
    expect(projectPlayerAttack(rolled).hits[0].expectedRolledDamage).toBeCloseTo(26 + 2135 / 225, 10);
  });

  it('takes a damage roll as a minimum hit on any roll it cannot start', () => {
    const attack = plan([
      hit({
        accuracy: { kind: 'guaranteed' },
        damage: {
          kind: 'floorScale',
          ratio: { numerator: 7, denominator: 6 },
          base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 41 },
        },
      }),
    ]);
    const transformed = transformPlayerAttackPlan(attack, {
      guaranteedAccuracy: false,
      guaranteedMaximum: false,
      // floor(41 × 7 / 6) = 47, so 96% is 45, with one roll however many it names.
      damageRoll: { minimumPercent: 96, rolls: 2 },
    });

    expect(resolvePlayerAttack(transformed, () => 0).hits[0].rolledDamage).toBe(45);
  });

  it('applies each per-hit minimum outside the existing floored damage stages for resolve and project', () => {
    const attack = plan([
      hit({
        accuracy: { kind: 'guaranteed' },
        damage: {
          kind: 'floorScale',
          ratio: { numerator: 7, denominator: 6 },
          base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 41 },
        },
      }),
    ]);
    const minimumDamage = vi.fn((maximum: number) => maximum - 2);

    const transformed = transformPlayerAttackPlan(attack, {
      guaranteedAccuracy: false,
      guaranteedMaximum: false,
      minimumDamage,
    });
    const resolved = resolvePlayerAttack(transformed, () => 0);
    const projected = projectPlayerAttack(transformed);

    expect(minimumDamage).toHaveBeenCalledWith(47);
    expect(resolved.hits[0].rolledDamage).toBe(45);
    expect(projected.hits[0].maximumRolledDamage).toBe(47);
    expect(projected.hits[0].expectedRolledDamage).toBeCloseTo(45.07, 2);
  });

  it('guarantees every reachable hitsplat maximum before resolve and project', () => {
    const attack = plan([
      hit({
        accuracy: { kind: 'roll', chance: 0 },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 5 },
      }),
      hit({
        gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 },
        accuracy: { kind: 'roll', chance: 0 },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 3 },
      }),
    ]);
    const random = vi.fn(() => 0.5);

    const transformed = transformPlayerAttackPlan(attack, { guaranteedAccuracy: false, guaranteedMaximum: true });
    const resolved = resolvePlayerAttack(transformed, random);
    const projected = projectPlayerAttack(transformed);

    expect(resolved.hits.map((resolvedHit) => resolvedHit.rolledDamage)).toEqual([5, 3]);
    expect(projected.hits.map((projectedHit) => projectedHit.expectedRolledDamage)).toEqual([5, 3]);
    expect(random).not.toHaveBeenCalled();
  });

  it('guarantees accuracy without pinning damage to the maximum', () => {
    const attack = plan([
      hit({
        accuracy: { kind: 'roll', chance: 0.1 },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 10 },
      }),
      hit({
        gate: { kind: 'ifPriorAccurate', priorHitIndex: 0 },
        accuracy: { kind: 'rollUnlessAnyPriorAccurate', chance: 0.1, priorHitIndices: [0] },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 6 },
      }),
    ]);

    const projected = projectPlayerAttack(
      transformPlayerAttackPlan(attack, { guaranteedAccuracy: true, guaranteedMaximum: false }),
    );

    for (const projectedHit of projected.hits) {
      expect(projectedHit.accuracyProbability).toBeCloseTo(1, 10);
    }
    expect(projected.hits[0].expectedRolledDamage).toBeCloseTo(5, 10);
    expect(projected.hits[1].expectedRolledDamage).toBeCloseTo(3, 10);
  });
});

describe('scalePlayerAttackMaximum', () => {
  const TWO_THIRDS = { numerator: 2, denominator: 3 };

  it('rolls uniformly up to the lowered max hit rather than scaling a full roll', () => {
    const scaled = scalePlayerAttackMaximum(plan([hit()]), TWO_THIRDS);

    expect(scaled.hits[0].damage).toEqual({ kind: 'uniform', minimumInclusive: 0, maximumInclusive: 6 });
    expect(projectPlayerAttack(scaled).hits[0].maximumRolledDamage).toBe(6);
  });

  it('lowers a fixed maximum and the roll under a minimum, keeping the minimum', () => {
    const scaled = scalePlayerAttackMaximum(
      plan([
        hit({ damage: { kind: 'fixed', damage: 40 } }),
        hit({
          damage: {
            kind: 'minimum',
            base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 27 },
            minimumDamage: 3,
          },
        }),
      ]),
      TWO_THIRDS,
    );

    expect(scaled.hits.map((planned) => planned.damage)).toEqual([
      { kind: 'fixed', damage: 26 },
      { kind: 'minimum', base: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 18 }, minimumDamage: 3 },
    ]);
  });

  it('refuses a roll that carries no max hit to lower', () => {
    expect(() =>
      scalePlayerAttackMaximum(
        plan([hit({ damage: { kind: 'weighted', outcomes: [{ damage: 5, weight: 1 }] } })]),
        TWO_THIRDS,
      ),
    ).toThrow(RangeError);
  });
});

describe('transformPlayerAttackPlan with a guaranteed maximum and a bolt effect', () => {
  const MAXIMUM = { guaranteedAccuracy: false, guaranteedMaximum: true } as const;

  it("lands Evoke's forced diamond effect at its own maximum on a low draw", () => {
    const evoke = plan([
      hit({
        accuracy: { kind: 'roll', chance: 0.5 },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 50 },
        proc: {
          kind: 'uniformDamage',
          chance: 0.2,
          minimumInclusive: 0,
          maximumInclusive: 63,
          guaranteedOnAccurateHit: true,
        },
      }),
    ]);
    const transformed = transformPlayerAttackPlan(evoke, MAXIMUM);

    expect(resolvePlayerAttack(transformed, () => 0.99).hits[0]).toMatchObject({
      procActivated: true,
      rolledDamage: 63,
    });
    expect(resolvePlayerAttack(transformed, () => 0).hits[0]).toMatchObject({ procActivated: true, rolledDamage: 63 });
    const projected = projectPlayerAttack(transformed).hits[0];
    expect(projected).toMatchObject({ accuracyProbability: 1, maximumRolledDamage: 63 });
    expect(projected.expectedRolledDamage).toBeCloseTo(63);
  });

  it("keeps a hit without its effect at the hit's own maximum, not the effect's", () => {
    const ruby = plan([
      hit({
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 50 },
        proc: { kind: 'fixedDamage', chance: 0.1, damage: 110, selfDamageRatio: { numerator: 1, denominator: 10 } },
      }),
    ]);
    const transformed = transformPlayerAttackPlan(ruby, MAXIMUM);

    expect(resolvePlayerAttack(transformed, () => 0.5).hits[0]).toMatchObject({ rolledDamage: 50 });
    expect(resolvePlayerAttack(transformed, () => 0).hits[0]).toMatchObject({
      procActivated: true,
      rolledDamage: 110,
      procSelfDamageRatio: { numerator: 1, denominator: 10 },
    });
    expect(projectPlayerAttack(transformed).hits[0].expectedRolledDamage).toBeCloseTo(0.1 * 110 + 0.9 * 50);
  });
});

describe('transformPlayerAttackPlan minimum damage with hit effects', () => {
  // Bloodied Blows' shape: a minimum of 98% of the max hit.
  const minimumDamage = (maximum: number) => Math.floor(maximum * 0.98);
  const withMinimum = (planned: PlannedHit) =>
    transformPlayerAttackPlan(plan([planned]), { guaranteedAccuracy: false, guaranteedMaximum: false, minimumDamage });
  const sequence = (...values: number[]) => {
    const random = vi.fn<() => number>();
    for (const value of values) random.mockReturnValueOnce(value);
    return random;
  };

  it("floors an accurate-hit bonus's plain roll from its own max and its boosted roll from the boosted max", () => {
    // The Sanguinesti staff at 99 Magic: 0-33, +8 on one accurate cast in five.
    const leech = withMinimum(
      hit({
        accuracy: { kind: 'guaranteed' },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 33 },
        accurateHitBonus: { chance: 0.2, damage: 8 },
      }),
    );

    // Damage roll, then the bonus roll: a plain hit is 32-33, a boosted one 40-41.
    expect(resolvePlayerAttack(leech, sequence(0, 0.5)).hits[0].rolledDamage).toBe(32);
    expect(resolvePlayerAttack(leech, sequence(0.999, 0.5)).hits[0].rolledDamage).toBe(33);
    expect(resolvePlayerAttack(leech, sequence(0, 0)).hits[0].rolledDamage).toBe(40);
    expect(resolvePlayerAttack(leech, sequence(0.999, 0)).hits[0].rolledDamage).toBe(41);

    const projected = projectPlayerAttack(leech).hits[0];
    expect(projected.maximumRolledDamage).toBe(41);
    expect(projected.expectedRolledDamage).toBeCloseTo(0.8 * ((32 * 33 + 33) / 34) + 0.2 * ((40 * 33 + 41) / 34), 10);
    expect(projected.procProbability).toBeCloseTo(0.2, 10);
  });

  it('floors an accurate-hit bonus after it is decided, from the unfloored roll', () => {
    // A 50% minimum: 16 of the plain 33, 20 of the boosted 41.
    const leech = transformPlayerAttackPlan(
      plan([
        hit({
          accuracy: { kind: 'guaranteed' },
          damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 33 },
          accurateHitBonus: { chance: 0.2, damage: 8 },
        }),
      ]),
      { guaranteedAccuracy: false, guaranteedMaximum: false, minimumDamage: (maximum) => Math.floor(maximum / 2) },
    );

    // A roll of 0 (then the bonus roll): 16 plain, and 0 + 8 floored to 20 boosted, not 16 + 8.
    expect(resolvePlayerAttack(leech, sequence(0, 0.5)).hits[0].rolledDamage).toBe(16);
    expect(resolvePlayerAttack(leech, sequence(0, 0)).hits[0].rolledDamage).toBe(20);
    // A roll of 14: 16 plain, 22 boosted.
    expect(resolvePlayerAttack(leech, sequence(14.5 / 34, 0)).hits[0].rolledDamage).toBe(22);

    const rolls = Array.from({ length: 34 }, (_, roll) => roll);
    const expected = rolls.reduce((total, roll) => total + 0.8 * Math.max(16, roll) + 0.2 * Math.max(20, roll + 8), 0);
    expect(projectPlayerAttack(leech).hits[0].expectedRolledDamage).toBeCloseTo(expected / 34, 10);
  });

  it("floors a bolt effect's damage from its own max and leaves the plain roll under its own", () => {
    // A diamond bolt's shape: 0-32, or 0-37 on the effect's 10%, rolled before accuracy.
    const bolt = withMinimum(
      hit({
        accuracy: { kind: 'guaranteed' },
        damage: { kind: 'uniform', minimumInclusive: 0, maximumInclusive: 32 },
        proc: { kind: 'uniformDamage', chance: 0.1, minimumInclusive: 0, maximumInclusive: 37 },
      }),
    );

    // The effect roll, then the damage roll.
    expect(resolvePlayerAttack(bolt, sequence(0.5, 0.999)).hits[0].rolledDamage).toBe(32);
    expect(resolvePlayerAttack(bolt, sequence(0.5, 0)).hits[0].rolledDamage).toBe(31);
    expect(resolvePlayerAttack(bolt, sequence(0, 0)).hits[0].rolledDamage).toBe(36);

    const projected = projectPlayerAttack(bolt).hits[0];
    expect(projected.maximumRolledDamage).toBe(37);
    expect(projected.expectedRolledDamage).toBeCloseTo(0.9 * ((31 * 32 + 32) / 33) + 0.1 * ((36 * 37 + 37) / 38), 10);
  });
});
