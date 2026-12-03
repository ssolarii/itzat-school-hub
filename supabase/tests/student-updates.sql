begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('d0260000-0000-4000-8000-000000000001','student@example.invalid',now()),
 ('d0260000-0000-4000-8000-000000000002','unverified@example.invalid',null),
 ('d0260000-0000-4000-8000-000000000003','other-student@example.invalid',now()),
 ('d0260000-0000-4000-8000-000000000004','blocked-student@example.invalid',now()),
 ('d0260000-0000-4000-8000-000000000005','updates-reviewer@example.invalid',now());
insert into public.school_members(user_id,role,groups)
 values('d0260000-0000-4000-8000-000000000005','developer','{*}');
insert into public.community_profiles(user_id,real_name,audience,class_group,blocked_until)
 values('d0260000-0000-4000-8000-000000000004','Blocked student','student','3CS',now()+interval '1 hour');
update public.school_space_server set join_policy='approval' where id;
select set_config('updates_test.revision',(select max(revision)::text from public.school_versions),true);

set local role authenticated;
select set_config('request.jwt.claim.sub','d0260000-0000-4000-8000-000000000002',true);
do $$ begin
  begin perform public.submit_student_update('poll','Not verified','test'); raise exception 'Unverified account submitted'; exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','d0260000-0000-4000-8000-000000000001',true);
select set_config('updates_test.notice_id',public.submit_student_update('announcement','Fixture notice','For staff review')::text,true);
select set_config('updates_test.poll_id',public.submit_student_update('poll','Fixture poll','For developer review')::text,true);
do $$ begin
  if not exists(select 1 from public.school_notice_drafts where id=current_setting('updates_test.notice_id')::uuid and status='pending') then
    raise exception 'Missing notice draft';
  end if;
  if not public.community_list_posts() @> jsonb_build_array(jsonb_build_object(
    'id',current_setting('updates_test.poll_id'),'status','pending','from_student_updates',true)) then
    raise exception 'Pending poll hidden from its author';
  end if;
  begin
    perform public.approve_school_notice(current_setting('updates_test.notice_id')::uuid,current_setting('updates_test.revision')::bigint);
    raise exception 'Student approved a notice';
  exception when insufficient_privilege then null; end;
  begin
    perform public.community_vote(current_setting('updates_test.poll_id')::uuid,true);
    raise exception 'Student voted in a pending poll';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','d0260000-0000-4000-8000-000000000003',true);
do $$ begin
  if public.community_list_posts()::text like '%Fixture poll%' then raise exception 'Pending poll visible to another student'; end if;
end $$;

set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  if public.public_updates_feed()::text like '%Fixture poll%' then raise exception 'Pending poll is public'; end if;
  if exists(select 1 from public.school_versions where document->'announcements' @> '[{"title":"Fixture notice"}]') then
    raise exception 'Pending notice is public';
  end if;
  begin perform public.submit_student_update('poll','Guest','test'); raise exception 'Guest submitted'; exception when insufficient_privilege then null; end;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','d0260000-0000-4000-8000-000000000005',true);
select public.community_review_post(current_setting('updates_test.poll_id')::uuid,true);
select revision from public.approve_school_notice(current_setting('updates_test.notice_id')::uuid,current_setting('updates_test.revision')::bigint);

set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  if not public.public_updates_feed() @> '[{"title":"Fixture poll","author_name":"Student"}]' then raise exception 'Approved poll missing'; end if;
  if not exists(select 1 from public.school_versions where document->'announcements' @> '[{"title":"Fixture notice"}]') then
    raise exception 'Approved notice missing';
  end if;
end $$;

set local role authenticated;
select set_config('request.jwt.claim.sub','d0260000-0000-4000-8000-000000000003',true);
select public.community_vote(current_setting('updates_test.poll_id')::uuid,true);
do $$ begin
  if not public.community_list_posts() @> jsonb_build_array(jsonb_build_object('id',current_setting('updates_test.poll_id'),'yes_count',1,'my_vote',true)) then
    raise exception 'Confirmed voter without Chat admission could not vote';
  end if;
end $$;
select public.community_vote(current_setting('updates_test.poll_id')::uuid,null);

select set_config('request.jwt.claim.sub','d0260000-0000-4000-8000-000000000004',true);
do $$ begin
  begin perform public.community_vote(current_setting('updates_test.poll_id')::uuid,false); raise exception 'Blocked account voted'; exception when insufficient_privilege then null; end;
end $$;

reset role;
insert into public.community_posts(scope,kind,title,body,target,status,created_at)
  select 'site','announcement','Fixture developer update '||i,'test','all','approved',now()+make_interval(secs=>i)
  from generate_series(1,35) i;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ declare feed jsonb := public.public_updates_feed(); begin
  if jsonb_array_length(feed)<>30 or feed->0->>'title'<>'Fixture developer update 35'
    or feed->29->>'title'<>'Fixture developer update 6' then raise exception 'Public updates must return the latest 30 items in order'; end if;
end $$;
rollback;
