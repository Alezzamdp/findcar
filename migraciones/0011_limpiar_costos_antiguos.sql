-- 0011 · Limpieza de los costos antiguos: vehiculos.costo y vehiculo_eventos.monto.
-- Desde la 0006 los costos viven en vehiculo_costos y los gastos en vehiculo_gastos. Esta migración NO PIERDE DATOS:
--   1. Comprueba fila a fila que cada valor antiguo está en las tablas nuevas con el mismo importe.
--      Si una sola fila no coincide, aborta con un error y no toca nada.
--   2. Guarda una copia de los valores antiguos en private.respaldo_costos_0011 (y comprueba que la copia está completa).
--   3. Solo entonces elimina las dos columnas. Es idempotente: si ya no existen, no hace nada.
-- Cómo volver atrás (con los datos): docs/multiagencia/migraciones-y-restauracion.md, «Costos antiguos».

CREATE TABLE IF NOT EXISTS private.respaldo_costos_0011 (
  origen text NOT NULL CHECK (origen IN ('vehiculos.costo', 'vehiculo_eventos.monto')),
  agencia_id uuid NOT NULL,
  registro_id text NOT NULL,
  vehiculo_id text,
  valor integer NOT NULL,
  respaldado_en bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint,
  PRIMARY KEY (origen, agencia_id, registro_id)
)
-- @@
REVOKE ALL ON private.respaldo_costos_0011 FROM PUBLIC, app_crm
-- @@
DO $$
DECLARE n_origen bigint; n_copia bigint; sin_par bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'vehiculos' AND column_name = 'costo') THEN
    EXECUTE 'SELECT count(*) FROM public.vehiculos v WHERE v.costo IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM public.vehiculo_costos c WHERE c.agencia_id = v.agencia_id AND c.vehiculo_id = v.id AND c.costo = v.costo)' INTO sin_par;
    IF sin_par > 0 THEN RAISE EXCEPTION 'Costos: % vehículos con costo antiguo que no está en vehiculo_costos; no se elimina nada', sin_par; END IF;
    EXECUTE 'INSERT INTO private.respaldo_costos_0011 (origen, agencia_id, registro_id, vehiculo_id, valor)
             SELECT ''vehiculos.costo'', agencia_id, id, id, costo FROM public.vehiculos WHERE costo IS NOT NULL ON CONFLICT DO NOTHING';
    EXECUTE 'SELECT count(*) FROM public.vehiculos WHERE costo IS NOT NULL' INTO n_origen;
    SELECT count(*) INTO n_copia FROM private.respaldo_costos_0011 WHERE origen = 'vehiculos.costo';
    IF n_copia < n_origen THEN RAISE EXCEPTION 'Costos: la copia de seguridad tiene % filas y el origen %', n_copia, n_origen; END IF;
    EXECUTE 'ALTER TABLE public.vehiculos DROP COLUMN costo';
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'vehiculo_eventos' AND column_name = 'monto') THEN
    EXECUTE 'SELECT count(*) FROM public.vehiculo_eventos e WHERE e.monto IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM public.vehiculo_gastos g WHERE g.agencia_id = e.agencia_id AND g.evento_id = e.id AND g.monto = e.monto)' INTO sin_par;
    IF sin_par > 0 THEN RAISE EXCEPTION 'Gastos: % eventos con monto antiguo que no está en vehiculo_gastos; no se elimina nada', sin_par; END IF;
    EXECUTE 'INSERT INTO private.respaldo_costos_0011 (origen, agencia_id, registro_id, vehiculo_id, valor)
             SELECT ''vehiculo_eventos.monto'', agencia_id, id, vehiculo_id, monto FROM public.vehiculo_eventos WHERE monto IS NOT NULL ON CONFLICT DO NOTHING';
    EXECUTE 'SELECT count(*) FROM public.vehiculo_eventos WHERE monto IS NOT NULL' INTO n_origen;
    SELECT count(*) INTO n_copia FROM private.respaldo_costos_0011 WHERE origen = 'vehiculo_eventos.monto';
    IF n_copia < n_origen THEN RAISE EXCEPTION 'Gastos: la copia de seguridad tiene % filas y el origen %', n_copia, n_origen; END IF;
    EXECUTE 'ALTER TABLE public.vehiculo_eventos DROP COLUMN monto';
  END IF;
END $$
