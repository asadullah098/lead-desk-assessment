-- Preserve historical leads and their notes. Route retries to the first lead.
UPDATE leads SET submission_id = NULLIF(trim(submission_id), '')
WHERE submission_id IS NOT NULL;

UPDATE leads SET submission_id = NULL
WHERE submission_id IS NOT NULL
  AND id NOT IN (
    SELECT MIN(id) FROM leads WHERE submission_id IS NOT NULL GROUP BY submission_id
  );

-- SQLite permits multiple NULLs for clients without a submission ID.
CREATE UNIQUE INDEX leads_submission_id ON leads(submission_id);
