// Each caller supplies a static SELECT with one total per authorized participant.
export function quizRankingFromTotals(totalsSql) {
  return `WITH totals AS (${totalsSql}), ranked AS (
    SELECT participantKey, points, RANK() OVER (ORDER BY points DESC) AS rank,
      ROW_NUMBER() OVER (ORDER BY points DESC, pseudonym) AS position
    FROM totals
  )`;
}
