-- Rides (rides home: a public request form, brothers drive) and Late Plate (save me a plate for lunch or dinner).

-- One ride request from the public form at /ride. token = the rider's secret for checking status from his phone.
-- status: waiting (nobody has it), driving (driver_id took it), done (dropped off), canceled (rider canceled or a brother removed it).
CREATE TABLE rides (
  id INTEGER PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  party TEXT NOT NULL,
  pickup TEXT NOT NULL,
  phone TEXT,
  status TEXT NOT NULL DEFAULT 'waiting',
  driver_id INTEGER REFERENCES users(id),
  taken_at TEXT,
  done_at TEXT,
  canceled_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX rides_status ON rides(status, created_at);
CREATE INDEX rides_driver ON rides(driver_id, status);

-- Brothers driving tonight: they get a push for every new request until `until`.
CREATE TABLE ride_drivers (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  until TEXT NOT NULL
);

-- Late plates: one per brother per NY day per meal. status: waiting (needs a plate), ready (saved), picked (he got it).
CREATE TABLE late_plates (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  day TEXT NOT NULL,
  meal TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'waiting',
  made_by INTEGER REFERENCES users(id),
  made_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (user_id, day, meal)
);
CREATE INDEX late_plates_day ON late_plates(day, meal, status);
