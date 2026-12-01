-- PASO 13: tandas de producción.
-- En las obras nuevas, Avance de Producción se organiza por tandas ("Muebles estándar", "Muebles especiales"...)
-- en vez de una tarjeta por entrega. Cada tanda es una fila de avance_obras con obra_id = id de la obra
-- (tabla proyectos), su nombre en "tanda" y su lista de muebles en "muebles"; cada mueble se asigna a una entrega.
-- Las filas de siempre (una por entrega) quedan igual: tanda = null y muebles = [].
-- Solo agrega dos columnas; no cambia datos existentes.

alter table public.avance_obras add column if not exists tanda text;
alter table public.avance_obras add column if not exists muebles jsonb not null default '[]'::jsonb;
