import { quizRankingFromTotals } from './quiz-ranking.mjs';

const bundles = 'board_presentation_quiz_guest_ballot_bundles';
const legacy = 'board_presentation_quiz_guest_ballot_speed';
const ballots = 'board_activity_guest_responses';
const rounds = 'board_presentation_quiz_rounds';
const cohorts = 'board_presentation_quiz_guest_cohorts';
const grants = 'board_activity_audiences';
const runs = 'board_presentation_quizzes';
const enrollments = 'board_presentation_quiz_guest_enrollments';
const path = activity => `'$."' || ${activity} || '"'`;
const proofValue = (payload, activity) => `jsonb_extract(${payload}, ${path(activity)})`;
const version = proof => `json_extract(${proof}, '$[0]')`;
const points = proof => `json_extract(${proof}, '$[1]')`;
const versionIsInteger = proof => `json_type(${proof}, '$[0]') = 'integer'`;
const pointsValid = proof => `(json_type(${proof}, '$[1]') = 'integer'
  AND (${points(proof)} = 0 OR ${points(proof)} BETWEEN 500 AND 1000))`;
const validProof = (proof, ballotVersion) => `(${versionIsInteger(proof)}
  AND ${version(proof)} = ${ballotVersion} AND ${pointsValid(proof)})`;

// The legacy ballot FK cannot address entries inside a document. These checks and the
// ballot trigger preserve the same relationship even while an older binary is writing.
function bundleGuard(event, keyGuard = '0', changed = '1') {
  return `CREATE TRIGGER IF NOT EXISTS ${bundles}_${event.toLowerCase()} BEFORE ${event} ON ${bundles}
  WHEN ${keyGuard}
    OR NOT EXISTS (SELECT 1 FROM ${cohorts} AS cohort JOIN ${runs} AS run
      ON run.board_id = cohort.board_id AND run.id = cohort.run_id
      WHERE cohort.board_id = NEW.board_id AND cohort.run_id = NEW.run_id
        AND cohort.publication_key IS NULL AND run.status <> 'abandoned')
    OR (SELECT count(*) <= 20 AND count(*) = count(DISTINCT key) FROM jsonb_each(NEW.payload)) IS NOT TRUE
    OR EXISTS (SELECT 1 FROM jsonb_each(NEW.payload) AS proof WHERE (${changed}) AND (
      proof.type <> 'array' OR json_array_length(proof.value) <> 2
      OR (length(proof.key) BETWEEN 1 AND 128 AND substr(proof.key, 1, 1) GLOB '[A-Za-z0-9]'
        AND proof.key NOT GLOB '*[^A-Za-z0-9_.:-]*') IS NOT TRUE
      OR (json_type(proof.value, '$[0]') = 'integer' AND ${version('proof.value')} > 0) IS NOT TRUE
      OR ${pointsValid('proof.value')} IS NOT TRUE
      OR NOT EXISTS (SELECT 1 FROM ${ballots} AS ballot JOIN ${rounds} AS round
        ON round.board_id = ballot.board_id AND round.activity_id = ballot.activity_id
        WHERE ballot.board_id = NEW.board_id AND ballot.activity_id = proof.key AND ballot.participant_id = NEW.participant_id
          AND round.run_id = NEW.run_id AND round.speed_bonus = 1 AND ballot.version >= ${version('proof.value')})
    )) BEGIN SELECT RAISE(ABORT, 'Invalid guest quiz proof bundle'); END;`;
}

const affected = `board_id = OLD.board_id AND participant_id = OLD.participant_id
      AND json_type(payload, ${path('OLD.activity_id')}) IS NOT NULL`;
