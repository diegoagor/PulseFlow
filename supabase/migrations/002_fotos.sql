-- PulseFlow · fotos de comidas y platos. Pegalo en SQL Editor → Run (una vez; se puede repetir).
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
