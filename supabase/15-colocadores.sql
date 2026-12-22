-- PASO 15: Colocación (rol "colocador").
-- 1) Tabla de fichas diarias de colocación: una por día y por entrega (tabla obras), con fotos y videos.
-- 2) El rol colocador solo puede usar la pestaña Colocación: lee las entregas y las obras,
--    carga sus fichas y sube archivos a la carpeta colocacion/. El resto de las tablas no las ve.
--    OJO: si más adelante se crea una tabla con la política "Usuarios con sesion" using (true),
--    hay que agregarle "public.rol_actual() <> 'colocador'" como acá.

create table if not exists public.colocacion_dias (
  id uuid primary key default gen_random_uuid(),
  obra_id text not null,                       -- la entrega (id de la tabla obras)
  fecha date not null default current_date,
  colocadores text,                            -- quiénes estuvieron
  hora_llegada text,                           -- "08:30"
  hora_salida text,
  trabajo text,                                -- trabajo realizado
  pendientes text,                             -- pendientes, faltantes o problemas
  archivos jsonb not null default '[]',        -- fotos y videos [{ url, path, name, type, size }]
  creado_por text,                             -- nombre de quien la cargó
  autor uuid default auth.uid(),               -- usuario (Supabase Auth) que la cargó
  created_at timestamptz not null default now(),
  editado_en timestamptz
);
create index if not exists colocacion_dias_obra on public.colocacion_dias (obra_id, fecha);

alter table public.colocacion_dias enable row level security;
drop policy if exists "Ver colocacion" on public.colocacion_dias;
drop policy if exists "Cargar colocacion" on public.colocacion_dias;
drop policy if exists "Editar colocacion" on public.colocacion_dias;
drop policy if exists "Borrar colocacion" on public.colocacion_dias;
-- Todos los usuarios con sesión las ven; las cargan admin y colocadores;
-- cada colocador edita o borra solo las suyas, el admin cualquiera
create policy "Ver colocacion" on public.colocacion_dias for select to authenticated using (true);
create policy "Cargar colocacion" on public.colocacion_dias for insert to authenticated
  with check (public.rol_actual() in ('admin', 'colocador') and autor = auth.uid());
create policy "Editar colocacion" on public.colocacion_dias for update to authenticated
  using (public.rol_actual() = 'admin' or (public.rol_actual() = 'colocador' and autor = auth.uid()))
  with check (public.rol_actual() = 'admin' or (public.rol_actual() = 'colocador' and autor = auth.uid()));
create policy "Borrar colocacion" on public.colocacion_dias for delete to authenticated
  using (public.rol_actual() = 'admin' or (public.rol_actual() = 'colocador' and autor = auth.uid()));

-- Historial de modificaciones (el nombre de la obra sale de obras por obra_id)
drop trigger if exists auditar on public.colocacion_dias;
create trigger auditar after insert or update or delete on public.colocacion_dias
  for each row execute function public.auditar();

-- 2) Las tablas abiertas a todos los usuarios con sesión dejan afuera al colocador
do $$
declare
  tablas text[];
  t text;
begin
  select array_agg(tablename) into tablas from pg_policies
   where schemaname = 'public' and policyname = 'Usuarios con sesion';
  foreach t in array coalesce(tablas, '{}') loop
    execute format('drop policy "Usuarios con sesion" on public.%I', t);
    execute format('create policy "Usuarios con sesion" on public.%I for all to authenticated using (public.rol_actual() <> ''colocador'') with check (public.rol_actual() <> ''colocador'')', t);
  end loop;
end $$;

-- El colocador lee (sin cambiar) las entregas y las obras, para elegir dónde carga la ficha
drop policy if exists "Colocadores ven entregas" on public.obras;
create policy "Colocadores ven entregas" on public.obras for select to authenticated using (public.rol_actual() = 'colocador');
drop policy if exists "Colocadores ven obras" on public.proyectos;
create policy "Colocadores ven obras" on public.proyectos for select to authenticated using (public.rol_actual() = 'colocador');

-- Usuarios: el colocador solo ve su propia fila (la app la lee al iniciar sesión)
drop policy if exists "Ver usuarios" on public.usuarios;
create policy "Ver usuarios" on public.usuarios for select to authenticated
  using (public.rol_actual() <> 'colocador' or auth_id::text = auth.uid()::text);

-- Fichas técnicas y avisos enviados: los demás roles los siguen viendo, el colocador no
drop policy if exists "Ver fichas" on public.fichas_tecnicas;
create policy "Ver fichas" on public.fichas_tecnicas for select to authenticated using (public.rol_actual() <> 'colocador');
drop policy if exists "Ver avisos con sesion" on public.avisos_enviados;
create policy "Ver avisos con sesion" on public.avisos_enviados for select to authenticated using (public.rol_actual() <> 'colocador');

-- 3) Archivos: el colocador sube solo a colocacion/ y modifica o borra solo lo que subió él
drop policy if exists "Subir archivos con sesion" on storage.objects;
drop policy if exists "Modificar archivos con sesion" on storage.objects;
drop policy if exists "Borrar archivos con sesion" on storage.objects;
create policy "Subir archivos con sesion" on storage.objects for insert to authenticated
  with check (bucket_id = 'avance-obra-fotos' and (public.rol_actual() <> 'colocador' or name like 'colocacion/%'));
create policy "Modificar archivos con sesion" on storage.objects for update to authenticated
  using (bucket_id = 'avance-obra-fotos' and (public.rol_actual() <> 'colocador' or owner = auth.uid()))
  with check (bucket_id = 'avance-obra-fotos' and (public.rol_actual() <> 'colocador' or name like 'colocacion/%'));
create policy "Borrar archivos con sesion" on storage.objects for delete to authenticated
  using (bucket_id = 'avance-obra-fotos' and (public.rol_actual() <> 'colocador' or owner = auth.uid()));

-- Control: las políticas de las tablas (tiene que figurar 'colocador' en las de "Usuarios con sesion")
select tablename, policyname, cmd, qual from pg_policies
 where schemaname = 'public' and (policyname = 'Usuarios con sesion' or tablename = 'colocacion_dias')
 order by tablename, policyname;
