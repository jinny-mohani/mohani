-- 여행 삭제 추가분 (12.07) — Supabase SQL Editor에 붙여넣고 Run 한 번 (여러 번 실행해도 괜찮아요)
-- 전체 내용은 schema.sql과 같아요. 바뀐 것: 지운 여행을 열면 '여행이 삭제됐어요'(trip_deleted) · set_trip_deleted(새, 개설자만)

create or replace function public._trip_by_code(p_code text)
returns public.trips language plpgsql stable security definer set search_path = public, pg_temp as $$
declare t public.trips;
begin
  if coalesce(trim(p_code), '') = '' then perform public._fail('no_code', '초대 링크가 필요해요.'); end if;
  select * into t from public.trips where invite_code = trim(p_code);
  if not found then perform public._fail('trip_not_found', '여행을 찾을 수 없어요. 초대 링크를 다시 확인해 주세요.'); end if;
  if t.deleted then perform public._fail('trip_deleted', '여행을 만든 친구가 이 여행을 삭제했어요.'); end if;
  return t;
end $$;

-- 여행 삭제(표시만) / 되살리기 (03-4 여행 설정, 12.07). 여행을 만든 사람(개설자 자리를 가진 계정)만
create or replace function public.set_trip_deleted(p_code text, p_deleted boolean default true)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid; t public.trips; me public.members; v_msg text; v_det text;
begin
  uid := public._uid();
  if coalesce(trim(p_code), '') = '' then perform public._fail('no_code', '초대 링크가 필요해요.'); end if;
  select * into t from public.trips where invite_code = trim(p_code) for update;
  if not found or (p_deleted and t.deleted) then perform public._fail('trip_not_found', '여행을 찾을 수 없어요.'); end if;
  select * into me from public.members where trip_id = t.id and user_id = uid and not deleted order by ord nulls last limit 1;
  if not found or not coalesce((me.data->>'isOwner')::boolean, false) then
    perform public._fail('forbidden', '여행을 만든 사람만 삭제할 수 있어요.');
  end if;
  update public.trips
     set deleted = p_deleted,
         deleted_by = case when p_deleted then public._name(me) end, deleted_at = case when p_deleted then now() end,
         updated_by = public._name(me), updated_at = public._stamp(t.updated_at)
   where id = t.id returning * into t;
  return jsonb_build_object('ok', true, 'row', public._trip_json(t));
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

revoke all on function public.set_trip_deleted(text, boolean) from public, anon;
grant execute on function public.set_trip_deleted(text, boolean) to authenticated;
