-- 함께 가요! — Supabase 데이터베이스 (1단계, 12.05)
--
-- 붙여 넣는 곳: Supabase 대시보드 → SQL Editor → New query → 이 파일 전체 → Run
-- 여러 번 실행해도 괜찮아요 (이미 있는 건 고쳐 쓰고, 데이터는 지우지 않아요).
--
-- 구조 (구글 시트 탭과 같은 내용을 3개 표에 담아요)
--   trips   여행정보 탭
--   members 멤버 탭 + 이 자리를 쓰는 계정(user_id)
--   items   예약정보 · 체크 리스트 · 장소 · 일정 탭 (kind 칸으로 구분)
--   종류마다 다른 칸(항공편, 운영시간 …)은 data 칸에 앱이 쓰던 이름 그대로 담아요.
--   그래서 칸이 하나 늘어도 표를 고칠 필요가 없어요 (시트처럼).
--
-- 안전 규칙
--   · 앱은 표를 직접 읽고 쓰지 못하고, 아래 함수로만 주고받아요.
--   · 함수마다 '이 계정이 그 여행에 자리가 있는지'를 먼저 확인해요.
--   · 개인 체크 리스트(개인 짐 · 개인 할 일)는 쓴 사람에게만 보내요.
--   · 함수는 예전 Apps Script와 같은 모양({ ok, … })으로 답해요. 그래서 앱 화면은 그대로 써요.

-- ───────────────────────── 표 ─────────────────────────

create table if not exists public.trips (
  id          text primary key,
  invite_code text not null unique,
  data        jsonb not null default '{}'::jsonb,   -- title, startDate, endDate, destination, coverImage, createdBy
  updated_by  text not null default '',
  updated_at  timestamptz(3) not null default now(),
  deleted     boolean not null default false,
  deleted_by  text,
  deleted_at  timestamptz(3)
);

create table if not exists public.members (
  id          text primary key,
  trip_id     text not null references public.trips(id) on delete cascade,
  user_id     uuid references auth.users(id) on delete set null,  -- 이 자리를 쓰는 계정 (비어 있으면 빈 자리)
  ord         integer,
  data        jsonb not null default '{}'::jsonb,   -- name, relation, intro, isOwner, profile
  updated_by  text not null default '',
  updated_at  timestamptz(3) not null default now(),
  deleted     boolean not null default false,
  deleted_by  text,
  deleted_at  timestamptz(3)
);
create index if not exists members_trip_idx on public.members(trip_id);
create index if not exists members_user_idx on public.members(user_id);

create table if not exists public.items (
  id          text primary key,
  trip_id     text not null references public.trips(id) on delete cascade,
  kind        text not null check (kind in ('reservations', 'checklist', 'places', 'schedule')),
  ord         integer,
  data        jsonb not null default '{}'::jsonb,
  updated_by  text not null default '',
  updated_at  timestamptz(3) not null default now(),
  deleted     boolean not null default false,
  deleted_by  text,
  deleted_at  timestamptz(3)
);
create index if not exists items_trip_idx on public.items(trip_id, kind);

-- 표는 함수로만 다뤄요: 직접 접근은 모두 막고(권한 회수), 서버 규칙(RLS)도 켜 둬요.
alter table public.trips   enable row level security;
alter table public.members enable row level security;
alter table public.items   enable row level security;
revoke all on public.trips, public.members, public.items from anon, authenticated;

-- ───────────────────────── 도우미 ─────────────────────────

-- 추측하기 어려운 무작위 글자 (헷갈리는 0·O·1·l 제외) — 예전 시트와 같은 모양
create or replace function public._random_id(len integer)
returns text language plpgsql volatile set search_path = public, pg_temp as $$
declare
  chars constant text := 'abcdefghijkmnpqrstuvwxyz23456789';
  b bytea := ''::bytea;
  out text := '';
begin
  while length(b) < len loop
    b := b || uuid_send(gen_random_uuid());
  end loop;
  for i in 0 .. len - 1 loop
    out := out || substr(chars, (get_byte(b, i) % 32) + 1, 1);
  end loop;
  return out;
