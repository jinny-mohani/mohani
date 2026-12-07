-- 여행 삭제 시험 (12.07, schema.sql 다음에 실행)
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
insert into auth.users values ('00000000-0000-0000-0000-0000000000f1', true), ('00000000-0000-0000-0000-0000000000f2', true) on conflict do nothing;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false) \gset
select public.create_trip('{"title":"지울 여행","startDate":"2026-12-19","endDate":"2026-12-20"}', '[{"name":"지니","isOwner":true},{"name":"민지"}]') as r \gset
select :'r'::jsonb->>'code' as code, :'r'::jsonb->'members'->1->>'id' as minji \gset
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false) \gset
select public.claim_seat(:'code', :'minji')->>'ok' as claimed \gset
\echo '== D1 friend cannot delete: forbidden'
select public.set_trip_deleted(:'code')->>'error';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false) \gset
\echo '== D2 owner deletes: ok, deleted true, deletedBy 지니'
select public.set_trip_deleted(:'code')->'row'->>'deleted', public.set_trip_deleted(:'code', false)->>'ok', public.set_trip_deleted(:'code')->'row'->>'deletedBy';
\echo '== D3 load/preview: trip_deleted; my_trips 0 for owner'
select public.load_trip(:'code')->>'error', public.trip_preview(:'code')->>'error',
       (select count(*) from jsonb_array_elements(public.my_trips()->'trips') x where x->>'code' = :'code');
\echo '== D4 delete again: trip_not_found / friend cannot restore: forbidden'
select public.set_trip_deleted(:'code')->>'error';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false) \gset
select public.set_trip_deleted(:'code', false)->>'error';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false) \gset
\echo '== D5 owner restores: load ok again'
select public.set_trip_deleted(:'code', false)->'row'->>'deleted', public.load_trip(:'code')->>'ok';
