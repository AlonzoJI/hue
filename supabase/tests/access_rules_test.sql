-- Two accounts, A and B. Each test proves A reaches A's rows and nobody else does.
-- Runs in one transaction that rolls back, so nothing stays in the database.
-- Run with: npm run test:db
begin;
create extension if not exists pgtap with schema extensions;
select plan(55);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@hue.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@hue.test');

-- Every table in public has row level security on.
select is_empty(
  $$select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity$$,
  'every public table has row level security on'
);

-- ----- anon: no grant on anything, so every request stops before a policy runs.
set local role anon;
select throws_ok($$select * from public.profiles$$, '42501', null, 'anon cannot read profiles');
select throws_ok($$select * from public.sessions$$, '42501', null, 'anon cannot read sessions');
select throws_ok($$select * from public.session_texts$$, '42501', null, 'anon cannot read texts');
select throws_ok($$select * from public.words$$, '42501', null, 'anon cannot read words');
select throws_ok($$select * from public.word_recalls$$, '42501', null, 'anon cannot read recalls');
select throws_ok($$select * from public.usage_counters$$, '42501', null, 'anon cannot read usage');
select throws_ok(
  $$insert into public.sessions (user_id, client_id, recorded_at, language, stage, overall_score, grammar_score,
      pronunciation_score, fluency_score, vocabulary_score, clarity_score)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'x', now(), 'Spanish', 'Rusty', 1, 1, 1, 1, 1, 1)$$,
  '42501', null, 'anon cannot create a session'
);
select throws_ok($$select public.take_usage(repeat('a', 64), 'score', 5)$$, '42501', null, 'anon cannot take usage');

-- ----- A writes their own rows.
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

select results_eq(
  $$insert into public.profiles (user_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') returning sync_text$$,
  array[false], 'A creates a profile, and text sync starts off'
);
select results_eq(
  $$insert into public.sessions (user_id, client_id, recorded_at, language, stage, overall_score, grammar_score,
      pronunciation_score, fluency_score, vocabulary_score, clarity_score, strip_lengths, strip_lost)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22T10:00:00.000Z', now(), 'Spanish', 'Rusty',
      70, 70, 70, 70, 70, 70, '{3,5,2}', '{false,true,false}')
    returning overall_score::int$$,
  array[70], 'A creates a session'
);
select results_eq(
  $$insert into public.words (user_id, language, word_key, word, meaning, first_lost_at, updated_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', 'cocina', 'kitchen',
      '2026-12-20T00:00:00Z', '2026-12-20T00:00:00Z')
    returning meaning$$,
  array['kitchen'], 'A creates a word'
);
select results_eq(
  $$insert into public.word_recalls (user_id, language, word_key, session_client_id, kind, at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', '2026-12-22T10:00:00.000Z', 'lost', now())
    returning kind$$,
  array['lost'], 'A records a recall event'
);

-- Texts are refused while sync is off.
select throws_ok(
  $$insert into public.session_texts (user_id, client_id, transcription)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22T10:00:00.000Z', 'mi cocina')$$,
  '42501', null, 'A cannot upload a transcript while text sync is off'
);

-- Turning sync on allows them.
select results_eq(
  $$update public.profiles set sync_text = true where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' returning sync_text$$,
  array[true], 'A turns text sync on'
);
select results_eq(
  $$insert into public.session_texts (user_id, client_id, transcription)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22T10:00:00.000Z', 'mi cocina')
    returning transcription$$,
  array['mi cocina'], 'A uploads a transcript while text sync is on'
);

-- Sending the same session again changes it rather than adding a second row.
select lives_ok(
  $$insert into public.sessions (user_id, client_id, recorded_at, language, stage, overall_score, grammar_score,
      pronunciation_score, fluency_score, vocabulary_score, clarity_score)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22T10:00:00.000Z', now(), 'Spanish', 'Rusty',
      71, 70, 70, 70, 70, 70)
    on conflict (user_id, client_id) do update set overall_score = excluded.overall_score$$,
  'A resends the same session'
);
select results_eq($$select count(*)::int from public.sessions$$, array[1], 'resending made no duplicate');

