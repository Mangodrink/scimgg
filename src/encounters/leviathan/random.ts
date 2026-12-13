/** The index drawn from `weights`, each as likely as its weight, with one draw from `random`. */
export function drawWeighted(weights: readonly number[], random: () => number): number {
  let roll = random() * weights.reduce((sum, weight) => sum + weight, 0);
  let index = 0;
  while (index < weights.length - 1 && roll >= weights[index]) {
    roll -= weights[index];
    index += 1;
  }
  return index;
}
