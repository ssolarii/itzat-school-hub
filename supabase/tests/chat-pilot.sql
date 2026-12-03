begin;
insert into auth.users(id,email,email_confirmed_at) values
 ('0cb00000-0000-4000-8000-000000000001','pilot-sender@example.invalid',now()),
 ('0cb00000-0000-4000-8000-000000000002','pilot-reader@example.invalid',now()),
 ('0cb00000-0000-4000-8000-000000000003','pilot-expired@example.invalid',now()),
 ('0cb00000-0000-4000-8000-000000000004','pilot-unlisted@example.invalid',now());
insert into public.community_profiles(user_id,real_name,audience,class_group)
select id,'Pilot fixture','student','3CS' from auth.users where email like 'pilot-%@example.invalid';
insert into public.community_admissions(user_id,name,status)
select id,'Pilot fixture','approved' from auth.users where email like 'pilot-%@example.invalid';
insert into school_private.chat_pilot_accounts(user_id,expires_at) values
 ('0cb00000-0000-4000-8000-000000000001',now()+interval '1 day'),
 ('0cb00000-0000-4000-8000-000000000002',now()+interval '1 day'),
 ('0cb00000-0000-4000-8000-000000000003',now()-interval '1 day');
insert into public.community_rooms(id,kind,title,status) values
 ('0cb10000-0000-4000-8000-000000000001','group','Pilot fixture','approved');
insert into public.community_room_members(room_id,user_id,consent)
select '0cb10000-0000-4000-8000-000000000001',id,'accepted' from auth.users where email like 'pilot-%@example.invalid';
set local role authenticated;
select set_config('request.jwt.claim.sub','0cb00000-0000-4000-8000-000000000001',true);
do $$
declare
  room uuid := '0cb10000-0000-4000-8000-000000000001';
  media text := '0cb00000-0000-4000-8000-000000000001/chat/pilot.webp';
begin
  if not public.school_chat_paused() or not public.school_chat_available() then raise exception 'Pilot must work under global pause'; end if;
  perform public.community_send_message(room,'Pilot message');
  insert into storage.objects(bucket_id,name,owner_id) values('community-media',media,auth.uid()::text);
  perform public.community_send_message(room,'',media);
  perform set_config('request.jwt.claim.sub','0cb00000-0000-4000-8000-000000000002',true);
  if not public.school_chat_available() then raise exception 'Pilot recipient unavailable'; end if;
  if not exists(select 1 from jsonb_array_elements(public.community_messages(room)) m where m->>'body'='Pilot message')
     or not exists(select 1 from jsonb_array_elements(public.community_messages(room)) m where m->>'media_path'=media)
     or not exists(select 1 from storage.objects where bucket_id='community-media' and name=media) then
    raise exception 'Pilot recipient cannot read the message and attachment';
  end if;
  foreach room in array array['0cb00000-0000-4000-8000-000000000003'::uuid,'0cb00000-0000-4000-8000-000000000004'::uuid] loop
    perform set_config('request.jwt.claim.sub',room::text,true);
    if public.school_chat_available() or exists(select 1 from storage.objects where bucket_id='community-media' and name=media) then
      raise exception 'Expired or unlisted account obtained pilot privileges';
    end if;
    begin
      perform public.community_send_message('0cb10000-0000-4000-8000-000000000001','Denied');
      raise exception 'Expired or unlisted account sent a message';
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;
rollback;