-- The same recall event from a second device is stored once.
select lives_ok(
  $$insert into public.word_recalls (user_id, language, word_key, session_client_id, kind, at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', '2026-12-22T10:00:00.000Z', 'lost', now())
    on conflict do nothing$$,
  'a second device sends the same recall event'
);
-- A different event from the second device is kept alongside it.
select lives_ok(
  $$insert into public.word_recalls (user_id, language, word_key, session_client_id, kind, at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', '2026-12-22T11:00:00.000Z', 'used', now())
    on conflict do nothing$$,
  'a second device sends a different recall event'
);
select results_eq($$select count(*)::int from public.word_recalls$$, array[2], 'recall histories combine without duplicates');

-- An older change to a word arriving late does not overwrite a newer one.
select results_eq(
  $$insert into public.words (user_id, language, word_key, word, meaning, first_lost_at, updated_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', 'cocina', 'old meaning',
      '2026-12-10T00:00:00Z', '2026-12-01T00:00:00Z')
    on conflict (user_id, language, word_key) do update
      set word = excluded.word, meaning = excluded.meaning,
          first_lost_at = excluded.first_lost_at, updated_at = excluded.updated_at
    returning meaning || ' ' || to_char(first_lost_at at time zone 'utc', 'YYYY-MM-DD')$$,
  array['kitchen 2026-12-10'], 'an older word change keeps the newer meaning and the earliest date'
);

-- ----- B, signed in, sees and changes none of A's rows.
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

select is_empty($$select * from public.profiles$$, 'B reads no profiles of A');
select is_empty($$select * from public.sessions$$, 'B reads no sessions of A');
select is_empty($$select * from public.session_texts$$, 'B reads no texts of A');
select is_empty($$select * from public.words$$, 'B reads no words of A');
select is_empty($$select * from public.word_recalls$$, 'B reads no recalls of A');

select is_empty($$update public.profiles set sync_text = false returning 1$$, 'B changes no profile of A');
select is_empty($$update public.sessions set overall_score = 1 returning 1$$, 'B changes no session of A');
select is_empty($$update public.session_texts set transcription = 'x' returning 1$$, 'B changes no text of A');
select is_empty($$update public.words set meaning = 'x' returning 1$$, 'B changes no word of A');

select is_empty($$delete from public.sessions returning 1$$, 'B deletes no session of A');
select is_empty($$delete from public.session_texts returning 1$$, 'B deletes no text of A');
select is_empty($$delete from public.words returning 1$$, 'B deletes no word of A');
select is_empty($$delete from public.word_recalls returning 1$$, 'B deletes no recall of A');

select throws_ok(
  $$insert into public.profiles (user_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$,
  '42501', null, 'B cannot create a profile for A'
);
select throws_ok(
  $$insert into public.sessions (user_id, client_id, recorded_at, language, stage, overall_score, grammar_score,
      pronunciation_score, fluency_score, vocabulary_score, clarity_score)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'planted', now(), 'Spanish', 'Rusty', 1, 1, 1, 1, 1, 1)$$,
  '42501', null, 'B cannot plant a session in A''s account'
);
select throws_ok(
  $$insert into public.words (user_id, language, word_key, word, meaning, first_lost_at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'planted', 'planted', 'x', now())$$,
  '42501', null, 'B cannot plant a word in A''s account'
);
select throws_ok(
  $$insert into public.word_recalls (user_id, language, word_key, session_client_id, kind, at)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', 'planted', 'used', now())$$,
  '42501', null, 'B cannot plant a recall in A''s history'
);
-- B's own sync is off, so B cannot write texts even to their own sessions.
select throws_ok(
  $$insert into public.session_texts (user_id, client_id, transcription)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-22T10:00:00.000Z', 'planted')$$,
  '42501', null, 'B cannot write a transcript into A''s account'
);
-- B cannot move their own row into A's account.
insert into public.profiles (user_id) values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
select throws_ok(
  $$update public.profiles set user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'$$,
  '42501', null, 'B cannot hand their profile to A'
);

-- Signed-in people cannot reach the daily limits either.
select throws_ok($$select * from public.usage_counters$$, '42501', null, 'B cannot read usage');
select throws_ok($$select public.take_usage(repeat('a', 64), 'score', 5)$$, '42501', null, 'B cannot take usage');
select throws_ok($$select public.give_back_usage(repeat('a', 64), 'score')$$, '42501', null, 'B cannot give back usage');

-- ----- A's rows came through B's attempts untouched.
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select results_eq($$select overall_score::int from public.sessions$$, array[71], 'A''s session is intact');
select results_eq($$select transcription from public.session_texts$$, array['mi cocina'], 'A''s transcript is intact');
select results_eq($$select count(*)::int from public.word_recalls$$, array[2], 'A''s recall history is intact');

-- Turning text sync off deletes every synced text.
update public.profiles set sync_text = false where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select is_empty($$select * from public.session_texts$$, 'turning text sync off deleted A''s synced texts');
select results_eq($$select count(*)::int from public.sessions$$, array[1], 'A''s scores stay after text sync is off');

-- ----- The server's daily limits.
reset role;
set local role service_role;
select is(public.take_usage(repeat('c', 64), 'score', 2), 1, 'first use leaves 1');
select is(public.take_usage(repeat('c', 64), 'score', 2), 0, 'second use leaves 0');
select is(public.take_usage(repeat('c', 64), 'score', 2), null, 'third use is refused');
select lives_ok($$select public.give_back_usage(repeat('c', 64), 'score')$$, 'a failed request gives one back');
select is(public.take_usage(repeat('c', 64), 'score', 2), 0, 'the given-back use can be taken again');

-- ----- Deleting an account removes all of its rows.
reset role;
delete from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select is_empty(
  $$select 1 from public.profiles where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select 1 from public.sessions where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select 1 from public.words where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    union all select 1 from public.word_recalls where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'$$,
  'deleting A''s account removed all of A''s rows'
);

select * from finish();
rollback;
