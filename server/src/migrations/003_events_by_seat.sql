-- For counting a person's finished sessions today (their pastries).
CREATE INDEX events_seat_type ON events (seat_id, type, t);
