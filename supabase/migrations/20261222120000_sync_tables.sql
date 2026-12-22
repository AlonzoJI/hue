-- Hue day 5: accounts keep progress in the cloud.
--
-- Rules this file enforces:
-- * Every table has row level security. A signed-in person reaches only rows with their own user_id.
-- * The anon role gets nothing. Tables are granted to authenticated one by one, never by default.
-- * No audio, no IP addresses, no names and no background story are stored anywhere.
-- * Transcripts, quotes, written feedback and example sentences live only in session_texts, which
--   accepts rows only while the person's profiles.sync_text is on. Turning it off deletes them.
-- * usage_counters is for the server alone (secret key). Browsers cannot read or call it.

-- New tables in public are not exposed unless this file grants them.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;
alter default privileges for role postgres
  revoke execute on functions from public;

-- ---------------------------------------------------------------------------------------------
-- profiles: one row per account. Only settings that may leave the device.

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  sync_text boolean not null default false,
  language text check (char_length(language) between 1 and 40),
  stage text check (stage in ('Fragments', 'Understanding', 'Rusty')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------------------------
-- sessions: scores and measurements for one practice session. No text the person said.

create table public.sessions (
  user_id uuid not null references auth.users (id) on delete cascade,
  -- The id the session has on the device. Today that is the ISO time it was recorded.
  client_id text not null check (char_length(client_id) between 1 and 64),
  recorded_at timestamptz not null,
  language text not null check (char_length(language) between 1 and 40),
  stage text not null check (stage in ('Fragments', 'Understanding', 'Rusty')),
  topic_id text check (char_length(topic_id) between 1 and 64),
  -- The fixed English question from prompts.ts, for old sessions saved without a topic id.
  prompt_en text check (char_length(prompt_en) <= 400),

  overall_score smallint not null check (overall_score between 0 and 100),
  grammar_score smallint not null check (grammar_score between 0 and 100),
  pronunciation_score smallint not null check (pronunciation_score between 0 and 100),
  fluency_score smallint not null check (fluency_score between 0 and 100),
  vocabulary_score smallint not null check (vocabulary_score between 0 and 100),
  clarity_score smallint not null check (clarity_score between 0 and 100),
  target_share smallint check (target_share between 0 and 100),

  duration_seconds numeric(6, 1) check (duration_seconds >= 0),
  target_words integer check (target_words >= 0),
  other_words integer check (other_words >= 0),
  target_wpm numeric(6, 1) check (target_wpm >= 0),
  on_topic boolean,
  scoring_version smallint check (scoring_version >= 0),

  -- [{ "word": "...", "used": true }]. The practice words were chosen by Hue, not said by the person.
  challenge_words jsonb not null default '[]'::jsonb check (jsonb_typeof(challenge_words) = 'array'),

  -- The answer strip as shapes only: each word's length and whether it was lost. No letters.
  strip_lengths smallint[] not null default '{}',
  strip_lost boolean[] not null default '{}',
  check (cardinality(strip_lengths) = cardinality(strip_lost)),
  check (cardinality(strip_lengths) <= 2000),

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, client_id)
);

-- ---------------------------------------------------------------------------------------------
-- session_texts: what the person said and the written feedback. Off by default.

create table public.session_texts (
  user_id uuid not null,
  client_id text not null,
  transcription text not null default '' check (char_length(transcription) <= 20000),
  -- Written feedback per skill, kept quotes with notes, gap "said" and example sentences,
  -- and practice word feedback. Shape is owned by the app.
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  check (pg_column_size(details) <= 200000),
  updated_at timestamptz not null default now(),
  primary key (user_id, client_id),
  foreign key (user_id, client_id) references public.sessions (user_id, client_id) on delete cascade
);

-- ---------------------------------------------------------------------------------------------
-- words: words that got away, with their meanings.

create table public.words (
  user_id uuid not null references auth.users (id) on delete cascade,
  language text not null check (char_length(language) between 1 and 40),
  -- The word in NFC, lowercased and trimmed. The app makes it; it is the merge key across devices.
  word_key text not null check (char_length(word_key) between 1 and 60),
  word text not null check (char_length(word) between 1 and 60),
  meaning text not null check (char_length(meaning) between 1 and 80),
  first_lost_at timestamptz not null,
  -- Set by the device that last changed the word. The newer change wins, whatever order they arrive in.
  updated_at timestamptz not null default now(),
  primary key (user_id, language, word_key)
);

-- ---------------------------------------------------------------------------------------------
-- word_recalls: recall history. One row per event, never edited.
-- The key is the whole event, so the same event sent from two devices is stored once, and
-- different events from two devices are all kept. That is how histories combine.

create table public.word_recalls (
  user_id uuid not null,
  language text not null,
  word_key text not null,
  session_client_id text not null check (char_length(session_client_id) between 1 and 64),
  kind text not null check (kind in ('lost', 'used')),
  at timestamptz not null,
  primary key (user_id, language, word_key, session_client_id, kind),
  foreign key (user_id, language, word_key) references public.words (user_id, language, word_key) on delete cascade
);

-- ---------------------------------------------------------------------------------------------
-- usage_counters: daily limits per salted IP hash. Server only.

