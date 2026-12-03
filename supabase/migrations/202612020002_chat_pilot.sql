begin;

create table school_private.chat_pilot_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  expires_at timestamptz not null
);
alter table school_private.chat_pilot_accounts enable row level security;
revoke all on school_private.chat_pilot_accounts from public, anon, authenticated;

create or replace function school_private.chat_audience_allowed() returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null
    and (not public.school_chat_paused() or exists (
      select 1 from school_private.chat_pilot_accounts
      where user_id=auth.uid() and expires_at>now()
    ))
    and (school_private.community_developer() or (
      not exists (select 1 from public.school_members where user_id=auth.uid() and active and role in ('teacher','principal'))
      and not exists (select 1 from public.community_profiles where user_id=auth.uid() and audience='parent')
    ));
$$;

create function public.school_chat_available() returns boolean
language sql stable security definer set search_path='' as $$
  select school_private.community_email_verified() and school_private.chat_audience_allowed();
$$;
revoke all on function public.school_chat_available() from public, anon, authenticated;
grant execute on function public.school_chat_available() to authenticated;

alter policy community_media_maintenance on storage.objects
  using(bucket_id<>'community-media' or public.school_chat_available())
  with check(bucket_id<>'community-media' or public.school_chat_available());

notify pgrst,'reload schema';
commit;
