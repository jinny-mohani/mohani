-- 5단계 · 지우기(C3) 추가분 — Supabase SQL Editor에 붙여넣고 Run 한 번 (여러 번 실행해도 괜찮아요)
-- 전체 내용은 schema.sql과 같아요. 바뀐 것: delete_me(혼자 쓰던 여행 통째로 지우기) · delete_preview(새) · 사진 지우기 권한(새)

-- 나 혼자 쓰던 여행: 내 자리 말고는 계정이 묶인 자리가 없는 여행 (아무도 안 들어온 여행)
-- 지우기 때 이런 여행은 통째로 지워요(사진 포함). 친구가 들어온 여행은 남기고 내 자리만 '떠난 친구'로.
create or replace function public._solo_trip_ids(uid uuid)
returns setof text language sql stable security definer set search_path = public, pg_temp as $$
  select distinct m.trip_id from public.members m
   where m.user_id = uid
     and not exists (select 1 from public.members o
                      where o.trip_id = m.trip_id and o.user_id is not null and o.user_id <> uid)
$$;

-- 사진 지우기 권한 확인용: 나 혼자 쓰던 여행의 사진인가? (지우기 전에 앱이 저장 공간 API로 사진을 지워요)
create or replace function public._is_my_solo_trip(p_trip text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and p_trip in (select public._solo_trip_ids(auth.uid()))
$$;

-- C3 지우기 확인 화면용: 무엇이 지워지고 무엇이 남는지 + 지울 사진 이름
create or replace function public.delete_preview()
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare uid uuid; v_msg text; v_det text;
begin
  uid := public._uid();
  return jsonb_build_object('ok', true,
    'solo', coalesce((select jsonb_agg(t.data->>'title' order by t.data->>'startDate')
                        from public.trips t where t.id in (select public._solo_trip_ids(uid)) and not t.deleted), '[]'::jsonb),
    'shared', (select count(distinct m.trip_id) from public.members m
                where m.user_id = uid and m.trip_id not in (select public._solo_trip_ids(uid))),
    'photos', coalesce((select jsonb_agg(o.name) from storage.objects o
                         where o.bucket_id = 'photos' and split_part(o.name, '/', 1) in (select public._solo_trip_ids(uid))), '[]'::jsonb));
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

create or replace function public.delete_me()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid; s public.members; v_msg text; v_det text; v_solo int;
begin
  uid := public._uid();
  -- ① 나 혼자 쓰던 여행은 통째로 (멤버·예약·체크 리스트·장소·일정은 함께 지워져요)
  with gone as (delete from public.trips where id in (select public._solo_trip_ids(uid)) returning 1)
  select count(*) into v_solo from gone;
  -- ② 친구와 함께 쓰는 여행: 나만 보는 목록은 지우고, 내 자리는 '떠난 친구'로
  for s in select * from public.members where user_id = uid loop
    delete from public.items
     where trip_id = s.trip_id and kind = 'checklist' and public._is_personal(data) and data->>'assignee' = s.id;
    update public.members
       set user_id = null,
           data = data || jsonb_build_object('name', '떠난 친구', 'relation', '', 'intro', '', 'profile', '', 'left', true),
           updated_by = '떠난 친구', updated_at = public._stamp(updated_at)
     where id = s.id;
  end loop;
  -- ③ 계정과 연결 정보(카카오·구글)
  delete from auth.users where id = uid;
  return jsonb_build_object('ok', true, 'soloDeleted', v_solo);
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- 권한: 도우미는 직접 못 부르고, 앱이 부르는 함수는 계정이 있는 사람만
revoke all on function public._solo_trip_ids(uuid) from public, anon, authenticated;
revoke all on function public._is_my_solo_trip(text) from public, anon;
grant execute on function public._is_my_solo_trip(text) to authenticated;
revoke all on function public.delete_preview() from public, anon;
grant execute on function public.delete_preview() to authenticated;
revoke all on function public.delete_me() from public, anon;
grant execute on function public.delete_me() to authenticated;

-- 지우기(5단계): 나 혼자 쓰던 여행의 사진만 지울 수 있어요. 저장 공간 API로 지울 때는 '보기' 권한도 함께 필요해서 같은 범위로 열어요.
drop policy if exists "photos: 혼자 쓰던 여행만 보기" on storage.objects;
create policy "photos: 혼자 쓰던 여행만 보기" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and public._is_my_solo_trip((storage.foldername(name))[1]));
drop policy if exists "photos: 혼자 쓰던 여행만 지우기" on storage.objects;
create policy "photos: 혼자 쓰던 여행만 지우기" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and public._is_my_solo_trip((storage.foldername(name))[1]));
