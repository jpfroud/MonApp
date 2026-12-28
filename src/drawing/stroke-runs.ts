/** Coupe un tracé en suites d’au plus `limit` points ; chacune repart du dernier point de la précédente, pour que le trait reste continu. */
export function strokeRuns<Point>(path: readonly Point[], limit: number): Point[][] {
  const runs: Point[][] = [];
  for (let start = 0; start === 0 || start < path.length - 1; start += limit - 1) runs.push(path.slice(start, start + limit));
  return runs;
}
