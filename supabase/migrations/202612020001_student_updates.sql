begin;

alter table public.community_posts add column from_student_updates boolean not null default false;

create function school_private.submit_student_update(p_kind text,p_title text,p_body text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  post_id uuid := gen_random_uuid();
  notice jsonb;
begin
  if not school_private.community_email_verified(actor)
     or exists(select 1 from public.community_profiles where user_id=actor and (audience<>'student' or blocked_until>now()))
     or exists(select 1 from public.school_members where user_id=actor and active) then
    raise exception 'A confirmed student account is required to submit an update' using errcode='42501';
  end if;
  if p_kind is null or p_kind not in ('poll','announcement') or coalesce(length(trim(p_title)),0) not between 1 and 160
     or coalesce(length(trim(p_body)),0) not between 1 and 4000 then
    raise exception 'Choose an update type and enter a title and details' using errcode='22023';
  end if;
  perform school_private.community_limit('post',5,3600);
  if p_kind='poll' then
    insert into public.community_posts(id,author_id,scope,kind,title,body,target,status,from_student_updates)
      values(post_id,actor,'site','poll',trim(p_title),trim(p_body),'student','pending',true);
  else
    notice:=jsonb_build_object('id',post_id,'audience','school','subject','Student announcement','title',trim(p_title),
      'body',trim(p_body),'approved',true,'publishedAt',now());
    perform school_private.validate_notice(notice,'{}'::jsonb);
    insert into public.school_notice_drafts(id,submitted_by,notice) values(post_id,actor,notice);
    insert into public.school_audit_events(actor,action,details)
      values(actor,'notice.submit',jsonb_build_object('id',post_id));
  end if;
  return post_id;
end;
$$;
create function public.submit_student_update(p_kind text,p_title text,p_body text)
returns uuid language sql security invoker set search_path='' as $$
  select school_private.submit_student_update(p_kind,p_title,p_body);
$$;

create or replace function public.community_list_posts(p_scope text default 'site',p_class_group text default null,p_pending boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if p_pending and not school_private.community_developer() then raise exception 'Developer review required' using errcode='42501'; end if;
  if p_scope='class' and not school_private.community_class_access(p_class_group) then raise exception 'This class feed is private' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
    'id',p.id,'scope',p.scope,'class_group',p.class_group,'kind',p.kind,'title',p.title,'body',p.body,'target',p.target,
    'status',p.status,'decision',p.decision,'decision_note',p.decision_note,'created_at',p.created_at,'from_student_updates',p.from_student_updates,
    'author_id',case when school_private.community_profile_access(p.author_id) then p.author_id end,
    'author_name',case when p.kind='announcement' then 'Developer'
      when school_private.community_profile_access(p.author_id) then coalesce(nullif(pr.display_name,''),pr.real_name,'Community member')
      when school_private.community_verified() then coalesce(nullif(pr.display_name,''),'Community member')
      else 'Student suggestion' end,
    'yes_count',(select count(*) from public.community_votes v where v.post_id=p.id and v.vote),
    'no_count',(select count(*) from public.community_votes v where v.post_id=p.id and not v.vote),
    'like_count',(select count(*) from public.community_likes l where l.post_id=p.id),
    'my_vote',(select v.vote from public.community_votes v where v.post_id=p.id and v.user_id=auth.uid()),
    'my_like',exists(select 1 from public.community_likes l where l.post_id=p.id and l.user_id=auth.uid()))
    order by p.created_at desc)
    from public.community_posts p left join public.community_profiles pr on pr.user_id=p.author_id
    where p.scope=p_scope and (p_scope<>'class' or p.class_group=p_class_group) and
      case when p_pending then p.status='pending'
      else school_private.community_post_access(p.id) or
        (p.scope='site' and p.from_student_updates and p.author_id=auth.uid() and school_private.community_email_verified(auth.uid()))
      end),'[]'::jsonb);
end; $$;

create or replace function public.community_vote(p_post uuid,p_vote boolean)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  is_student_update boolean;
begin
  select p.scope='site' and p.from_student_updates into is_student_update
    from public.community_posts p where p.id=p_post and p.kind='poll' and p.status='approved';
  if is_student_update then
    if not school_private.community_email_verified(actor) then
      raise exception 'Sign in with a verified email account first' using errcode='42501';
    end if;
    if exists(select 1 from public.community_profiles where user_id=actor and blocked_until>now()) then
      raise exception 'Community posting is temporarily paused for this account' using errcode='42501';
    end if;
  else
    perform school_private.community_assert_actor();
    if is_student_update is null or not school_private.community_post_access(p_post) then
      raise exception 'This poll is unavailable' using errcode='42501';
    end if;
  end if;
  perform school_private.community_limit('reaction',120,60);
  if p_vote is null then
    delete from public.community_votes where post_id=p_post and user_id=actor;
  else
    insert into public.community_votes(post_id,user_id,vote) values(p_post,actor,p_vote)
      on conflict(post_id,user_id) do update set vote=excluded.vote,updated_at=now();
  end if;
end; $$;

create function school_private.public_updates_feed() returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'kind',kind,'title',title,'body',body,'target',target,
    'status',status,'created_at',created_at,'author_name',case when kind='announcement' then 'Developer' else 'Student' end)
    order by created_at desc,id desc),'[]'::jsonb)
  from (
    select id,kind,title,body,target,status,created_at
    from public.community_posts
    where scope='site' and status='approved' and (kind='announcement' or from_student_updates)
    order by created_at desc,id desc
    limit 30
  ) latest;
$$;
create function public.public_updates_feed() returns jsonb language sql stable security invoker set search_path='' return school_private.public_updates_feed();
revoke all on function school_private.submit_student_update(text,text,text), public.submit_student_update(text,text,text),
 school_private.public_updates_feed(), public.public_updates_feed() from public,anon,authenticated;
grant execute on function school_private.submit_student_update(text,text,text),public.submit_student_update(text,text,text) to authenticated;
grant execute on function school_private.public_updates_feed(),public.public_updates_feed() to anon,authenticated;
notify pgrst,'reload schema';
commit;
