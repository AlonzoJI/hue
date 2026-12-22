-- The fixes from the day-5 reviews. Rolls back at the end.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@hue.test'),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@hue.test');
insert into public.profiles (user_id, sync_text) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', false);
insert into public.sessions (user_id, client_id, recorded_at, language, stage, overall_score, grammar_score,
  pronunciation_score, fluency_score, vocabulary_score, clarity_score)
values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old', '2026-12-20T10:00:00Z', 'Spanish', 'Rusty', 1, 1, 1, 1, 1, 1),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'new', '2026-12-22T10:00:00Z', 'Spanish', 'Rusty', 1, 1, 1, 1, 1, 1);
insert into public.words (user_id, language, word_key, word, meaning, first_lost_at, updated_at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', 'cocina', 'kitchen', '2026-12-20T10:00:00Z', '2026-12-20T10:00:00Z'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'sol', 'sol', 'sun', '2026-12-20T10:00:00Z', '2026-12-20T10:00:00Z');
insert into public.word_recalls (user_id, language, word_key, session_client_id, kind, at) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', 'old', 'lost', '2026-12-20T10:00:00Z'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'sol', 'old', 'lost', '2026-12-20T10:00:00Z'),
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Spanish', 'cocina', 'new', 'lost', '2026-12-22T10:00:00Z');

-- Texts are refused while sync is off even for the service role, which skips row level security.
set local role service_role;
select throws_ok(
  $$insert into public.session_texts (user_id, client_id, transcription)
    values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'old', 'x')$$,
  '42501', null, 'texts are refused while sync is off, whatever the role'
);
reset role;

-- Practice words have a size limit.
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select throws_ok(
  $$update public.sessions set challenge_words = (select jsonb_agg(jsonb_build_object('word', repeat('x', 40), 'used', true)) from generate_series(1, 21))
    where client_id = 'old'$$,
  '23514', null, 'more than 20 practice words is refused'
);
select lives_ok(
  $$update public.sessions set challenge_words = '[{"word": "cocina", "used": true}]' where client_id = 'old'$$,
  'a normal list of practice words is fine'
);

-- Someone else cannot clear A's history, even by naming A.
set local request.jwt.claim.sub = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
select throws_ok(
  $$select public.clear_history('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', now())$$,
  '42501', null, 'B cannot clear A''s history'
);

-- A clears up to a time between the two sessions.
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select is(
  public.clear_history('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '2026-12-21T00:00:00Z'),
  '{"sessions": 1, "recalls": 2, "words": 1}'::jsonb,
  'the clear reports what it removed'
);
select results_eq($$select client_id from public.sessions$$, array['new'], 'the session after the cutoff stays');
select results_eq($$select word_key from public.words$$, array['cocina'],
  'a word a later session still needs stays, one nothing needs goes');
select results_eq($$select session_client_id from public.word_recalls$$, array['new'], 'the later recall stays');

-- Anonymous visitors cannot call it at all.
reset role;
set local role anon;
select throws_ok($$select public.clear_history('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', now())$$, '42501', null,
  'anon cannot clear history');

-- With sync on, texts are accepted; turning it off removes them.
reset role;
set local role authenticated;
set local request.jwt.claim.sub = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.profiles set sync_text = true where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select lives_ok(
  $$insert into public.session_texts (user_id, client_id, transcription) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'new', 'hola')$$,
  'texts are accepted while sync is on'
);
update public.profiles set sync_text = false where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
select is_empty($$select 1 from public.session_texts$$, 'turning sync off removes them');

select * from finish();
rollback;
