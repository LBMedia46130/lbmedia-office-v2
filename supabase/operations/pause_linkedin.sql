-- OPERATOR ACTION, only after approval. No existing publication row is changed.
-- Does not stop OLD 2.7.0.0 workers, which ignore this flag! See README.
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT lbmedia_linkedin_private.lock_writes();
UPDATE lbmedia_linkedin_private.control SET enabled=false WHERE singleton;
COMMIT;
