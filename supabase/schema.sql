-- ============================================================
-- Putzplan – Datenbank-Schema für Supabase
-- Einmal komplett im Supabase SQL Editor ausführen.
-- ============================================================

-- Mitglieder (du + Lilly). Werden automatisch angelegt, sobald
-- ein User unter Authentication → Users erstellt wird.
create table if not exists public.members (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#257de0',
  created_at timestamptz not null default now()
);

create table if not exists public.rooms (
  id serial primary key,
  name text not null,
  icon text not null default '🧽',
  sort int not null default 0
);

create table if not exists public.tasks (
  id serial primary key,
  room_id int not null references public.rooms(id) on delete cascade,
  section text,
  title text not null,
  interval_days int,            -- null = jedes Mal, sonst nur fällig alle X Tage
  sort int not null default 0,
  archived boolean not null default false
);

create table if not exists public.sessions (
  id uuid primary key default gen_random_uuid(),
  room_id int not null references public.rooms(id) on delete cascade,
  member_id uuid not null references public.members(id) on delete cascade,
  done_at timestamptz not null default now(),
  due_count int not null,        -- wie viele To-dos waren fällig
  due_done int not null,         -- davon erledigt
  extra_done int not null default 0, -- nicht fällige Extras erledigt
  note text
);
create index if not exists sessions_done_at_idx on public.sessions(done_at);

create table if not exists public.session_tasks (
  session_id uuid not null references public.sessions(id) on delete cascade,
  task_id int not null references public.tasks(id) on delete cascade,
  primary key (session_id, task_id)
);

create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  day date not null,
  room_ids int[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (member_id, day)
);

