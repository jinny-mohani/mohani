-- 6단계 시트 옮기기 시험 (schema.sql 다음에 실행). 결과는 기대값과 함께 출력돼요.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
insert into auth.users values ('00000000-0000-0000-0000-0000000000e1', true) on conflict do nothing;
\echo '== I1 import: trips 2, members 3, reservations 1, checklist 2, places 1, schedule 1, skipped 1 (orphan)'
select public._import_sheet($hg${
 "counts": {"trips":2},
 "trips":[{"id":"t_aaaa","title":"오사카","startDate":"2026-12-19","endDate":"2026-12-21","destination":"오사카","coverImage":"https://drive.google.com/thumbnail?id=x","inviteCode":"code1234","createdBy":"지니","updatedBy":"지니","updatedAt":"2026-11-28T03:12:44.123Z","deleted":false,"deletedBy":"","deletedAt":""},
          {"id":"t_bbbb","title":"지운 여행","inviteCode":"code5678","deleted":true,"updatedAt":"엉터리"}],
 "members":[{"id":"m_jini","tripId":"t_aaaa","name":"지니","relation":"","isOwner":true,"profile":"1","order":1,"updatedAt":"2026-11-28T03:12:44.123Z","deleted":false},
            {"id":"m_minji","tripId":"t_aaaa","name":"민지","relation":"친구","isOwner":false,"profile":"2","order":"2","deleted":false},
            {"id":"m_old","tripId":"t_aaaa","name":"떠남","order":3,"deleted":true,"deletedBy":"지니","deletedAt":"2026-11-29T00:00:00.000Z"}],
 "reservations":[{"id":"r_1","tripId":"t_aaaa","type":"항공권","title":"가는 비행기","flightNo":"KE123","order":1,"photos":"https://a,https://b","deleted":false}],
 "checklist":[{"id":"c_1","tripId":"t_aaaa","title":"여권","group":"개인 짐","assignee":"m_minji","doneBy":"m_minji","order":1,"deleted":false},
              {"id":"c_2","tripId":"t_aaaa","title":"환전","group":"공통","assignee":"각자","doneBy":"m_jini,m_minji","order":2,"deleted":false}],
 "places":[{"id":"p_1","tripId":"t_aaaa","name":"도톤보리","category":"즐길거리","order":1,"deleted":false}],
 "schedule":[{"id":"s_1","tripId":"t_aaaa","day":1,"time":"10:00","placeId":"p_1","order":1,"deleted":false},
             {"id":"s_x","tripId":"t_none","day":1}]
}$hg$::jsonb) - '시트가 보낸 줄';
\echo '== I2 ids·code kept, createdBy kept, cover kept, bad time → now (not null)'
select id, invite_code, data->>'createdBy', data->>'coverImage' is not null, updated_at is not null from public.trips order by id;
\echo '== I3 member ord int, isOwner bool, deleted seat'
select id, ord, data->'isOwner', deleted, user_id is null from public.members order by id;
-- 민지가 새 버전에서 자기 자리를 다시 고름 (자동 다시 묶기와 같은 함수)
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false);
\echo '== I4 claim m_minji ok, load: me m_minji, sees own personal item + common, schedule placeId'
select public.claim_seat('code1234', 'm_minji')->>'memberId';
select public.load_trip('code1234')->>'me',
       (select string_agg(x->>'title', ',' order by x->>'id') from jsonb_array_elements(public.load_trip('code1234')->'checklist') x),
       public.load_trip('code1234')->'schedule'->0->>'placeId',
       public.load_trip('code1234')->'reservations'->0->>'photos';
\echo '== I5 app cannot run import (permission denied)'
\set ON_ERROR_STOP 0
select public._import_sheet('{}');
\set ON_ERROR_STOP 1
reset role;
\echo '== I6 re-import with changed title keeps 민지 claim'
select public._import_sheet('{"trips":[{"id":"t_aaaa","title":"오사카 (수정)","inviteCode":"code1234"}],"members":[{"id":"m_minji","tripId":"t_aaaa","name":"민지","order":2}]}'::jsonb)->'넣은 줄';
select data->>'title' from public.trips where id='t_aaaa';
select user_id from public.members where id='m_minji';
