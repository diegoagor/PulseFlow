-- PulseFlow · esquema de Supabase.
-- Pegalo entero en SQL Editor → New query → Run. Se puede volver a ejecutar sin romper nada.
-- Cada usuario ve solo lo suyo (RLS). El catálogo común de alimentos (user_id vacío) lo leen todos.

create table if not exists public.profiles (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  nombre text not null default '',
  kcal int not null default 1600,
  prot int not null default 160,
  pct_p int not null default 40,
  pct_c int not null default 40,
  pct_g int not null default 20,
  peso_obj numeric,
  altura int,
  unidad text not null default 'kg' check (unidad in ('kg','lb')),
  renpho_token text not null unique default md5(random()::text || clock_timestamp()::text),
  created_at timestamptz not null default now()
);
alter table public.profiles add column if not exists objetivo text not null default 'perder';
alter table public.profiles add column if not exists actividad text not null default 'ligera';
alter table public.profiles add column if not exists deficit int not null default 20;
alter table public.profiles add column if not exists no_gusta jsonb not null default '[]'::jsonb;
alter table public.profiles add column if not exists habitos jsonb not null default '{}'::jsonb;

-- Valores por 100 g.
create table if not exists public.foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users on delete cascade default auth.uid(),
  nombre text not null,
  marca text not null default '',
  kcal numeric not null default 0,
  p numeric not null default 0,
  c numeric not null default 0,
  g numeric not null default 0,
  porcion numeric not null default 100,
  codigo text,
  created_at timestamptz not null default now()
);
create index if not exists foods_user on public.foods (user_id);

-- items: [{nombre, marca, food_id, gr, kcal, p, c, g}] con kcal/p/c/g por 100 g.
create table if not exists public.dishes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nombre text not null,
  momento text,
  usos int not null default 0,
  items jsonb not null default '[]',
  grupo uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.dishes add column if not exists grupo uuid;

-- Plan semanal de comidas (plantilla que se repite). dia: 0 = domingo … 6 = sábado.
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

-- Cada comida guarda sus ingredientes: si después cambiás el plato, el historial no cambia.
create table if not exists public.meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  fecha date not null default current_date,
  momento text not null default 'almuerzo',
  nombre text not null default '',
  dish_id uuid references public.dishes on delete set null,
  origen text not null default 'plato',
  porcion numeric not null default 1,
  items jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create index if not exists meals_user_fecha on public.meals (user_id, fecha);

create table if not exists public.weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  ts timestamptz not null default now(),
  kg numeric not null check (kg > 20 and kg < 400),
  fuente text not null default 'manual'
);
create index if not exists weights_user_ts on public.weights (user_id, ts);

create table if not exists public.inbody (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  fecha date not null default current_date,
  peso numeric, grasa_pct numeric, masa_grasa numeric, musculo numeric, agua numeric,
  visceral numeric, basal numeric,
  created_at timestamptz not null default now()
);

-- items: [{ej, series, reps}]. dia: 0 = domingo … 6 = sábado (opcional).
create table if not exists public.routines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  nombre text not null,
  orden int not null default 0,
  dia int check (dia between 0 and 6),
  items jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create table if not exists public.workouts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  routine_id uuid references public.routines on delete set null,
  nombre text not null default '',
  inicio timestamptz not null default now(),
  fin timestamptz
);

-- El id lo genera el móvil: si una serie se reintenta sin conexión, no se duplica.
create table if not exists public.sets (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  workout_id uuid not null references public.workouts on delete cascade,
  ej text not null,
  n int not null,
  kg numeric not null default 0,
  reps int not null default 0,
  ts timestamptz not null default now()
);
create index if not exists sets_user_ej on public.sets (user_id, ej, ts);

-- Uso de la IA (fotos de platos e InBody): para el límite diario.
create table if not exists public.ai_log (
  id bigserial primary key,
  user_id uuid not null references auth.users on delete cascade,
  tipo text not null,
  tokens_in int, tokens_out int,
  ts timestamptz not null default now()
);