end $$;

-- 앱이 쓰던 시간 모양 (2026-12-05T13:44:11.123Z) 그대로
create or replace function public._ts(t timestamptz)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case when t is null then '' else to_char(t at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') end
$$;

-- 새 수정시간: 지금, 단 예전 값보다 꼭 늦게 (같은 순간 두 번 저장해도 구분되게)
create or replace function public._stamp(prev timestamptz)
returns timestamptz language sql volatile set search_path = public, pg_temp as $$
  select greatest(date_trunc('milliseconds', clock_timestamp()), coalesce(prev, '-infinity'::timestamptz) + interval '1 millisecond')
$$;

-- 앱이 고칠 수 있는 칸 (예전 Code.gs의 TABLES와 같음. id·여행id·수정자 같은 칸은 서버가 관리)
create or replace function public._keys(tbl text)
returns text[] language sql immutable set search_path = public, pg_temp as $$
  select case tbl
    when 'trips' then array['title','startDate','endDate','destination','coverImage']
    when 'members' then array['name','relation','intro','isOwner','profile']
    when 'reservations' then array['type','title','startAt','endAt','address','mapUrl','bookingNo','status','assignee','photos','memo','vendor','cost',
      'direction','fromAirport','fromTerminal','toAirport','toTerminal','duration','airline','flightNo','aircraft','seat',
      'roomType','roomSize','checkInTime','subType','people']
    when 'checklist' then array['title','group','assignee','dueDate','doneBy']
    when 'places' then array['category','name','photos','mapUrl','address','hours','breakTime','waiting','memo','subtitle','phone','parking']
    when 'schedule' then array['day','time','placeId','placeName','transport','memo']
    else array[]::text[]
  end
$$;

create or replace function public._pick(input jsonb, tbl text)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
  from jsonb_each(coalesce(input, '{}'::jsonb)) as e(k, v)
  where k = any(public._keys(tbl))
$$;

-- 앱이 할 수 있는 실수·거절은 이 함수로 알려요: 코드(message) + 사람이 읽을 문장(detail)
create or replace function public._fail(code text, msg text)
returns void language plpgsql set search_path = public, pg_temp as $$
begin
  raise exception using message = code, detail = msg;
end $$;

-- 예외를 앱 모양({ ok:false, error, message })으로
create or replace function public._err(code text, detail text)
returns jsonb language sql immutable set search_path = public, pg_temp as $$
  select case
    when coalesce(detail, '') <> '' then jsonb_build_object('ok', false, 'error', code, 'message', detail)
    else jsonb_build_object('ok', false, 'error', 'server_error', 'message', '잠시 후 다시 시도해 주세요. (' || code || ')')
  end
$$;

create or replace function public._trip_json(t public.trips)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  select t.data || jsonb_build_object(
    'id', t.id, 'inviteCode', t.invite_code,
    'updatedBy', t.updated_by, 'updatedAt', public._ts(t.updated_at),
    'deleted', t.deleted, 'deletedBy', coalesce(t.deleted_by, ''), 'deletedAt', public._ts(t.deleted_at))
$$;

-- 연결된(익명이 아닌) 계정인가? — 연결한 자리는 다른 사람이 가져갈 수 없어요
create or replace function public._is_linked(uid uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select not coalesce(u.is_anonymous, false) from auth.users u where u.id = uid), false)
$$;

create or replace function public._member_json(m public.members)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select m.data || jsonb_build_object(
    'id', m.id, 'tripId', m.trip_id, 'order', m.ord,
    'taken', m.user_id is not null,
    'locked', m.user_id is not null and public._is_linked(m.user_id),
    'mine', m.user_id is not null and m.user_id = auth.uid(),
    'updatedBy', m.updated_by, 'updatedAt', public._ts(m.updated_at),
    'deleted', m.deleted, 'deletedBy', coalesce(m.deleted_by, ''), 'deletedAt', public._ts(m.deleted_at))
