\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
insert into auth.users values ('00000000-0000-0000-0000-00000000000a', false), ('00000000-0000-0000-0000-00000000000b', true),
 ('00000000-0000-0000-0000-00000000000c', true), ('00000000-0000-0000-0000-00000000000d', true);
set role authenticated;
-- 0. 직접 표 읽기는 막힘
\echo '== 0 direct table access (expect permission denied)'
\set ON_ERROR_STOP 0
select count(*) from public.trips;
select public._random_id(5);
\set ON_ERROR_STOP 1
-- 로그인 없이
select set_config('request.jwt.claim.sub', '', false);
\echo '== 1 no login'
select public.my_trips()->>'error';
-- A가 여행 만들기
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select public.create_trip('{"title":"오사카 2박 3일","startDate":"2026-12-19","endDate":"2026-12-21","destination":"오사카","hack":"x"}',
  '[{"name":"지니","relation":"나","isOwner":true},{"name":"민지","relation":"고등학교 친구"},{"name":"수아","relation":"회사 동기"}]') as r \gset
select :'r'::jsonb->>'code' as code \gset
\echo '== 2 create ok / trip has no hack key / owner seat mine'
select (:'r'::jsonb->>'ok'), (:'r'::jsonb->'trip') ? 'hack', :'r'::jsonb->'members'->0->>'mine', :'r'::jsonb->'members'->1->>'taken';
select (:'r'::jsonb->'members'->1->>'id') as minji, (:'r'::jsonb->'members'->2->>'id') as sua, (:'r'::jsonb->'members'->0->>'id') as jini \gset
-- A 저장: 장소, 공통 체크, 개인 체크
select public.save_row(:'code','places','{"name":"도톤보리","category":"즐길거리"}') as p \gset
select public.save_row(:'code','checklist','{"title":"숙소 예약","group":"공통","assignee":"각자"}') as c1 \gset
select public.save_row(:'code','checklist','{"title":"고데기","group":"개인 짐","assignee":"someone-else"}') as c2 \gset
\echo '== 3 personal assignee forced to me'
select :'c2'::jsonb->'row'->>'assignee' = :'jini';
-- C(외부인)는 코드만 알아도 내용 못 봄
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', false);
\echo '== 4 outsider load (expect not_member) / preview ok / save denied'
select public.load_trip(:'code')->>'error';
select public.trip_preview(:'code')->'trip'->>'title', jsonb_array_length(public.trip_preview(:'code')->'members');
select public.save_row(:'code','places','{"name":"해킹"}')->>'error';
\echo '== 5 wrong code'
select public.trip_preview('nope')->>'error';
-- B가 민지 자리 고르기
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
\echo '== 6 B claims minji / cannot claim jini (locked)'
select public.claim_seat(:'code', :'minji')->>'ok';
select public.claim_seat(:'code', :'jini')->>'error';
\echo '== 7 B load: sees common, not A personal; me=minji'
select public.load_trip(:'code')->>'me' = :'minji', jsonb_array_length(public.load_trip(:'code')->'checklist'),
       public.load_trip(:'code')->'checklist'->0->>'title';
\echo '== 8 B cannot edit/delete/toggle A personal'
select public.save_row(:'code','checklist', jsonb_build_object('id', :'c2'::jsonb->'row'->>'id','title','x'))->>'error';
select public.set_deleted(:'code','checklist', :'c2'::jsonb->'row'->>'id', true)->>'error';
select public.toggle_done(:'code', :'c2'::jsonb->'row'->>'id', true)->>'error';
\echo '== 9 conflict: B edits place with stale base'
select public.save_row(:'code','places', jsonb_build_object('id', :'p'::jsonb->'row'->>'id','memo','B 메모'), 'old')->>'error';
select public.save_row(:'code','places', jsonb_build_object('id', :'p'::jsonb->'row'->>'id','memo','B 메모'), :'p'::jsonb->'row'->>'updatedAt') as p2 \gset
select :'p2'::jsonb->>'ok', :'p2'::jsonb->'row'->>'updatedBy', :'p2'::jsonb->'row'->>'name';
\echo '== 10 toggle each (각자)'
select public.toggle_done(:'code', :'c1'::jsonb->'row'->>'id', true)->'row'->>'doneBy' = :'minji';
-- D: B의 새 폰 (연결 안 함)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', false);
\echo '== 11 D takes minji seat: needs confirm, then ok; B loses access'
select public.claim_seat(:'code', :'minji')->>'error';
select public.claim_seat(:'code', :'minji', true)->>'ok';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select public.load_trip(:'code')->>'error';
\echo '== 12 B joins as new member'
select public.join_as_new(:'code', '{"name":"하늘","relation":"대학 동기","isOwner":true}')->'row'->>'isOwner';
\echo '== 13 my_trips for B'
select jsonb_array_length(public.my_trips()->'trips'), public.my_trips()->'trips'->0->>'code' = :'code';
-- A: 날짜 줄이기 → 일정 이동
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select public.save_row(:'code','schedule','{"day":3,"placeName":"공항"}') as s3 \gset
select public.save_row(:'code','schedule','{"day":2,"placeName":"성"}') as s2 \gset
select public.load_trip(:'code')->'trip'->>'updatedAt' as tu \gset
\echo '== 14 shrink dates → moved 1, day=2'
select public.save_row(:'code','trips','{"endDate":"2026-12-20"}', :'tu')->>'movedSchedule';
select string_agg(x->>'placeName' || ':' || (x->>'day') || ':' || (x->>'order'), ',') from jsonb_array_elements(public.load_trip(:'code')->'schedule') x;
\echo '== 15 reorder schedule'
select jsonb_array_length(public.reorder(:'code','schedule', array[:'s3'::jsonb->'row'->>'id', :'s2'::jsonb->'row'->>'id'], 1)->'rows');
\echo '== 16 delete + restore place'
select public.set_deleted(:'code','places', :'p'::jsonb->'row'->>'id', true)->'row'->>'deletedBy';
select public.set_deleted(:'code','places', :'p'::jsonb->'row'->>'id', false)->'row'->>'deleted';
-- A 혼자 쓰는 여행 + 사진 1장
select public.create_trip('{"title":"혼자 제주","startDate":"2026-11-01","endDate":"2026-11-02"}', '[{"name":"지니","isOwner":true},{"name":"아직 안 온 친구"}]') as solo \gset
select :'solo'::jsonb->'trip'->>'id' as soloid \gset
reset role;
insert into storage.objects (bucket_id, name) values ('photos', :'soloid' || '/a.jpg'), ('photos', 'other/b.jpg');
set role authenticated;
\echo '== 17a preview: solo [혼자 제주], shared 1, photos 1 / solo check true, shared false'
select public.delete_preview()->>'solo', public.delete_preview()->>'shared', jsonb_array_length(public.delete_preview()->'photos');
select public._is_my_solo_trip(:'soloid'), public._is_my_solo_trip(:'code');
\echo '== 17b B cannot treat A solo trip as own'
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select public._is_my_solo_trip(:'soloid');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
\echo '== 17 A deletes self: solo trip gone, personal gone, seat left, user gone'
select public.delete_me()->>'soloDeleted';
reset role;
select count(*) from public.trips where id = :'soloid';
set role authenticated;
reset role;
select count(*) from public.items where data->>'title'='고데기';
select data->>'name', user_id is null from public.members where id = :'jini';
select count(*) from auth.users where id='00000000-0000-0000-0000-00000000000a';
select updated_at from public.items limit 1;
