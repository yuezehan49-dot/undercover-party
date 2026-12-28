create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[0-9]{6}$'),
  status text not null check (status in ('lobby','playing','finished')),
  host_player_id uuid not null,
  config jsonb not null,
  created_at timestamptz not null default now()
);

create table public.players (
  id uuid primary key,
  room_id uuid not null references public.rooms,
  name text not null,
  is_bot boolean not null,
  is_host boolean not null,
  seat integer not null check (seat between 0 and 7),
  alive boolean not null,
  role text check (role in ('civilian','undercover')),
  word text,
  token text unique, -- digest only
  created_at timestamptz not null default now(),
  unique (room_id, seat)
);
alter table public.rooms add foreign key (host_player_id) references public.players deferrable initially deferred;

create table public.rounds (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms,
  round_no integer not null,
  phase text not null,
  current_seat integer,
  result jsonb,
  created_at timestamptz not null default now(),
  unique (room_id, round_no)
);
create table public.descriptions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms,
  round_no integer not null,
  player_id uuid not null references public.players,
  content text not null,
  violation boolean not null,
  created_at timestamptz not null default now(),
  unique (room_id, round_no, player_id)
);
create table public.votes (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms,
  round_no integer not null,
  voter_id uuid not null references public.players,
  target_id uuid not null references public.players,
  created_at timestamptz not null default now(),
  unique (room_id, round_no, voter_id)
);
create table public.events (
  id bigserial primary key,
  room_id uuid not null references public.rooms,
  seq integer not null,
  type text not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  unique (room_id, seq)
);
create table public.reports (
  room_id uuid primary key references public.rooms,
  content jsonb not null,
  created_at timestamptz not null default now()
);

-- Anonymous Auth UUIDs identify human seats. Only the trusted API can read snapshots or tokens.
alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.rounds enable row level security;
alter table public.descriptions enable row level security;
alter table public.votes enable row level security;
alter table public.events enable row level security;
alter table public.reports enable row level security;
revoke all on public.rooms, public.players, public.rounds, public.descriptions, public.votes,
  public.events, public.reports from public, anon, authenticated;
grant select (id, room_id, name, is_bot, is_host, seat, alive, role, word) on public.players to authenticated;
create policy own_hand on public.players for select to authenticated using (id = (select auth.uid()));

create function public.read_room(p_code text) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('revision', e.seq, 'state', e.payload,
    'credentials', (select jsonb_object_agg(id, token) from players where room_id = r.id and token is not null))
  from rooms r join events e on e.room_id = r.id
  where r.code = p_code order by e.seq desc limit 1
$$;

-- A revision check and all projections share a transaction, even across serverless workers.
create function public.write_room(p_expected int, p_kind text, p_state jsonb, p_credentials jsonb)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare
  g jsonb := p_state->'game';
  code_ text := g->>'roomCode';
  phase_ text := g->>'phase';
  n int := (g->>'round')::int;
  rid uuid;
  item jsonb;
begin
  perform pg_advisory_xact_lock(hashtext(code_));
  select id into rid from rooms where code = code_;
  if rid is null then
    if p_expected <> 0 then return false; end if;
    insert into rooms(code, status, host_player_id, config)
      values (code_, 'lobby', (g#>>'{players,0,id}')::uuid, g->'config') returning id into rid;
  elsif p_expected <> (select max(seq) from events where room_id = rid) then
    return false;
  end if;

  update rooms set status = case phase_ when 'lobby' then 'lobby' when 'game_over' then 'finished'
    else 'playing' end where id = rid;
  for item in select jsonb_array_elements(g->'players') loop
    insert into players(id, room_id, name, is_bot, is_host, seat, alive, role, word, token)
      values ((item->>'id')::uuid, rid, item->>'name', (item->>'isBot')::boolean, item->>'seat' = '0',
        (item->>'seat')::int, (item->>'alive')::boolean,
        case when item->>'word' <> '' then item->>'role' end, nullif(item->>'word',''), p_credentials->>(item->>'id'))
      on conflict (id) do update set alive = excluded.alive, role = excluded.role, word = excluded.word;
  end loop;
  if n > 0 then
    insert into rounds(room_id, round_no, phase, current_seat, result) values
      (rid, n, phase_, (g->>'currentPlayerSeat')::int, jsonb_build_object('winner',g->'winner','revote',g->'isRevote'))
      on conflict (room_id, round_no) do update set phase = excluded.phase,
        current_seat = excluded.current_seat, result = excluded.result;
    insert into descriptions(room_id, round_no, player_id, content, violation)
      select rid, n, (g->'players'->((d->>'seat')::int)->>'id')::uuid, d->>'content', (d->>'violation')::boolean
      from jsonb_array_elements(g->'descriptions') d on conflict do nothing;
    -- Current ballot only. Previous ballots remain in the private event history.
    if phase_ = 'voting' and jsonb_array_length(g->'votes') = 0 then
      delete from votes where room_id = rid and round_no = n;
    end if;
    insert into votes(room_id, round_no, voter_id, target_id)
      select rid, n, (g->'players'->((v->>'seat')::int)->>'id')::uuid,
        (g->'players'->((v->>'targetSeat')::int)->>'id')::uuid
      from jsonb_array_elements(g->'votes') v on conflict do nothing;
  end if;
  if phase_ = 'game_over' and g->>'report' is not null then
    insert into reports(room_id, content) values (rid, g->'report') on conflict do nothing;
  end if;
  insert into events(room_id, seq, type, payload) values (rid, p_expected + 1, p_kind, p_state);
  return true;
end $$;
revoke all on function public.read_room(text), public.write_room(int,text,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.read_room(text), public.write_room(int,text,jsonb,jsonb) to service_role;
