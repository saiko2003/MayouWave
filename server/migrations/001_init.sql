CREATE TABLE users (
  id uuid PRIMARY KEY, email text UNIQUE, password text, username text NOT NULL UNIQUE, display_name text NOT NULL,
  bio text NOT NULL DEFAULT '', color text NOT NULL DEFAULT '#9900FF', frame text NOT NULL DEFAULT 'none', avatar uuid, banner uuid,
  is_private boolean NOT NULL DEFAULT false, modules jsonb NOT NULL DEFAULT '[]', now_playing jsonb, now_at bigint, created_at bigint NOT NULL
);
CREATE TABLE identities (provider text NOT NULL, subject text NOT NULL, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (provider, subject));
CREATE TABLE sessions (token_hash text PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at bigint NOT NULL, expires_at bigint NOT NULL);
CREATE TABLE images (id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind text NOT NULL, mime text NOT NULL, data bytea NOT NULL, created_at bigint NOT NULL);
CREATE TABLE friendships (a uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, b uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, status text NOT NULL CHECK (status IN ('pending','accepted')), created_at bigint NOT NULL, PRIMARY KEY (a, b));
CREATE TABLE blocks (a uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, b uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, PRIMARY KEY (a, b));
CREATE TABLE shares (id text PRIMARY KEY, user_id uuid REFERENCES users(id) ON DELETE CASCADE, kind text NOT NULL, data jsonb NOT NULL, created_at bigint NOT NULL);
CREATE SEQUENCE sync_rev;
CREATE TABLE sync_docs (user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, kind text NOT NULL, id text NOT NULL, updated_at bigint NOT NULL, deleted boolean NOT NULL DEFAULT false, data jsonb, rev bigint NOT NULL, PRIMARY KEY (user_id, kind, id));
CREATE INDEX sync_docs_rev ON sync_docs(user_id, rev);
