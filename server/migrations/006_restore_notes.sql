-- 003 skipped the legacy notes. Leave any newer content untouched.
UPDATE notes SET content = body WHERE content IS NULL;