const schema = `CREATE TABLE IF NOT EXISTS ${bundles} (
    board_id TEXT NOT NULL,
    run_id TEXT NOT NULL,
    participant_id TEXT NOT NULL,
    payload BLOB NOT NULL CHECK (length(payload) <= 4096 AND json_valid(payload, 8) AND json_type(payload) = 'object'),
    PRIMARY KEY (board_id, run_id, participant_id),
    FOREIGN KEY (board_id, run_id, participant_id)
      REFERENCES ${enrollments}(board_id, run_id, participant_id) ON DELETE CASCADE
  ) STRICT, WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS ${bundles}_ballot_lookup ON ${bundles}(board_id, participant_id);
  ${bundleGuard('INSERT')}
  ${bundleGuard('UPDATE', 'NEW.board_id <> OLD.board_id OR NEW.run_id <> OLD.run_id OR NEW.participant_id <> OLD.participant_id',
    `proof.value IS NOT ${proofValue('OLD.payload', 'proof.key')}`)}
  CREATE TRIGGER IF NOT EXISTS ${bundles}_ballot_deleted AFTER DELETE ON ${ballots}
  BEGIN
    UPDATE ${bundles} SET payload = jsonb_remove(payload, ${path('OLD.activity_id')}) WHERE ${affected};
    DELETE FROM ${bundles} WHERE board_id = OLD.board_id AND participant_id = OLD.participant_id AND payload = jsonb_object();
  END;
  CREATE TRIGGER IF NOT EXISTS ${bundles}_ballot_moved
  BEFORE UPDATE OF board_id, activity_id, participant_id ON ${ballots}
  WHEN (NEW.board_id <> OLD.board_id OR NEW.activity_id <> OLD.activity_id OR NEW.participant_id <> OLD.participant_id)
    AND EXISTS (SELECT 1 FROM ${bundles} WHERE ${affected})
  BEGIN SELECT RAISE(ABORT, 'Guest quiz proof bundle references this ballot'); END;
  CREATE TRIGGER IF NOT EXISTS ${bundles}_sealed AFTER UPDATE OF publication_key ON ${cohorts}
  WHEN OLD.publication_key IS NULL AND NEW.publication_key IS NOT NULL
  BEGIN DELETE FROM ${bundles} WHERE board_id = NEW.board_id AND run_id = NEW.run_id; END;
  CREATE TRIGGER IF NOT EXISTS ${bundles}_abandoned AFTER UPDATE OF status ON ${runs} WHEN NEW.status = 'abandoned'
  BEGIN DELETE FROM ${bundles} WHERE board_id = NEW.board_id AND run_id = NEW.id; END;
  CREATE TRIGGER IF NOT EXISTS ${bundles}_grant_retired BEFORE DELETE ON ${grants}
  BEGIN DELETE FROM ${bundles} WHERE board_id = OLD.board_id
    AND run_id = (SELECT run_id FROM ${cohorts} WHERE grant_id = OLD.id AND board_id = OLD.board_id); END;
  CREATE TRIGGER IF NOT EXISTS ${bundles}_cohort_retired BEFORE DELETE ON ${cohorts}
  BEGIN DELETE FROM ${bundles} WHERE board_id = OLD.board_id AND run_id = OLD.run_id; END;`;

export function initializeGuestQuizProofBundles(db) {
  if (!db.isTransaction) throw new Error('Guest quiz proof bundle migration requires a transaction.');
  db.exec(schema);
  if (!db.prepare(`SELECT 1 FROM ${legacy} LIMIT 1`).get()) return;

  const existingProof = proofValue('bundle.payload', 'old.activity_id');
  const ingress = `FROM ${legacy} AS old LEFT JOIN ${bundles} AS bundle USING (board_id, run_id, participant_id)`;
  if (db.prepare(`SELECT 1 ${ingress} WHERE ${version(existingProof)} = old.version
      AND ${points(existingProof)} IS NOT old.points LIMIT 1`).get()) {
    throw new Error('Conflicting proof for the same guest quiz ballot version.');
  }
  db.exec(`INSERT INTO ${bundles}(board_id, run_id, participant_id, payload)
    SELECT old.board_id, old.run_id, old.participant_id, jsonb_group_object(old.activity_id, jsonb_array(old.version, old.points))
    ${ingress} WHERE ${version(existingProof)} IS NULL OR ${version(existingProof)} < old.version
    GROUP BY old.board_id, old.run_id, old.participant_id
    ON CONFLICT(board_id, run_id, participant_id) DO UPDATE SET payload = jsonb_patch(${bundles}.payload, excluded.payload);
    DELETE FROM ${legacy};`);
}

