-- 6단계 · 시트 데이터 옮기기 준비 — Supabase SQL Editor에 붙여넣고 Run 한 번 (여러 번 실행해도 괜찮아요)
-- 전체 내용은 schema.sql과 같아요. 새로 생기는 것: _import_sheet (시트 내용 넣기, SQL Editor에서만 실행 가능)

-- 시트(Apps Script의 exportForSupabase)가 만든 파일을 SQL Editor에 붙여 넣으면 이 함수가 실행돼요.
-- 앱에서는 부를 수 없어요(권한 없음). SQL Editor(관리자)만.
-- · id와 초대 코드를 그대로 써요 → 예전 초대 링크, 개인 체크 리스트 담당, 일정의 장소 연결이 그대로 이어져요.
-- · 여러 번 넣어도 괜찮아요: 같은 id는 시트 내용으로 고쳐 쓰고, 이미 자리를 고른 계정(user_id)은 그대로 둬요.

-- 시트의 시간 글자 → 시간 (읽을 수 없으면 비움)
create or replace function public._parse_ts(v text)
returns timestamptz language plpgsql stable set search_path = public, pg_temp as $$
begin
  if coalesce(trim(v), '') = '' then return null; end if;
  return trim(v)::timestamptz;
exception when others then
  return null;
end $$;

-- 순서 칸 → 정수 (비었거나 글자면 비움)
create or replace function public._int(v jsonb)
returns integer language sql immutable set search_path = public, pg_temp as $$
  select case
    when jsonb_typeof(v) = 'number' then round((v #>> '{}')::numeric)::integer
    when jsonb_typeof(v) = 'string' and trim(v #>> '{}') ~ '^-?\d+(\.\d+)?$' then round(trim(v #>> '{}')::numeric)::integer
  end
$$;

-- 체크박스 칸 → 참/거짓
create or replace function public._bool(v jsonb)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select coalesce(v = 'true'::jsonb or upper(trim(v #>> '{}')) = 'TRUE', false)
$$;

create or replace function public._import_sheet(p jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare r jsonb; k text; n integer; counts jsonb := '{}'::jsonb; skipped integer := 0;
begin
  -- 여행
  n := 0;
  for r in select v from jsonb_array_elements(coalesce(p->'trips', '[]'::jsonb)) as e(v) loop
    if coalesce(r->>'id', '') = '' or coalesce(trim(r->>'inviteCode'), '') = '' then skipped := skipped + 1; continue; end if;
    insert into public.trips as t (id, invite_code, data, updated_by, updated_at, deleted, deleted_by, deleted_at)
    values (r->>'id', trim(r->>'inviteCode'),
            public._pick(r, 'trips') || jsonb_build_object('createdBy', coalesce(r->>'createdBy', '')),
            coalesce(r->>'updatedBy', ''), coalesce(public._parse_ts(r->>'updatedAt'), now()),
            public._bool(r->'deleted'), nullif(r->>'deletedBy', ''), public._parse_ts(r->>'deletedAt'))
    on conflict (id) do update set invite_code = excluded.invite_code, data = excluded.data,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at,
      deleted = excluded.deleted, deleted_by = excluded.deleted_by, deleted_at = excluded.deleted_at;
    n := n + 1;
  end loop;
  counts := counts || jsonb_build_object('trips', n);

  -- 멤버 (자리를 고른 계정 user_id는 건드리지 않아요)
  n := 0;
  for r in select v from jsonb_array_elements(coalesce(p->'members', '[]'::jsonb)) as e(v) loop
    if coalesce(r->>'id', '') = '' or not exists (select 1 from public.trips where id = r->>'tripId') then skipped := skipped + 1; continue; end if;
    insert into public.members as m (id, trip_id, ord, data, updated_by, updated_at, deleted, deleted_by, deleted_at)
    values (r->>'id', r->>'tripId', public._int(r->'order'),
            public._pick(r, 'members') || jsonb_build_object('isOwner', public._bool(r->'isOwner')),
            coalesce(r->>'updatedBy', ''), coalesce(public._parse_ts(r->>'updatedAt'), now()),
            public._bool(r->'deleted'), nullif(r->>'deletedBy', ''), public._parse_ts(r->>'deletedAt'))
    on conflict (id) do update set ord = excluded.ord, data = excluded.data,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at,
      deleted = excluded.deleted, deleted_by = excluded.deleted_by, deleted_at = excluded.deleted_at;
    n := n + 1;
  end loop;
  counts := counts || jsonb_build_object('members', n);

  -- 예약 · 체크 리스트 · 장소 · 일정
  foreach k in array array['reservations', 'checklist', 'places', 'schedule'] loop
    n := 0;
    for r in select v from jsonb_array_elements(coalesce(p->k, '[]'::jsonb)) as e(v) loop
      if coalesce(r->>'id', '') = '' or not exists (select 1 from public.trips where id = r->>'tripId') then skipped := skipped + 1; continue; end if;
      insert into public.items as i (id, trip_id, kind, ord, data, updated_by, updated_at, deleted, deleted_by, deleted_at)
      values (r->>'id', r->>'tripId', k, public._int(r->'order'), public._pick(r, k),
              coalesce(r->>'updatedBy', ''), coalesce(public._parse_ts(r->>'updatedAt'), now()),
              public._bool(r->'deleted'), nullif(r->>'deletedBy', ''), public._parse_ts(r->>'deletedAt'))
      on conflict (id) do update set ord = excluded.ord, data = excluded.data,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at,
        deleted = excluded.deleted, deleted_by = excluded.deleted_by, deleted_at = excluded.deleted_at;
      n := n + 1;
    end loop;
    counts := counts || jsonb_build_object(k, n);
  end loop;

  return jsonb_build_object('ok', true, '넣은 줄', counts, '건너뛴 줄', skipped,
                            '시트가 보낸 줄', p->'counts');
end $$;

-- 앱(로그인한 사람·익명)은 이 함수들을 부를 수 없어요
revoke all on function public._parse_ts(text) from public, anon, authenticated;
revoke all on function public._int(jsonb) from public, anon, authenticated;
revoke all on function public._bool(jsonb) from public, anon, authenticated;
revoke all on function public._import_sheet(jsonb) from public, anon, authenticated;
