-- Produit par scripts/postgres-schema.mjs ; ne pas modifier à la main.
CREATE TABLE organization_openings (organization_id text PRIMARY KEY NOT NULL, revision bigint NOT NULL CHECK ((revision BETWEEN 1 AND 9007199254740991)), listed bigint NOT NULL CHECK ((listed IN (0, 1))), open_entry bigint NOT NULL CHECK (((open_entry IN (0, 1)) AND (open_entry <= listed))), changed_by text NOT NULL, changed_at bigint NOT NULL CHECK ((changed_at >= 0)));
CREATE TABLE organization_join_requests (organization_id text NOT NULL, user_id text NOT NULL, pending bigint NOT NULL CHECK (((pending IN (0, 1)) AND (((pending = 0) OR (requested_at IS NOT NULL))))), barred bigint NOT NULL CHECK ((barred IN (0, 1))), requested_at bigint CHECK ((requested_at >= 0)), PRIMARY KEY (organization_id, user_id));
CREATE TABLE notification_refusals (user_id text NOT NULL, kind text NOT NULL CHECK ((kind IN ('mention', 'thread-reply', 'board-comment', 'board-entered', 'invitation-used', 'facilitator'))), PRIMARY KEY (user_id, kind));
CREATE TABLE account_notices (ordinal bigint DEFAULT cv_next_id('account_notices', 'ordinal', true) PRIMARY KEY, id text NOT NULL UNIQUE, comment_anchor bigint NOT NULL, recipient_id text NOT NULL, board_id text NOT NULL, kind text NOT NULL CHECK ((kind IN ('board-entered', 'invitation-used', 'facilitator'))), author_id text NOT NULL, created_at text NOT NULL, read bigint NOT NULL DEFAULT 0 CHECK ((read IN (0, 1))), UNIQUE (recipient_id, board_id, kind, author_id));
CREATE OR REPLACE TRIGGER cv_counted AFTER INSERT ON account_notices FOR EACH ROW EXECUTE FUNCTION cv_counted('ordinal');
ALTER TABLE organization_openings ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE organization_openings ADD FOREIGN KEY (changed_by) REFERENCES users (id);
ALTER TABLE organization_join_requests ADD FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE;
ALTER TABLE organization_join_requests ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE notification_refusals ADD FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE account_notices ADD FOREIGN KEY (author_id) REFERENCES users (id) ON DELETE CASCADE;
ALTER TABLE account_notices ADD FOREIGN KEY (board_id, recipient_id) REFERENCES board_members (board_id, user_id) ON DELETE CASCADE;
