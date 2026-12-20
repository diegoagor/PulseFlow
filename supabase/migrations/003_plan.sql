-- PulseFlow · plan semanal de comidas y variantes de platos.
-- Pegalo en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez.

-- Platos alternativos: los platos con el mismo grupo son variantes entre sí (ej. con patata / con boniato).
alter table public.dishes add column if not exists grupo uuid;

-- Plantilla semanal: qué plato toca cada día (0 = domingo … 6 = sábado) y momento. Se repite todas las semanas.
create table if not exists public.plan (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  dia int not null check (dia between 0 and 6),
  momento text not null,
  dish_id uuid not null references public.dishes on delete cascade,
  porcion numeric not null default 1,
  orden int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists plan_user on public.plan (user_id, dia);

alter table public.plan enable row level security;
drop policy if exists own on public.plan;
create policy own on public.plan for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.plan to authenticated;