export function prepareGuestQuizProofBundles(db, guestBallots, enrolledGuestBallots) {
  const joined = `${enrolledGuestBallots}
    LEFT JOIN ${bundles} AS bundle ON round.speed_bonus = 1 AND bundle.board_id = round.board_id AND bundle.run_id = round.run_id
      AND bundle.participant_id = ballot.participant_id
    WHERE round.board_id = ? AND round.run_id = ?`;
  const proof = proofValue('bundle.payload', 'round.activity_id');
  // Use the authoritative ballot version even when the answer earns no points.
  // Join the current enrollments after grouping, before checking for missing proof.
  const totals = `WITH scope AS (SELECT ? AS board_id, ? AS run_id),
  expanded AS MATERIALIZED (
    SELECT bundle.participant_id, entry.key AS activity_id, ${version('entry.value')} AS version,
      ${points('entry.value')} AS points
    FROM ${bundles} AS bundle CROSS JOIN jsonb_each(bundle.payload) AS entry
    WHERE bundle.board_id = (SELECT board_id FROM scope) AND bundle.run_id = (SELECT run_id FROM scope)
      AND ${versionIsInteger('entry.value')} AND ${pointsValid('entry.value')}
  ), checked AS MATERIALIZED (
    SELECT ballot.participant_id, SUM(CASE WHEN json_extract(ballot.value, '$') = question.correct_option THEN
      CASE WHEN round.speed_bonus = 1 THEN expanded.points ELSE 1000 END ELSE 0 END) AS points,
      SUM(CASE WHEN round.speed_bonus = 0 OR expanded.version IS NOT NULL THEN 0 ELSE 1 END) AS missing
    ${guestBallots}
    LEFT JOIN expanded ON round.speed_bonus = 1 AND expanded.activity_id = round.activity_id
      AND expanded.participant_id = ballot.participant_id AND expanded.version = ballot.version
    WHERE round.board_id = (SELECT board_id FROM scope) AND round.run_id = (SELECT run_id FROM scope)
    GROUP BY ballot.participant_id
  ), authorized AS MATERIALIZED (
    SELECT en.pseudonym, checked.points, checked.missing FROM checked
    JOIN ${enrollments} AS en ON en.participant_id = checked.participant_id
    WHERE en.board_id = (SELECT board_id FROM scope) AND en.run_id = (SELECT run_id FROM scope)
  ) SELECT pseudonym AS participantKey, pseudonym, points FROM authorized
    WHERE NOT EXISTS (SELECT 1 FROM authorized WHERE missing <> 0)`;
  const freeze = db.prepare(`${quizRankingFromTotals(totals)}
    INSERT INTO board_presentation_quiz_guest_scores (board_id, run_id, pseudonym, position, rank, points)
    SELECT ?, ?, participantKey, position, rank, points FROM ranked`);
  const missing = db.prepare(`SELECT 1 ${joined} AND round.speed_bonus = 1
    AND ${validProof(proof, 'ballot.version')} IS NOT TRUE LIMIT 1`);
  const write = db.prepare(`INSERT INTO ${bundles}(board_id, run_id, participant_id, payload)
    SELECT board_id, run_id, ?, jsonb_object(activity_id, jsonb_array(CAST(? AS INTEGER), CAST(? AS INTEGER)))
    FROM ${rounds} WHERE board_id = ? AND activity_id = ? AND speed_bonus = 1
    ON CONFLICT(board_id, run_id, participant_id) DO UPDATE SET payload = jsonb_patch(${bundles}.payload, excluded.payload)`);
  return { freeze, missing, write(participant, version, points, board, activity) {
    if (!Number.isSafeInteger(version) || !Number.isSafeInteger(points)) throw new Error('Invalid guest quiz proof values.');
    return write.run(participant, version, points, board, activity);
  } };
}
