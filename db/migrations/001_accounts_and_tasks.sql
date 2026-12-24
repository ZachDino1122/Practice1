CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  password_hash text NOT NULL,
  font text NOT NULL DEFAULT 'segoe',
  text_size smallint NOT NULL DEFAULT 16,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Names are unique whatever their capitals.
CREATE UNIQUE INDEX users_name_key ON users (lower(name));

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);

CREATE TABLE tasks (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  position bigint GENERATED ALWAYS AS IDENTITY,
  title text NOT NULL,
  notes text NOT NULL DEFAULT '',
  deadline date NOT NULL,
  priority smallint NOT NULL DEFAULT 1 CHECK (priority BETWEEN 0 AND 2),
  repeat text NOT NULL DEFAULT 'none',
  repeat_from date NOT NULL,
  done boolean NOT NULL DEFAULT false,
  next_id uuid
);
CREATE INDEX tasks_user_id_idx ON tasks (user_id);

-- Counts recent login and sign-up attempts, to slow down password guessing.
CREATE TABLE attempts (
  key text PRIMARY KEY,
  count integer NOT NULL,
  reset_at timestamptz NOT NULL
);
