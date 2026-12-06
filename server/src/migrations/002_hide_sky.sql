-- The owner may hide their window's time of day: the others then see a neutral window. The offset is still kept
-- (coarse), for seating people with similar hours together.
ALTER TABLE seats ADD COLUMN hide_sky INTEGER NOT NULL DEFAULT 0;
