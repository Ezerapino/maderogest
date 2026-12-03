-- PASO 14: Mantenimiento planta con lista de ítems para tildar (ej. "Revisar valijas": la herramienta de cada valija).
-- Cada ítem: { id, nombre, ok } (ok = true si está). Las tareas que se repiten copian la lista, sin tildar.
-- Solo agrega una columna; no cambia datos existentes.

alter table public.mantenimiento add column if not exists checklist jsonb not null default '[]'::jsonb;
