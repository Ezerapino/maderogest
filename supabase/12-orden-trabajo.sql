-- PASO 12: N° de orden de trabajo de cada obra (se carga al crear la obra en Entregas, se puede editar después).
-- Solo agrega una columna opcional; no cambia datos existentes.

alter table public.proyectos add column if not exists orden_trabajo text;