create table if not exists public.push_subscriptions (
  endpoint text primary key,
  member_id uuid not null references public.members(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- ---------- Zugriff nur für Mitglieder ----------
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where id = auth.uid());
$$;

alter table public.members enable row level security;
alter table public.rooms enable row level security;
alter table public.tasks enable row level security;
alter table public.sessions enable row level security;
alter table public.session_tasks enable row level security;
alter table public.plans enable row level security;
alter table public.push_subscriptions enable row level security;

drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (public.is_member());
drop policy if exists members_update_self on public.members;
create policy members_update_self on public.members for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['rooms','tasks','sessions','session_tasks','plans'] loop
    execute format('drop policy if exists %I_all on public.%I', t, t);
    execute format('create policy %I_all on public.%I for all to authenticated using (public.is_member()) with check (public.is_member())', t, t);
  end loop;
end $$;

drop policy if exists push_own on public.push_subscriptions;
create policy push_own on public.push_subscriptions for all to authenticated
  using (member_id = auth.uid()) with check (member_id = auth.uid() and public.is_member());

-- ---------- Neue User automatisch als Mitglied eintragen ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from public.members;
  if n >= 2 then return new; end if;  -- nur die ersten zwei Accounts bekommen Zugriff
  insert into public.members (id, name, color)
  values (new.id,
          initcap(split_part(new.email, '@', 1)),
          case when n = 0 then '#257de0' else '#f47230' end)
  on conflict (id) do nothing;
  return new;
end $$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Bereits vorhandene User nachtragen
insert into public.members (id, name, color)
select u.id, initcap(split_part(u.email, '@', 1)),
       case when row_number() over (order by u.created_at) = 1 then '#257de0' else '#f47230' end
from auth.users u
on conflict (id) do nothing;

-- Schlüssel für Push (nur mit Service-Role lesbar). Werte separat eintragen!
create table if not exists public.app_secrets (key text primary key, value text not null);
alter table public.app_secrets enable row level security;
revoke all on public.app_secrets from anon, authenticated;

-- ---------- Startdaten ----------
do $$
begin
  if not exists (select 1 from public.rooms) then
    insert into public.rooms (id, name, icon, sort) values
      (1, 'Bad', '🛁', 0),
      (2, 'Küche', '🍳', 1),
      (3, 'Wohnzimmer', '🛋️', 2),
      (4, 'Schlafzimmer', '🛏️', 3),
      (5, 'Flur', '🚪', 4),
      (6, 'Ganze Wohnung', '🏠', 5);
    insert into public.tasks (room_id, section, title, interval_days, sort) values
      (1, 'Dusche', 'Dusche innen und außen putzen', null, 0),
      (1, 'Dusche', 'Oberflächen mit Reiniger reinigen', null, 1),
      (1, 'Dusche', 'Fugen schrubben', null, 2),
      (1, 'Dusche', 'Ritzen der Türen reinigen', null, 3),
      (1, 'Dusche', 'Armaturen mit Glasreiniger reinigen', null, 4),
      (1, 'Dusche', 'Bürste von Haaren befreien', null, 5),
      (1, 'Dusche', 'Shampooflaschen sortieren', null, 6),
      (1, 'Toilette', 'Schüssel, Brille und Deckel mit Schwamm und Scheuermilch schrubben', null, 7),
      (1, 'Toilette', 'Rohr von außen reinigen', null, 8),
      (1, 'Toilette', 'Fliesen hinter der Toilette putzen', null, 9),
      (1, 'Waschbecken & Spiegel', 'Spiegel abwischen', null, 10),
      (1, 'Waschbecken & Spiegel', 'Regal vom Spiegel abwischen', null, 11),
      (1, 'Waschbecken & Spiegel', 'Waschbecken und Armaturen abwischen', null, 12),
      (1, 'Waschbecken & Spiegel', 'Zahnputzbecherhalter abwischen', null, 13),
      (1, 'Waschbecken & Spiegel', 'Schrank von vorne abwischen', null, 14),
      (1, 'Allgemein', 'Waschmaschine oben wischen (Ritzen mit Bürste) und Seiten abwischen', null, 15),
      (1, 'Allgemein', 'Regale entstauben, ggf. wischen', null, 16),
      (1, 'Allgemein', 'Unter den Körben wischen', null, 17),
      (1, 'Allgemein', 'Heizung abwischen', null, 18),
      (1, 'Allgemein', 'Mülleimer abwischen', null, 19),
      (1, 'Allgemein', 'Saugen', null, 20),
      (1, 'Allgemein', 'Wischen', null, 21),
      (2, null, 'Kühlschrank ausräumen und Regalbretter abwischen', null, 0),
      (2, null, 'Griffleisten der Schubladen wischen', null, 1),
      (2, null, 'Schubladen aussaugen und auswischen', null, 2),
      (2, null, 'Seifenschale und Becher reinigen', null, 3),
      (2, null, 'Gewürzgläser reinigen', null, 4),
      (2, null, 'Öl-Schale reinigen', null, 5),
      (2, null, 'Vorräte checken (Reis, Linsen & Co.)', null, 6),
      (2, null, 'Müsli- und Nussvorrat checken', null, 7),
      (2, null, 'Saugen', null, 8),
      (2, null, 'Wischen', null, 9),
      (3, null, 'Aufräumen', null, 0),
      (3, null, 'Glasvitrine mit Glasreiniger säubern', null, 1),
      (3, null, 'Wohnzimmertisch und Tylko abwischen', null, 2),
      (3, null, 'Tisch abwischen', null, 3),
      (3, null, 'Fensterbretter abwischen', null, 4),
      (3, null, 'Lampe abstauben', null, 5),
      (3, null, 'Saugen (inkl. Bodenleisten)', null, 6),
      (3, null, 'In den Sofaritzen saugen', 21, 7),
      (3, null, 'Fenster reinigen', 21, 8),
      (3, null, 'Sofabezüge waschen', 90, 9),
      (4, null, 'Aufräumen', null, 0),
      (4, null, 'Nachttische abwischen', null, 1),
      (4, null, 'Bücher absaugen und Regal wischen', null, 2),
      (4, null, 'Fake-Kallax wischen und Bücher abstauben', null, 3),
      (4, null, 'Grünes Sofa absaugen', null, 4),
      (4, null, 'Fensterbrett abwischen', null, 5),
      (4, null, 'Saugen', null, 6),
      (5, null, 'Saugen (inkl. Bodenleisten)', null, 0),
      (5, null, 'Wischen', null, 1),
      (5, null, 'Vorne bei den Schlüsseln abwischen', null, 2),
      (5, null, 'Schuhregal aufräumen', null, 3),
      (5, null, 'Garderobe aufräumen', null, 4),
      (5, null, 'Schrankecke aufräumen', null, 5),
      (5, null, 'Pfand sortieren, ggf. Getränke nachbestellen', null, 6),
      (6, null, 'Ganze Wohnung saugen (alle Räume inkl. Bodenleisten)', null, 0);
    perform setval('public.rooms_id_seq', (select max(id) from public.rooms));
  end if;
end $$;
