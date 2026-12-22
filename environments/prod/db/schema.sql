CREATE TABLE players (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone TEXT NOT NULL UNIQUE,
    first_name TEXT NOT NULL,
    last_name TEXT,
    elo INTEGER NOT NULL DEFAULT 1200,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    total_matches_played INTEGER NOT NULL DEFAULT 0,
    last_contacted_at TIMESTAMPTZ,
    profile_image_url TEXT
);

-- Profilbilder (nedladdade bildbytes, t.ex. från Court22) hålls i en egen
-- tabell så att spelarlistor inte drar med sig binärdata.
CREATE TABLE player_images (
    player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    content_type TEXT NOT NULL,
    data BYTEA NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE wishlist_times (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    preferred_day INTEGER NOT NULL CHECK (preferred_day BETWEEN 0 AND 6),
    preferred_time TIME NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE unavailabilities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    reason TEXT,
    ai_parsed BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT unavailabilities_valid_range CHECK (end_date >= start_date)
);

CREATE TABLE weekly_times (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    day_of_week INTEGER CHECK (day_of_week BETWEEN 0 AND 6),
    time TIME NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    week_parity TEXT NOT NULL DEFAULT 'all',
    interval_days INTEGER,
    start_date DATE,
    CONSTRAINT weekly_times_valid_parity CHECK (week_parity IN ('all', 'odd', 'even')),
    CONSTRAINT weekly_times_valid_schedule CHECK (
        (interval_days IS NULL AND day_of_week IS NOT NULL)
        OR (interval_days IS NOT NULL AND day_of_week IS NULL)
    ),
    CONSTRAINT weekly_times_valid_interval CHECK (interval_days IS NULL OR interval_days > 0)
);

CREATE TABLE bookings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    scheduled_date DATE NOT NULL,
    scheduled_time TIME NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'confirmed', 'cancelled', 'completed')),
    host_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    host_player_id UUID REFERENCES players(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE booked_players (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'invited'
        CHECK (status IN ('invited', 'confirmed', 'declined', 'waitlist')),
    invited_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    responded_at TIMESTAMPTZ,
    response TEXT CHECK (response IN ('ja', 'nej', 'kanske')),
    invite_number INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE friends (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    friend_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    priority INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (player_id, friend_id),
    CONSTRAINT friends_not_self CHECK (player_id <> friend_id)
);

CREATE TABLE messages (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    booking_id UUID REFERENCES bookings(id) ON DELETE SET NULL,
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    direction TEXT NOT NULL CHECK (direction IN ('outgoing', 'incoming')),
    content TEXT NOT NULL,
    sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    response_received_at TIMESTAMPTZ,
    response TEXT,
    invite_round INTEGER
);

CREATE TABLE ai_response_suggestions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    incoming_message TEXT NOT NULL,
    ai_suggested_response TEXT NOT NULL,
    ai_confidence DOUBLE PRECISION NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    approved BOOLEAN,
    telegram_message_id BIGINT
);

CREATE INDEX idx_wishlist_player ON wishlist_times(player_id);
CREATE INDEX idx_unavailabilities_player ON unavailabilities(player_id);
CREATE INDEX idx_unavailabilities_dates ON unavailabilities(start_date, end_date);
CREATE INDEX idx_weekly_times_player ON weekly_times(player_id);
CREATE INDEX idx_weekly_times_active ON weekly_times(player_id) WHERE is_active = TRUE;
CREATE INDEX idx_bookings_date ON bookings(scheduled_date);
CREATE INDEX idx_bookings_status ON bookings(status);
CREATE INDEX idx_booked_players_booking ON booked_players(booking_id);
CREATE INDEX idx_booked_players_player ON booked_players(player_id);
CREATE INDEX idx_booked_players_status ON booked_players(status);
CREATE INDEX idx_friends_player ON friends(player_id);
CREATE INDEX idx_friends_friend ON friends(friend_id);
CREATE INDEX idx_messages_player ON messages(player_id);
CREATE INDEX idx_messages_booking ON messages(booking_id);
CREATE INDEX idx_messages_direction ON messages(direction);
CREATE INDEX idx_ai_suggestions_player ON ai_response_suggestions(player_id);
CREATE INDEX idx_ai_suggestions_approved ON ai_response_suggestions(approved);

-- Dynamic configuration (SMS-gateway m.m.)
CREATE TABLE app_settings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    key TEXT UNIQUE NOT NULL,
    value TEXT NOT NULL,
    description TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_app_settings_key ON app_settings(key);

CREATE TABLE cashcard_balances (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    balance DECIMAL(10, 2) NOT NULL,
    currency TEXT NOT NULL DEFAULT 'SEK',
    raw_response TEXT,
    checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE cashcard_config (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone_number TEXT NOT NULL,
    check_command TEXT NOT NULL DEFAULT 'SALDO',
    shortcode TEXT NOT NULL DEFAULT '1750',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Sports (padel, tennis, …) — Court22 integration
CREATE TABLE sports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT UNIQUE NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_sports_slug ON sports(slug);

-- Halls (sport facilities) — Court22 / Matchi integration
CREATE TABLE halls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sport_id UUID NOT NULL REFERENCES sports(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    slug TEXT,
    booking_system TEXT CHECK (booking_system IN ('court22', 'matchi')),
    court22_venue_id TEXT,
    court22_slug TEXT,
    matchi_url TEXT,
    matchi_facility_id TEXT,
    matchi_sport_id INTEGER DEFAULT 5,
    address TEXT,
    city TEXT,
    default_court_duration_minutes INTEGER NOT NULL DEFAULT 90,
    default_capacity INTEGER NOT NULL DEFAULT 4,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT halls_valid_capacity CHECK (default_capacity > 0),
    CONSTRAINT halls_valid_duration CHECK (default_court_duration_minutes > 0),
    CONSTRAINT halls_matchi_facility_unique UNIQUE (sport_id, matchi_facility_id)
);

CREATE INDEX idx_halls_sport ON halls(sport_id);
CREATE INDEX idx_halls_active ON halls(is_active);
CREATE INDEX idx_halls_booking_system
    ON halls(booking_system)
    WHERE booking_system IS NOT NULL;
CREATE UNIQUE INDEX idx_halls_sport_court22_venue
    ON halls(sport_id, court22_venue_id)
    WHERE court22_venue_id IS NOT NULL;

-- Link weekly_times to a sport and a hall (Court22 availability check)
ALTER TABLE weekly_times
    ADD COLUMN sport_id UUID REFERENCES sports(id) ON DELETE RESTRICT,
    ADD COLUMN hall_id  UUID REFERENCES halls(id)  ON DELETE RESTRICT;

CREATE INDEX idx_weekly_times_sport ON weekly_times(sport_id);
CREATE INDEX idx_weekly_times_hall  ON weekly_times(hall_id);
CREATE INDEX idx_weekly_times_hall_time
    ON weekly_times(hall_id, day_of_week, time)
    WHERE is_active = TRUE;

-- Idempotens för inkommande SMS-webhooks. SMS Gateway-appen kan leverera
-- samma SMS mer än en gång (observerat 0,4 s isär); samma avsändare+text
-- inom ett kort fönster behandlas bara en gång.
CREATE TABLE webhook_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sender TEXT NOT NULL,
    text_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_webhook_events_recent
    ON webhook_events (sender, text_hash, created_at DESC);

-- Web Push-prenumerationer (VAPID). En rad per webbläsare/enhet som slagit på
-- notiser i admin-appen. Endpointen är unik per enhet.
CREATE TABLE push_subscriptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    endpoint TEXT UNIQUE NOT NULL,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_push_subscriptions_created ON push_subscriptions(created_at);