-- Seguridad
do $$
declare t text;
begin
  foreach t in array array['profiles','dishes','plan','meals','weights','inbody','routines','workouts','sets'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists own on public.%I', t);
    execute format('create policy own on public.%I for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- Una serie solo puede colgar de una sesión propia.
drop policy if exists own on public.sets;
create policy own on public.sets for all to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid() and exists (select 1 from public.workouts w where w.id = workout_id and w.user_id = auth.uid()));

alter table public.foods enable row level security;
drop policy if exists leer on public.foods;
create policy leer on public.foods for select to authenticated using (user_id is null or user_id = auth.uid());
drop policy if exists propios on public.foods;
create policy propios on public.foods for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.foods to authenticated;

alter table public.ai_log enable row level security;
drop policy if exists ver on public.ai_log;
create policy ver on public.ai_log for select to authenticated using (user_id = auth.uid());
grant select on public.ai_log to authenticated;

-- Token nuevo para el atajo de la balanza (si se filtró el anterior).
create or replace function public.rotate_renpho_token() returns text
language sql security definer set search_path = public as $$
  update public.profiles set renpho_token = md5(random()::text || clock_timestamp()::text)
  where user_id = auth.uid() returning renpho_token;
$$;
revoke all on function public.rotate_renpho_token() from public, anon;
grant execute on function public.rotate_renpho_token() to authenticated;

-- Fotos de comidas y platos
alter table public.dishes add column if not exists foto text;
alter table public.meals add column if not exists foto text;

-- Bucket privado: cada usuario sube y ve solo su carpeta (<su id>/archivo.jpg).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos', 'fotos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists "fotos propias ver" on storage.objects;
create policy "fotos propias ver" on storage.objects for select to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "fotos propias subir" on storage.objects;
create policy "fotos propias subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "fotos propias borrar" on storage.objects;
create policy "fotos propias borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'fotos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Catálogo común de alimentos
insert into public.foods (nombre, marca, kcal, p, c, g, porcion)
select * from (values
  ('Whey isolate vainilla (Gold Standard 100% Isolate)','Optimum Nutrition',361,83,4,1.2,30),
  ('Yogur griego natural','Carrefour',126,3.6,5,9.9,125),
  ('Atún claro al natural (escurrido)','Hacendado',100,23,0.7,0.6,60),
  ('Queso feta en cubos','Mercadona (Kolios)',277,16,1,23.2,30),
  ('Yogur griego natural','Hacendado',124,4.1,4.3,10,125),
  ('Tiras de pollo (pechuga al horno)','Carrefour Classic',108,24,0.8,1,140),
  ('Patatas al vapor para microondas','Carrefour',73,2.2,16.1,0.1,200),
  ('Pimientos del piquillo enteros','Hacendado',37,1,7.4,0,80),
  ('Pechuga de pollo (cruda)','',120,22.5,0,2.6,150),
  ('Huevo entero','',143,12.6,0.7,9.5,55),
  ('Salmón (crudo)','',208,20.4,0,13.4,150),
  ('Carne picada de ternera 95% magra (cruda)','',137,21.4,0,5,150),
  ('Lentejas cocidas','',116,9,20.1,0.4,200),
  ('Garbanzos cocidos','',164,8.9,27.4,2.6,150),
  ('Arroz blanco (crudo)','',365,7.1,80,0.7,70),
  ('Arroz blanco (cocido)','',130,2.7,28.2,0.3,180),
  ('Pasta (cruda)','',371,13,74.7,1.5,80),
  ('Patata (cruda)','',77,2,17.5,0.1,200),
  ('Batata / boniato (crudo)','',86,1.6,20.1,0.1,200),
  ('Copos de avena','',389,16.9,66.3,6.9,50),
  ('Tortitas de arroz','',387,8.2,81.5,2.8,8),
  ('Pan crujiente de centeno (crispbread)','',366,7.9,82.2,1.3,13),
  ('Brócoli','',34,2.8,6.6,0.4,200),
  ('Tomate','',18,0.9,3.9,0.2,120),
  ('Pimiento rojo','',31,1,6,0.3,150),
  ('Espinacas','',23,2.9,3.6,0.4,100),
  ('Rúcula / canónigos','',25,2.6,3.7,0.7,40),
  ('Aceite de oliva','',884,0,0,100,13.5),
  ('Aguacate','',160,2,8.5,14.7,70),
  ('Plátano / banana','',89,1.1,22.8,0.3,120),
  ('Manzana','',52,0.3,13.8,0.2,180),
  ('Kiwi','',61,1.1,14.7,0.5,75),
  ('Pimientos asados (tarro)','Hacendado',30,1,5,0.2,80),
  ('Arroz basmati (cocido)','',130,3,28,0.4,120),
  ('Merluza (cruda)','',72,16,0,1,150),
  ('Claras de huevo','',48,10.5,0.7,0.2,100),
  ('Queso batido 0%','Hacendado',46,8,3.5,0.2,250),
  ('Yogur proteico natural','Hacendado',55,10,4,0.2,120),
  ('Leche semidesnatada','',46,3.2,4.7,1.6,200),
  ('Pan integral','',247,13,41,3.4,60),
  ('Jamón cocido extra','',105,19,1.5,2.5,50),
  ('Pavo en lonchas','',95,19,1.5,1.2,50),
  ('Calabacín','',17,1.2,3.1,0.3,200),
  ('Cebolla','',40,1.1,9.3,0.1,80),
  ('Champiñones','',22,3.1,3.3,0.3,100),
  ('Fresas','',32,0.7,7.7,0.3,150),
  ('Nueces','',654,15,14,65,20),
  ('Mantequilla de cacahuete','',588,25,20,50,15)
) v(nombre, marca, kcal, p, c, g, porcion)
where not exists (select 1 from public.foods f where f.user_id is null and f.nombre = v.nombre and f.marca = v.marca);