create table public.usage_counters (
  -- HMAC-SHA256 of the IP with the server's IP_HASH_SALT, as 64 hex characters. Never the IP.
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  bucket text not null check (bucket in ('score', 'words', 'speak')),
  day date not null,
  count integer not null default 0 check (count >= 0),
  primary key (key_hash, bucket, day)
);

-- ---------------------------------------------------------------------------------------------
-- Triggers

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger sessions_touch before update on public.sessions
  for each row execute function public.touch_updated_at();
create trigger session_texts_touch before update on public.session_texts
  for each row execute function public.touch_updated_at();

-- Two devices may send the same word in either order. Keep the newer word and meaning,
-- and the earliest time it was first lost.
create function public.merge_word() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.first_lost_at := least(old.first_lost_at, new.first_lost_at);
  if new.updated_at < old.updated_at then
    new.word := old.word;
    new.meaning := old.meaning;
    new.updated_at := old.updated_at;
  end if;
  return new;
end;
$$;

create trigger words_merge before update on public.words
  for each row execute function public.merge_word();

-- Turning text sync off deletes every synced text for that person, in the same transaction.
create function public.drop_texts_when_sync_off() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.sync_text and not new.sync_text then
    delete from public.session_texts where user_id = new.user_id;
  end if;
  return new;
end;
$$;

create trigger profiles_sync_off after update of sync_text on public.profiles
  for each row execute function public.drop_texts_when_sync_off();

-- ---------------------------------------------------------------------------------------------
-- Row level security

alter table public.profiles enable row level security;
alter table public.sessions enable row level security;
alter table public.session_texts enable row level security;
alter table public.words enable row level security;
alter table public.word_recalls enable row level security;
alter table public.usage_counters enable row level security;

create policy "Own profile: read" on public.profiles for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Own profile: create" on public.profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Own profile: change" on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Own sessions: read" on public.sessions for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Own sessions: create" on public.sessions for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Own sessions: change" on public.sessions for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own sessions: delete" on public.sessions for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Texts can be written only while the person's own text sync setting is on.
create policy "Own texts: read" on public.session_texts for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Own texts: create while sync is on" on public.session_texts for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.sync_text)
  );
create policy "Own texts: change while sync is on" on public.session_texts for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.profiles p where p.user_id = (select auth.uid()) and p.sync_text)
  );
create policy "Own texts: delete" on public.session_texts for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Own words: read" on public.words for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Own words: create" on public.words for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Own words: change" on public.words for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own words: delete" on public.words for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Recall events are added or deleted, never edited.
create policy "Own recalls: read" on public.word_recalls for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Own recalls: create" on public.word_recalls for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Own recalls: delete" on public.word_recalls for delete to authenticated
  using ((select auth.uid()) = user_id);

-- usage_counters has no policies: with RLS on, only the service role (which skips RLS) can use it.

-- ---------------------------------------------------------------------------------------------
-- Grants. anon gets nothing. authenticated gets exactly what its policies allow.

revoke all on table public.profiles, public.sessions, public.session_texts, public.words,
  public.word_recalls, public.usage_counters from anon, authenticated;

grant select, insert, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.sessions to authenticated;
grant select, insert, update, delete on table public.session_texts to authenticated;
grant select, insert, update, delete on table public.words to authenticated;
grant select, insert, delete on table public.word_recalls to authenticated;

grant select, insert, update, delete on table public.profiles, public.sessions, public.session_texts,
  public.words, public.word_recalls, public.usage_counters to service_role;

-- ---------------------------------------------------------------------------------------------
-- Daily limits, called by the API with the secret key.

-- Uses one of today's requests. Returns how many are left, or null when none were left.
create function public.take_usage(p_key_hash text, p_bucket text, p_limit integer) returns integer
language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'utc')::date;
  used integer;
begin
  insert into public.usage_counters as u (key_hash, bucket, day, count)
  values (p_key_hash, p_bucket, today, 1)
  on conflict (key_hash, bucket, day) do update set count = u.count + 1 where u.count < p_limit
  returning u.count into used;

  if used is null or used > p_limit then
    return null;
  end if;

  -- Old days are no longer needed. Clean up now and then rather than on every call.
  if random() < 0.02 then
    delete from public.usage_counters where day < today - 1;
  end if;

  return p_limit - used;
end;
$$;

-- Gives one back, for requests that should not count.
create function public.give_back_usage(p_key_hash text, p_bucket text) returns void
language plpgsql set search_path = '' as $$
begin
  update public.usage_counters
  set count = count - 1
  where key_hash = p_key_hash and bucket = p_bucket
    and day = (now() at time zone 'utc')::date and count > 0;
end;
$$;

revoke all on function public.take_usage(text, text, integer) from public, anon, authenticated;
revoke all on function public.give_back_usage(text, text) from public, anon, authenticated;
grant execute on function public.take_usage(text, text, integer) to service_role;
grant execute on function public.give_back_usage(text, text) to service_role;

-- Trigger functions are not meant to be called through the API.
revoke all on function public.touch_updated_at() from public, anon, authenticated;
revoke all on function public.merge_word() from public, anon, authenticated;
revoke all on function public.drop_texts_when_sync_off() from public, anon, authenticated;
