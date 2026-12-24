CREATE TABLE partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  host TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  guest TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  list TEXT NOT NULL CHECK (list IN ('builds', 'wishlist')),
  product TEXT NOT NULL,
  accepted INTEGER NOT NULL DEFAULT 0,
  UNIQUE (host, list, product),
  CHECK (host <> guest)
);
CREATE INDEX partner_inbox ON partners(guest);

CREATE TRIGGER unlink_friends AFTER DELETE ON friendships BEGIN
  DELETE FROM partners WHERE (host = OLD.sender AND guest = OLD.recipient)
    OR (host = OLD.recipient AND guest = OLD.sender);
END;

CREATE TRIGGER unlink_collection AFTER DELETE ON collections BEGIN
  DELETE FROM partners WHERE 'user:' || host = OLD.owner;
END;

-- Moving a wish preserves its item id. Simply removing a wish must never
-- attach its invitation to an independent copy already on the board.
CREATE TRIGGER sync_partners AFTER UPDATE OF data ON collections
WHEN EXISTS (SELECT 1 FROM partners WHERE host = substr(NEW.owner, 6)) BEGIN
  UPDATE partners SET list = 'builds'
    WHERE host = substr(NEW.owner, 6) AND list = 'wishlist'
    AND product IN (
      SELECT w.value ->> '$.productNumber' FROM json_each(OLD.data, '$.wishlist') w
      JOIN json_each(NEW.data, '$.builds') b ON b.value ->> '$.id' = w.value ->> '$.id'
        AND b.value ->> '$.productNumber' = w.value ->> '$.productNumber'
      WHERE NOT EXISTS (SELECT 1 FROM json_each(OLD.data, '$.builds') oldbuild
        WHERE oldbuild.value ->> '$.productNumber' = w.value ->> '$.productNumber')
    );
  DELETE FROM partners WHERE host = substr(NEW.owner, 6)
    AND NOT EXISTS (SELECT 1 FROM json_each(NEW.data, '$.' || partners.list) item
      WHERE item.value ->> '$.productNumber' = partners.product);
END;
