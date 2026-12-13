CREATE TABLE users (
  id TEXT PRIMARY KEY NOT NULL,
  username TEXT NOT NULL UNIQUE,
  salt TEXT NOT NULL,
  password_hash TEXT NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires);

CREATE TABLE auth_attempts (
  key TEXT PRIMARY KEY NOT NULL,
  expires INTEGER NOT NULL,
  attempts INTEGER NOT NULL
);
CREATE INDEX attempt_expiry ON auth_attempts(expires);