$$;

create or replace function public._item_json(i public.items)
returns jsonb language sql stable set search_path = public, pg_temp as $$
  select i.data || jsonb_build_object(
    'id', i.id, 'tripId', i.trip_id, 'order', i.ord,
    'updatedBy', i.updated_by, 'updatedAt', public._ts(i.updated_at),
    'deleted', i.deleted, 'deletedBy', coalesce(i.deleted_by, ''), 'deletedAt', public._ts(i.deleted_at))
$$;

-- 개인 체크 리스트인가? (예전 구분 값은 공통으로 봐요)
create or replace function public._is_personal(d jsonb)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select coalesce(d->>'group', '') in ('개인 짐', '개인 할 일')
$$;

-- 내 화면에 보여도 되는 항목인가? 개인 항목은 쓴 사람(담당 = 내 자리)에게만
create or replace function public._visible(i public.items, me_id text)
returns boolean language sql immutable set search_path = public, pg_temp as $$
  select i.kind <> 'checklist' or not public._is_personal(i.data) or i.data->>'assignee' = me_id
$$;

create or replace function public._uid()
returns uuid language plpgsql stable set search_path = public, pg_temp as $$
declare uid uuid := auth.uid();
begin
  if uid is null then perform public._fail('not_signed_in', '잠시 후 다시 시도해 주세요. (로그인 준비 중)'); end if;
  return uid;
end $$;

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

-- 이 여행에서 내 자리. 없으면 거절 (자리를 고르기 전에는 내용을 볼 수 없어요)
create or replace function public._my_seat(p_trip text)
returns public.members language plpgsql stable security definer set search_path = public, pg_temp as $$
declare m public.members;
begin
  select * into m from public.members
   where trip_id = p_trip and user_id = public._uid() and not deleted
   order by ord nulls last limit 1;
  if not found then perform public._fail('not_member', '먼저 이 여행에서 내 자리를 골라 주세요.'); end if;
  return m;
end $$;

create or replace function public._name(m public.members)
returns text language sql immutable set search_path = public, pg_temp as $$
  select coalesce(nullif(m.data->>'name', ''), '친구')
$$;

