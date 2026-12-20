-- PulseFlow · objetivo (perder/mantener/ganar), actividad, déficit y alimentos que no te gustan.
-- Pegalo en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez.
alter table public.profiles add column if not exists objetivo text not null default 'perder';
alter table public.profiles add column if not exists actividad text not null default 'ligera';
alter table public.profiles add column if not exists deficit int not null default 20;
alter table public.profiles add column if not exists no_gusta jsonb not null default '[]'::jsonb;
