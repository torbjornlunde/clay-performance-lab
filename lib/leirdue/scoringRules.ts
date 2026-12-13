/** Base-course scores share one denominator; shoot-off points stay separate. */
export function maximumLeirdueWinningScore(totalTargets: number) {
  return totalTargets;
}

export function leirdueWinningScoreWithinShootOffTolerance(winningScore: number, totalTargets: number) {
  return winningScore <= maximumLeirdueWinningScore(totalTargets);
}
