-- ============================================================================
-- 1. BINGO USERS TABLE (Telegram accounts, balances, referrals, history)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bingo_users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id text UNIQUE,
  username text NOT NULL,
  unique_id text UNIQUE NOT NULL,
  referred_by text,
  referral_bonus_paid boolean NOT NULL DEFAULT false,
  referral_reward_claimed boolean NOT NULL DEFAULT false,
  games_played integer NOT NULL DEFAULT 0,
  total_bet_amount bigint NOT NULL DEFAULT 0,
  balance bigint NOT NULL DEFAULT 70,
  is_active_user boolean NOT NULL DEFAULT false,
  active_games_24h integer NOT NULL DEFAULT 0,
  recent_game_timestamps jsonb NOT NULL DEFAULT '[]'::jsonb,
  password_hash text NOT NULL DEFAULT '',
  device_id text,
  suspended boolean NOT NULL DEFAULT false,
  transactions jsonb NOT NULL DEFAULT '[]'::jsonb,
  applied_request_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bingo_users_unique_id
  ON public.bingo_users (unique_id);

CREATE INDEX IF NOT EXISTS idx_bingo_users_referred_by
  ON public.bingo_users (referred_by);

-- ============================================================================
-- 2. BINGO WALLET REQUESTS TABLE (Deposit & withdrawal requests)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bingo_wallet_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username text NOT NULL,
  request_type text NOT NULL CHECK (request_type IN ('deposit', 'withdraw')),
  amount bigint NOT NULL CHECK (amount > 0),
  note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_bingo_wallet_requests_username
  ON public.bingo_wallet_requests (username);

CREATE INDEX IF NOT EXISTS idx_bingo_wallet_requests_status
  ON public.bingo_wallet_requests (status);

-- ============================================================================
-- 3. BINGO GAMES TABLE (Completed game rounds & winners)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.bingo_games (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  game_number bigint NOT NULL,
  drawn_numbers jsonb NOT NULL DEFAULT '[]'::jsonb,
  winner_type text NOT NULL DEFAULT 'none',
  winner_card integer,
  total_pool bigint NOT NULL DEFAULT 0,
  prize bigint NOT NULL DEFAULT 0,
  house_cut bigint NOT NULL DEFAULT 0,
  winner_username text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bingo_games_game_number
  ON public.bingo_games (game_number DESC);

-- ============================================================================
-- 4. AUTO-UPDATE updated_at ON bingo_users
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_bingo_users_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bingo_users_updated_at ON public.bingo_users;
CREATE TRIGGER trg_bingo_users_updated_at
  BEFORE UPDATE ON public.bingo_users
  FOR EACH ROW
  EXECUTE FUNCTION public.set_bingo_users_updated_at();

-- ============================================================================
-- 5. ROW LEVEL SECURITY (RLS) POLICIES FOR CLIENT ACCESS
-- ============================================================================
ALTER TABLE public.bingo_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bingo_wallet_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bingo_games ENABLE ROW LEVEL SECURITY;

-- bingo_users policies
DROP POLICY IF EXISTS "Allow read bingo_users" ON public.bingo_users;
CREATE POLICY "Allow read bingo_users"
  ON public.bingo_users FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow insert bingo_users" ON public.bingo_users;
CREATE POLICY "Allow insert bingo_users"
  ON public.bingo_users FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update bingo_users" ON public.bingo_users;
CREATE POLICY "Allow update bingo_users"
  ON public.bingo_users FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow delete bingo_users" ON public.bingo_users;
CREATE POLICY "Allow delete bingo_users"
  ON public.bingo_users FOR DELETE
  TO anon, authenticated
  USING (true);

-- bingo_wallet_requests policies
DROP POLICY IF EXISTS "Allow read bingo_wallet_requests" ON public.bingo_wallet_requests;
CREATE POLICY "Allow read bingo_wallet_requests"
  ON public.bingo_wallet_requests FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow insert bingo_wallet_requests" ON public.bingo_wallet_requests;
CREATE POLICY "Allow insert bingo_wallet_requests"
  ON public.bingo_wallet_requests FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);

DROP POLICY IF EXISTS "Allow update bingo_wallet_requests" ON public.bingo_wallet_requests;
CREATE POLICY "Allow update bingo_wallet_requests"
  ON public.bingo_wallet_requests FOR UPDATE
  TO anon, authenticated
  USING (true)
  WITH CHECK (true);

-- bingo_games policies
DROP POLICY IF EXISTS "Allow read bingo_games" ON public.bingo_games;
CREATE POLICY "Allow read bingo_games"
  ON public.bingo_games FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Allow insert bingo_games" ON public.bingo_games;
CREATE POLICY "Allow insert bingo_games"
  ON public.bingo_games FOR INSERT
  TO anon, authenticated
  WITH CHECK (true);