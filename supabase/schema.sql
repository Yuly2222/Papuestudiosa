-- Papuestudiosa: pega esto en Supabase → SQL Editor → Run (se puede ejecutar varias veces).
-- Cada usuaria solo puede ver y tocar sus propias filas (Row Level Security).

create table if not exists public.notes (
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  id         text not null,
  title      text not null,
  subject    text not null default 'General',
  text       text not null,
  file       text,
  orig_size  bigint,
  added      bigint,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.notes enable row level security;

drop policy if exists "notes_own" on public.notes;
create policy "notes_own" on public.notes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Progreso de flashcards/quizzes y apuntes leídos (una fila por usuaria).
create table if not exists public.progress (
  user_id    uuid primary key default auth.uid() references auth.users on delete cascade,
  data       jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.progress enable row level security;

drop policy if exists "progress_own" on public.progress;
create policy "progress_own" on public.progress for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Los proyectos nuevos no dan permisos automáticos: solo usuarias con sesión (y RLS filtra a las suyas).
grant select, insert, update, delete on public.notes, public.progress to authenticated;
revoke all on public.notes, public.progress from anon;
