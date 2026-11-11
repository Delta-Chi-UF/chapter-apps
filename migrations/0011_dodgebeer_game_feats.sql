-- Shoeys and naked miles are now logged as part of a game (one count per brother per game),
-- so they can only change when a game is logged or fixed. dodgebeer_feats keeps the few
-- counts added from profiles before this change; nothing adds to it anymore.
ALTER TABLE dodgebeer_game_players ADD COLUMN shoeys INTEGER NOT NULL DEFAULT 0;
ALTER TABLE dodgebeer_game_players ADD COLUMN miles INTEGER NOT NULL DEFAULT 0;