create or replace function public._prefix(tbl text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case tbl when 'members' then 'm_' when 'reservations' then 'r_' when 'checklist' then 'c_'
                  when 'places' then 'p_' when 'schedule' then 's_' else 'x_' end
$$;

-- 여행 날짜가 줄면 빠진 Day의 일정을 마지막 Day 끝으로 옮겨요 (예전 clampScheduleDays_)
create or replace function public._clamp_schedule(p_trip text, p_days integer, p_by text)
returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare last_max integer; n integer := 0; r record;
begin
  if p_days is null or p_days < 1 then return 0; end if;
  select coalesce(max(ord), 0) into last_max from public.items
   where trip_id = p_trip and kind = 'schedule' and (data->>'day')::numeric = p_days;
  for r in
    select id, updated_at from public.items
     where trip_id = p_trip and kind = 'schedule' and (data->>'day') ~ '^\d+(\.\d+)?$' and (data->>'day')::numeric > p_days
     order by (data->>'day')::numeric, ord nulls first
  loop
    n := n + 1;
    update public.items
       set data = jsonb_set(data, '{day}', to_jsonb(p_days)), ord = last_max + n,
           updated_by = p_by, updated_at = public._stamp(r.updated_at)
     where id = r.id;
  end loop;
  return n;
end $$;

-- ───────────────────────── 들어오기 ─────────────────────────

-- 초대 링크를 열었을 때: 여행 요약과 자리 목록 (B1 · B5)
create or replace function public.trip_preview(p_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips; v_msg text; v_det text;
begin
  perform public._uid();
  t := public._trip_by_code(p_code);
  return jsonb_build_object('ok', true,
    'trip', jsonb_build_object('title', t.data->'title', 'startDate', t.data->'startDate', 'endDate', t.data->'endDate',
                               'destination', t.data->'destination', 'coverImage', t.data->'coverImage', 'createdBy', t.data->'createdBy'),
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'id', m.id, 'name', m.data->'name', 'relation', m.data->'relation', 'profile', m.data->'profile',
        'isOwner', m.data->'isOwner', 'order', m.ord,
        'taken', m.user_id is not null,
        'locked', m.user_id is not null and public._is_linked(m.user_id),
        'mine', m.user_id = auth.uid()) order by m.ord nulls last)
      from public.members m where m.trip_id = t.id and not m.deleted), '[]'::jsonb));
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- 자리 고르기 (B1). 빈 자리, 또는 연결 안 한 계정의 자리(확인 후 p_takeover = true)만 (B5)
create or replace function public.claim_seat(p_code text, p_member_id text, p_takeover boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips; m public.members; uid uuid; v_msg text; v_det text;
begin
  uid := public._uid();
  t := public._trip_by_code(p_code);
  select * into m from public.members where id = p_member_id and trip_id = t.id and not deleted for update;
  if not found then perform public._fail('not_found', '이 자리를 찾을 수 없어요.'); end if;
  if m.user_id is not null and m.user_id <> uid then
    if public._is_linked(m.user_id) then
      perform public._fail('seat_locked', public._name(m) || '님이 계정을 연결한 자리라 고를 수 없어요.');
    elsif not p_takeover then
      perform public._fail('seat_taken', '다른 폰에서 쓰던 자리예요.');
    end if;
  end if;
  update public.members set user_id = null where trip_id = t.id and user_id = uid and id <> m.id;
  update public.members set user_id = uid where id = m.id;
  return jsonb_build_object('ok', true, 'memberId', m.id);
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- '목록에 내가 없어요' → 새 멤버로 참여 (B2)
create or replace function public.join_as_new(p_code text, p_member jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips; uid uuid; m public.members; d jsonb; v_msg text; v_det text;
begin
  uid := public._uid();
  t := public._trip_by_code(p_code);
  d := public._pick(p_member, 'members') || jsonb_build_object('isOwner', false);
  if coalesce(trim(d->>'name'), '') = '' then perform public._fail('invalid', '이름을 입력해 주세요.'); end if;
  update public.members set user_id = null where trip_id = t.id and user_id = uid;
  insert into public.members (id, trip_id, user_id, ord, data, updated_by, updated_at)
  values ('m_' || public._random_id(8), t.id, uid,
          (select coalesce(max(ord), 0) + 1 from public.members where trip_id = t.id),
          d, d->>'name', public._stamp(null))
  returning * into m;
  return jsonb_build_object('ok', true, 'row', public._member_json(m), 'memberId', m.id);
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- 내 여행 목록 (02 · B6): 내 자리가 있는 여행들
create or replace function public.my_trips()
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid; v_msg text; v_det text;
begin
  uid := public._uid();
  return jsonb_build_object('ok', true, 'trips', coalesce((
    select jsonb_agg(jsonb_build_object(
      'code', t.invite_code, 'memberId', s.id,
      'trip', public._trip_json(t),
      'members', coalesce((select jsonb_agg(public._member_json(m) order by m.ord nulls last)
                           from public.members m where m.trip_id = t.id and not m.deleted), '[]'::jsonb)))
    from public.members s join public.trips t on t.id = s.trip_id
    where s.user_id = uid and not s.deleted and not t.deleted), '[]'::jsonb));
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- ───────────────────────── 읽기 ─────────────────────────

-- 여행 하나의 전체 데이터 (예전 load). 삭제된 항목도 보내요(최근 삭제). 남의 개인 항목은 빼요.
create or replace function public.load_trip(p_code text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips; me public.members; v_msg text; v_det text;
begin
  t := public._trip_by_code(p_code);
  me := public._my_seat(t.id);
  return jsonb_build_object('ok', true, 'serverTime', public._ts(now()), 'me', me.id,
    'trip', public._trip_json(t),
    'members', coalesce((select jsonb_agg(public._member_json(m) order by m.ord nulls last)
                         from public.members m where m.trip_id = t.id), '[]'::jsonb),
    'reservations', public._items_json(t.id, 'reservations', me.id),
    'checklist', public._items_json(t.id, 'checklist', me.id),
    'places', public._items_json(t.id, 'places', me.id),
    'schedule', public._items_json(t.id, 'schedule', me.id));
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

create or replace function public._items_json(p_trip text, p_kind text, me_id text)
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(public._item_json(i) order by i.ord nulls last, i.id), '[]'::jsonb)
  from public.items i where i.trip_id = p_trip and i.kind = p_kind and public._visible(i, me_id)
$$;

-- ───────────────────────── 쓰기 ─────────────────────────

-- 새 여행 (13). 개설자 자리(isOwner, 없으면 첫 번째)는 만든 계정에 바로 묶어요 (A2)
create or replace function public.create_trip(p_trip jsonb, p_members jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid; t public.trips; d jsonb; owner_idx integer; by_name text; i integer := 0; m jsonb;
        stamp timestamptz; out_members jsonb := '[]'::jsonb; row_m public.members; v_msg text; v_det text;
begin
  uid := public._uid();
  d := public._pick(p_trip, 'trips');
  if coalesce(trim(d->>'title'), '') = '' then perform public._fail('invalid', '여행 이름을 입력해 주세요.'); end if;
  if coalesce(d->>'startDate', '') <> '' and coalesce(d->>'endDate', '') <> ''
     and (d->>'endDate')::date < (d->>'startDate')::date then
    perform public._fail('invalid', '끝나는 날이 시작일보다 빨라요.');
  end if;
  select coalesce(min(idx) - 1, 0) into owner_idx
    from jsonb_array_elements(coalesce(p_members, '[]'::jsonb)) with ordinality as e(v, idx)
   where (v->>'isOwner')::boolean is true;
  by_name := coalesce(p_members->owner_idx->>'name', '');
  stamp := public._stamp(null);
  insert into public.trips (id, invite_code, data, updated_by, updated_at)
  values ('t_' || public._random_id(8), public._random_id(20), d || jsonb_build_object('createdBy', by_name), by_name, stamp)
  returning * into t;
  for m in select v from jsonb_array_elements(coalesce(p_members, '[]'::jsonb)) as e(v) loop
    insert into public.members (id, trip_id, user_id, ord, data, updated_by, updated_at)
    values ('m_' || public._random_id(8), t.id, case when i = owner_idx then uid end, i + 1,
            public._pick(m, 'members') || jsonb_build_object('isOwner', i = owner_idx), by_name, stamp)
    returning * into row_m;
    out_members := out_members || public._member_json(row_m);
    i := i + 1;
  end loop;
  return jsonb_build_object('ok', true, 'trip', public._trip_json(t), 'members', out_members, 'code', t.invite_code);
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- 항목 추가·수정 (예전 save). 내가 불러온 뒤 다른 사람이 먼저 고쳤으면 conflict + 지금 내용
create or replace function public.save_row(p_code text, p_table text, p_row jsonb, p_base text default null, p_force boolean default false)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips; me public.members; by_name text; d jsonb; cur_i public.items; cur_m public.members;
        new_i public.items; new_m public.members; moved integer; v_msg text; v_det text;
begin
  if p_table not in ('trips', 'members', 'reservations', 'checklist', 'places', 'schedule') then
    perform public._fail('invalid', '알 수 없는 탭이에요: ' || coalesce(p_table, ''));
  end if;
  t := public._trip_by_code(p_code);
  me := public._my_seat(t.id);
  by_name := public._name(me);
  d := public._pick(p_row, p_table);

  -- 여행 정보
  if p_table = 'trips' then
    select * into t from public.trips where id = t.id for update;
    if not p_force and public._ts(t.updated_at) <> coalesce(p_base, '') then
      return jsonb_build_object('ok', false, 'error', 'conflict',
        'message', coalesce(nullif(t.updated_by, ''), '다른 친구') || '님이 먼저 수정했어요.', 'current', public._trip_json(t));
    end if;
    d := t.data || d;
    if coalesce(d->>'startDate', '') <> '' and coalesce(d->>'endDate', '') <> ''
       and (d->>'endDate')::date < (d->>'startDate')::date then
      perform public._fail('invalid', '끝나는 날이 시작일보다 빨라요.');
    end if;
    update public.trips set data = d, updated_by = by_name, updated_at = public._stamp(t.updated_at)
     where id = t.id returning * into t;
    moved := 0;
    if coalesce(d->>'startDate', '') <> '' and coalesce(d->>'endDate', '') <> '' then
      moved := public._clamp_schedule(t.id, (d->>'endDate')::date - (d->>'startDate')::date + 1, by_name);
    end if;
    return jsonb_build_object('ok', true, 'row', public._trip_json(t), 'movedSchedule', moved);
  end if;

  -- 멤버
  if p_table = 'members' then
    if d ? 'isOwner' then d := d - 'isOwner'; end if;  -- 개설자 표시는 바꾸지 않아요
    select * into cur_m from public.members where id = p_row->>'id' for update;
    if found then
      if cur_m.trip_id <> t.id then perform public._fail('forbidden', '다른 여행의 항목이에요.'); end if;
      if not p_force and public._ts(cur_m.updated_at) <> coalesce(p_base, '') then
        return jsonb_build_object('ok', false, 'error', 'conflict',
          'message', coalesce(nullif(cur_m.updated_by, ''), '다른 친구') || '님이 먼저 수정했어요.', 'current', public._member_json(cur_m));
      end if;
      update public.members set data = data || d, ord = coalesce((p_row->>'order')::integer, ord),
             updated_by = by_name, updated_at = public._stamp(cur_m.updated_at)
       where id = cur_m.id returning * into new_m;
      return jsonb_build_object('ok', true, 'row', public._member_json(new_m));
    end if;
    insert into public.members (id, trip_id, ord, data, updated_by, updated_at)
    values (coalesce(nullif(p_row->>'id', ''), 'm_' || public._random_id(8)), t.id,
            coalesce((p_row->>'order')::integer, (select coalesce(max(ord), 0) + 1 from public.members where trip_id = t.id)),
            d || jsonb_build_object('isOwner', false), by_name, public._stamp(null))
    returning * into new_m;
    return jsonb_build_object('ok', true, 'row', public._member_json(new_m), 'created', true);
  end if;

  -- 예약 · 체크 리스트 · 장소 · 일정
  select * into cur_i from public.items where id = p_row->>'id' for update;
  if found then
    if cur_i.trip_id <> t.id or cur_i.kind <> p_table then perform public._fail('forbidden', '다른 여행의 항목이에요.'); end if;
    if not public._visible(cur_i, me.id) then perform public._fail('not_found', '항목을 찾을 수 없어요.'); end if;
    if not p_force and public._ts(cur_i.updated_at) <> coalesce(p_base, '') then
      return jsonb_build_object('ok', false, 'error', 'conflict',
        'message', coalesce(nullif(cur_i.updated_by, ''), '다른 친구') || '님이 먼저 수정했어요.', 'current', public._item_json(cur_i));
    end if;
    d := cur_i.data || d;
    if p_table = 'checklist' and public._is_personal(d) then d := d || jsonb_build_object('assignee', me.id); end if;
    update public.items set data = d, ord = coalesce((p_row->>'order')::integer, ord),
           updated_by = by_name, updated_at = public._stamp(cur_i.updated_at)
     where id = cur_i.id returning * into new_i;
    return jsonb_build_object('ok', true, 'row', public._item_json(new_i));
  end if;

  if p_table = 'checklist' and public._is_personal(d) then d := d || jsonb_build_object('assignee', me.id); end if;
  insert into public.items (id, trip_id, kind, ord, data, updated_by, updated_at)
  values (coalesce(nullif(p_row->>'id', ''), public._prefix(p_table) || public._random_id(8)), t.id, p_table,
          coalesce((p_row->>'order')::integer,
                   (select coalesce(max(ord), 0) + 1 from public.items where trip_id = t.id and kind = p_table)),
          d, by_name, public._stamp(null))
  returning * into new_i;
  return jsonb_build_object('ok', true, 'row', public._item_json(new_i), 'created', true);
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- 삭제(표시만) / 되살리기 (예전 delete · restore)
create or replace function public.set_deleted(p_code text, p_table text, p_id text, p_deleted boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips; me public.members; by_name text; cur_i public.items; cur_m public.members; v_msg text; v_det text;
begin
  if p_table not in ('members', 'reservations', 'checklist', 'places', 'schedule') then
    perform public._fail('invalid', '이 항목은 지울 수 없어요.');
  end if;
  t := public._trip_by_code(p_code);
  me := public._my_seat(t.id);
  by_name := public._name(me);
  if p_table = 'members' then
    select * into cur_m from public.members where id = p_id and trip_id = t.id for update;
    if not found then perform public._fail('not_found', '항목을 찾을 수 없어요.'); end if;
    update public.members set deleted = p_deleted,
           deleted_by = case when p_deleted then by_name end, deleted_at = case when p_deleted then now() end,
           updated_by = by_name, updated_at = public._stamp(cur_m.updated_at)
     where id = p_id returning * into cur_m;
    return jsonb_build_object('ok', true, 'row', public._member_json(cur_m));
  end if;
  select * into cur_i from public.items where id = p_id and trip_id = t.id and kind = p_table for update;
  if not found or not public._visible(cur_i, me.id) then perform public._fail('not_found', '항목을 찾을 수 없어요.'); end if;
  update public.items set deleted = p_deleted,
         deleted_by = case when p_deleted then by_name end, deleted_at = case when p_deleted then now() end,
         updated_by = by_name, updated_at = public._stamp(cur_i.updated_at)
   where id = p_id returning * into cur_i;
  return jsonb_build_object('ok', true, 'row', public._item_json(cur_i));
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- 체크 리스트 완료 표시. '각자' 일은 내 자리 id로, 아니면 한 명만 (예전 toggle_done)
create or replace function public.toggle_done(p_code text, p_id text, p_done boolean)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips; me public.members; cur public.items; done text[]; v_msg text; v_det text;
begin
  t := public._trip_by_code(p_code);
  me := public._my_seat(t.id);
  select * into cur from public.items where id = p_id and trip_id = t.id and kind = 'checklist' for update;
  if not found or not public._visible(cur, me.id) then perform public._fail('not_found', '항목을 찾을 수 없어요.'); end if;
  done := coalesce(array_remove(string_to_array(coalesce(cur.data->>'doneBy', ''), ','), ''), array[]::text[]);
  if cur.data->>'assignee' = '각자' then
    done := array_remove(done, me.id);
    if p_done then done := done || me.id; end if;
  else
    done := case when p_done then array[me.id] else array[]::text[] end;
  end if;
  update public.items set data = jsonb_set(data, '{doneBy}', to_jsonb(array_to_string(done, ','))),
         updated_by = public._name(me), updated_at = public._stamp(cur.updated_at)
   where id = p_id returning * into cur;
  return jsonb_build_object('ok', true, 'row', public._item_json(cur));
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
end $$;

-- 순서 바꾸기. 일정이면 p_day로 그 Day로 옮겨요 (예전 reorder)
create or replace function public.reorder(p_code text, p_table text, p_ids text[], p_day integer default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare t public.trips; me public.members; by_name text; cur public.items; out_rows jsonb := '[]'::jsonb; i integer := 0; x text;
        v_msg text; v_det text;
begin
  if p_table not in ('members', 'reservations', 'checklist', 'places', 'schedule') then
    perform public._fail('invalid', '순서를 바꿀 수 없는 탭이에요.');
  end if;
  t := public._trip_by_code(p_code);
  me := public._my_seat(t.id);
  by_name := public._name(me);
  foreach x in array coalesce(p_ids, array[]::text[]) loop
    i := i + 1;
    if p_table = 'members' then
      update public.members set ord = i, updated_by = by_name, updated_at = public._stamp(updated_at)
       where id = x and trip_id = t.id;
      continue;
    end if;
    select * into cur from public.items where id = x and trip_id = t.id and kind = p_table for update;
    if not found or not public._visible(cur, me.id) then continue; end if;
    update public.items
       set ord = i,
           data = case when p_table = 'schedule' and p_day is not null then jsonb_set(data, '{day}', to_jsonb(p_day)) else data end,
           updated_by = by_name, updated_at = public._stamp(cur.updated_at)
     where id = x returning * into cur;
    out_rows := out_rows || public._item_json(cur);
  end loop;
  return jsonb_build_object('ok', true, 'rows', out_rows);
exception when others then
  get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
  return public._err(v_msg, v_det);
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

-- 내 정보 지우기 / 계정 삭제 (C3). 같이 쓴 글은 남기고, 내 자리는 '떠난 친구'로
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

-- 사진 올리기 권한 확인용: 이 여행에 내 자리가 있나?
create or replace function public._is_member_trip(p_trip text)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.members where trip_id = p_trip and user_id = auth.uid() and not deleted)
$$;

-- ───────────────────────── 6단계 · 시트 데이터 옮기기 ─────────────────────────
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

-- ───────────────────────── 함수 권한 ─────────────────────────
-- 도우미(_로 시작)는 아무도 직접 부를 수 없고, 앱이 부르는 함수는 계정이 있는 사람(보이지 않는 계정 포함)만

do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname in (
       '_random_id','_ts','_stamp','_keys','_pick','_fail','_err','_trip_json','_is_linked','_member_json','_item_json',
       '_is_personal','_visible','_uid','_trip_by_code','_my_seat','_name','_prefix','_clamp_schedule','_items_json','_is_member_trip',
       '_solo_trip_ids','_is_my_solo_trip','_parse_ts','_int','_bool','_import_sheet',
       'trip_preview','claim_seat','join_as_new','my_trips','load_trip','create_trip','save_row','set_deleted','toggle_done','reorder','delete_me','delete_preview','set_trip_deleted')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    if left(f.proname, 1) = '_' then
      execute format('revoke all on function %s from authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- 사진 권한 확인은 저장 공간 규칙에서 부르므로 계정이 있는 사람에게 열어 둬요 (참/거짓만 돌려줘요)
grant execute on function public._is_member_trip(text) to authenticated;
grant execute on function public._is_my_solo_trip(text) to authenticated;

-- ───────────────────────── 사진 저장 공간 ─────────────────────────
-- 'photos' 통: 주소를 아는 사람은 볼 수 있고(지금의 구글 드라이브 '링크가 있는 사람'과 같음),
-- 올리기는 그 여행의 멤버만. 파일 이름은 '여행id/무작위.jpg'

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 8388608, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "photos: 멤버만 올리기" on storage.objects;
create policy "photos: 멤버만 올리기" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'photos' and public._is_member_trip((storage.foldername(name))[1]));

-- 지우기(5단계): 나 혼자 쓰던 여행의 사진만 지울 수 있어요. 저장 공간 API로 지울 때는 '보기' 권한도 함께 필요해서 같은 범위로 열어요.
drop policy if exists "photos: 혼자 쓰던 여행만 보기" on storage.objects;
create policy "photos: 혼자 쓰던 여행만 보기" on storage.objects
  for select to authenticated
  using (bucket_id = 'photos' and public._is_my_solo_trip((storage.foldername(name))[1]));
drop policy if exists "photos: 혼자 쓰던 여행만 지우기" on storage.objects;
create policy "photos: 혼자 쓰던 여행만 지우기" on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and public._is_my_solo_trip((storage.foldername(name))[1]));
