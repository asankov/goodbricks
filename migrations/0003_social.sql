ALTER TABLE users ADD COLUMN public_sets INTEGER NOT NULL DEFAULT 0;

CREATE TABLE friendships (
  sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted INTEGER NOT NULL DEFAULT 0,
  CHECK (sender <> recipient),
  PRIMARY KEY (sender, recipient)
);
CREATE UNIQUE INDEX one_friendship ON friendships(min(sender, recipient), max(sender, recipient));
CREATE INDEX incoming_requests ON friendships(recipient);

-- Keep a single completion per finished set. Note edits must not bump the feed.
CREATE TABLE completions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product TEXT NOT NULL,
  title TEXT NOT NULL,
  theme TEXT NOT NULL,
  pieces INTEGER NOT NULL,
  image TEXT NOT NULL,
  finished INTEGER NOT NULL DEFAULT (unixepoch()),
  UNIQUE (user_id, product)
);

CREATE VIEW finished_sets AS
SELECT u.id AS user_id, b.value ->> '$.productNumber' AS product,
  b.value ->> '$.title' AS title, b.value ->> '$.theme' AS theme,
  b.value ->> '$.pieceCount' AS pieces, b.value ->> '$.imageUrl' AS image,
  b.value ->> '$.updatedAt' AS updated
FROM users u JOIN collections c ON c.owner = 'user:' || u.id,
  json_each(c.data, '$.builds') b
WHERE b.value ->> '$.status' = 'done';

INSERT INTO completions(user_id, product, title, theme, pieces, image, finished)
SELECT user_id, product, title, theme, pieces, image, coalesce(unixepoch(updated), unixepoch())
FROM finished_sets ORDER BY updated;

CREATE TRIGGER initial_completions AFTER INSERT ON collections BEGIN
  INSERT INTO completions(user_id, product, title, theme, pieces, image)
  SELECT user_id, product, title, theme, pieces, image FROM finished_sets
  WHERE user_id = substr(NEW.owner, 6);
END;

CREATE TRIGGER sync_completions AFTER UPDATE OF data ON collections BEGIN
  DELETE FROM completions WHERE user_id = substr(NEW.owner, 6)
    AND product NOT IN (SELECT product FROM finished_sets WHERE user_id = substr(NEW.owner, 6));
  INSERT INTO completions(user_id, product, title, theme, pieces, image)
  SELECT user_id, product, title, theme, pieces, image FROM finished_sets
  WHERE user_id = substr(NEW.owner, 6)
  ON CONFLICT(user_id, product) DO UPDATE SET title = excluded.title,
    theme = excluded.theme, pieces = excluded.pieces, image = excluded.image;
END;

CREATE TRIGGER clear_completions AFTER DELETE ON collections BEGIN
  DELETE FROM completions WHERE user_id = substr(OLD.owner, 6);
END;
