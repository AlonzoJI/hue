-- Learner settings follow the account, so a new device can skip the welcome questions.
-- language and stage were already here. This adds how the person learned the language
-- (the same three answers the welcome steps ask) and when the settings last changed, so
-- two devices can tell which copy is newer. The first name still never leaves the device.

alter table public.profiles
  add column origin text check (origin in ('home', 'abroad', 'school', 'work', 'person')),
  add column gap text check (gap in ('under-5', '5-15', 'over-15')),
  -- The app allows letters and light punctuation only; the server checks it again before any prompt.
  add column variety text check (char_length(variety) <= 40),
  add column settings_updated_at timestamptz;
