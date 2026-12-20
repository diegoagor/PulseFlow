-- PulseFlow · hábitos: dónde comés cada día y momento (casa, trabajo o fuera).
-- Pegalo en Supabase → SQL Editor → Run. Se puede ejecutar más de una vez.
-- Formato: {"1": {"almuerzo": "trabajo"}, ...}  (0 = domingo … 6 = sábado). Lo que falta es "casa".
alter table public.profiles add column if not exists habitos jsonb not null default '{}'::jsonb;
