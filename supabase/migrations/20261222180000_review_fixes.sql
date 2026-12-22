-- Fixes from the day-5 reviews.

-- ---------------------------------------------------------------------------------------------
-- 1. Texts are refused once text sync is off, even while another device is turning it off.
-- The policy alone checks a snapshot: an upload that started before "off" committed could land
-- after the trigger's delete ran. Locking the profile row makes the two wait for each other, so
-- either the upload lands first (and the delete removes it) or it sees "off" and is refused.

create function public.require_text_sync() returns trigger
language plpgsql set search_path = '' as $$
declare
  sync_on boolean;
begin
  select p.sync_text into sync_on from public.profiles p where p.user_id = new.user_id for share;
  if not coalesce(sync_on, false) then
    raise exception 'Text sync is off for this account.' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger session_texts_require_sync before insert or update on public.session_texts
  for each row execute function public.require_text_sync();

revoke all on function public.require_text_sync() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 2. A size limit on the practice words, so one account cannot fill the database.

alter table public.sessions
  add constraint sessions_challenge_words_size check (
    jsonb_array_length(challenge_words) <= 20 and pg_column_size(challenge_words) <= 4000
  );

-- ---------------------------------------------------------------------------------------------
-- 3. Clearing history in one step, on the server.
-- * It refuses unless the caller is the person whose history it is, so a sync running under the
--   wrong sign-in in a shared browser cannot clear someone else.
-- * Words that a session recorded after the cutoff still needs stay, with their history.
-- * It is one transaction and reports what it removed.

create function public.clear_history(p_user_id uuid, p_cutoff timestamptz) returns jsonb
language plpgsql set search_path = '' as $$
declare
  removed_sessions integer;
  removed_recalls integer;
  removed_words integer;
begin
  if p_user_id is distinct from (select auth.uid()) then
    raise exception 'Not signed in as this person.' using errcode = '42501';
  end if;

  delete from public.sessions where user_id = p_user_id and recorded_at <= p_cutoff;
  get diagnostics removed_sessions = row_count;

  delete from public.word_recalls where user_id = p_user_id and at <= p_cutoff;
  get diagnostics removed_recalls = row_count;

  delete from public.words w
  where w.user_id = p_user_id and w.updated_at <= p_cutoff
    and not exists (
      select 1 from public.word_recalls r
      where r.user_id = w.user_id and r.language = w.language and r.word_key = w.word_key
    );
  get diagnostics removed_words = row_count;

  return jsonb_build_object('sessions', removed_sessions, 'recalls', removed_recalls, 'words', removed_words);
end;
$$;

revoke all on function public.clear_history(uuid, timestamptz) from public, anon;
grant execute on function public.clear_history(uuid, timestamptz) to authenticated;
