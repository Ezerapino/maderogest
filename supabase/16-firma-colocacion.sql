-- PASO 16: firma de conformidad en la ficha diaria de Colocación.
-- Solo agrega una columna y una regla; no cambia datos existentes.

alter table public.colocacion_dias add column if not exists firma jsonb;   -- {nombre, cargo, fecha, tomada_por, imagen: {url, path}}

-- Una ficha firmada no se puede cambiar: lo que se firmó queda como se firmó.
-- Se pueden sumar fotos y videos (no quitar). Solo un admin la puede reabrir (borra la firma).
create or replace function public.proteger_colocacion_firmada() returns trigger
language plpgsql as $$
begin
  if old.firma is null then return new; end if;
  if public.rol_actual() = 'admin' or coalesce(auth.jwt() ->> 'role', '') = 'service_role' then return new; end if;
  if (to_jsonb(new) - 'archivos' - 'editado_en') is distinct from (to_jsonb(old) - 'archivos' - 'editado_en')
     or not (new.archivos @> old.archivos) then
    raise exception 'La ficha ya está firmada y no se puede cambiar. Solo un administrador la puede reabrir.';
  end if;
  return new;
end $$;

drop trigger if exists proteger_colocacion_firmada on public.colocacion_dias;
create trigger proteger_colocacion_firmada before update on public.colocacion_dias
  for each row execute function public.proteger_colocacion_firmada();

-- El colocador borra solo sus fichas sin firmar; el admin, cualquiera
drop policy if exists "Borrar colocacion" on public.colocacion_dias;
create policy "Borrar colocacion" on public.colocacion_dias for delete to authenticated
  using (public.rol_actual() = 'admin' or (public.rol_actual() = 'colocador' and autor = auth.uid() and firma is null));

-- Que la app vea la columna nueva en el momento
notify pgrst, 'reload schema';

-- Control: tiene que devolver una fila (firma, jsonb)
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'colocacion_dias' and column_name = 'firma';
