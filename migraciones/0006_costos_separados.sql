-- 0006 · Costos privados en tablas propias, con permisos propios (ver_costos / ver_gastos).
-- Los valores antiguos (vehiculos.costo y vehiculo_eventos.monto) se COPIAN aquí y se verifica que
-- coincidan; las columnas antiguas NO se borran (la limpieza es una migración posterior, tras
-- comprobar el sistema) pero app_crm deja de tener acceso a ellas en la migración 0007.

CREATE TABLE IF NOT EXISTS vehiculo_costos (
  agencia_id uuid NOT NULL,
  vehiculo_id text NOT NULL,
  -- Precio de adquisición. NULL = «no cargado»: la falta de permiso se distingue en la API, no aquí.
  costo integer CHECK (costo >= 0),
  -- Lo que realmente se cobró al vender, para el margen real.
  precio_venta_real integer CHECK (precio_venta_real >= 0),
  actualizado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  actualizado_en bigint NOT NULL,
  PRIMARY KEY (agencia_id, vehiculo_id),
  FOREIGN KEY (agencia_id, vehiculo_id) REFERENCES vehiculos (agencia_id, id) ON DELETE CASCADE
)
-- @@
-- Reacondicionamiento y otros gastos de cada auto. Lo que antes era vehiculo_eventos.monto vive aquí.
CREATE TABLE IF NOT EXISTS vehiculo_gastos (
  agencia_id uuid NOT NULL,
  id text NOT NULL,
  vehiculo_id text NOT NULL,
  evento_id text,
  tipo text NOT NULL CHECK (tipo IN ('reacondicionamiento', 'otro')),
  concepto text NOT NULL,
  monto integer NOT NULL CHECK (monto >= 0),
  fecha text NOT NULL,
  ts bigint NOT NULL,
  creado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  PRIMARY KEY (agencia_id, id),
  FOREIGN KEY (agencia_id, vehiculo_id) REFERENCES vehiculos (agencia_id, id) ON DELETE CASCADE
)
-- @@
CREATE INDEX IF NOT EXISTS vehiculo_gastos_por_vehiculo ON vehiculo_gastos (agencia_id, vehiculo_id)
-- @@
DO $$
DECLARE
  n_costos_origen bigint; suma_costos_origen bigint; n_costos_copia bigint; suma_costos_copia bigint;
  n_montos_origen bigint; suma_montos_origen bigint; n_gastos_copia bigint; suma_gastos_copia bigint;
BEGIN
  INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, costo, actualizado_en)
    SELECT agencia_id, id, costo, (extract(epoch FROM now()) * 1000)::bigint FROM vehiculos WHERE costo IS NOT NULL
    ON CONFLICT DO NOTHING;
  -- Sin conocer la intención de cada evento, todo monto antiguo pasa a «otro»: la agencia lo reclasifica.
  INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, evento_id, tipo, concepto, monto, fecha, ts)
    SELECT agencia_id, 'ev-' || id, vehiculo_id, id, 'otro', titulo, monto, fecha, ts FROM vehiculo_eventos WHERE monto IS NOT NULL
    ON CONFLICT DO NOTHING;
  SELECT count(*), COALESCE(sum(costo), 0) INTO n_costos_origen, suma_costos_origen FROM vehiculos WHERE costo IS NOT NULL;
  SELECT count(*), COALESCE(sum(costo), 0) INTO n_costos_copia, suma_costos_copia FROM vehiculo_costos WHERE costo IS NOT NULL;
  IF n_costos_origen <> n_costos_copia OR suma_costos_origen <> suma_costos_copia THEN
    RAISE EXCEPTION 'Costos: origen % filas / suma %, copia % filas / suma %', n_costos_origen, suma_costos_origen, n_costos_copia, suma_costos_copia;
  END IF;
  SELECT count(*), COALESCE(sum(monto), 0) INTO n_montos_origen, suma_montos_origen FROM vehiculo_eventos WHERE monto IS NOT NULL;
  SELECT count(*), COALESCE(sum(monto), 0) INTO n_gastos_copia, suma_gastos_copia FROM vehiculo_gastos WHERE evento_id IS NOT NULL;
  IF n_montos_origen <> n_gastos_copia OR suma_montos_origen <> suma_gastos_copia THEN
    RAISE EXCEPTION 'Gastos: origen % eventos / suma %, copia % gastos / suma %', n_montos_origen, suma_montos_origen, n_gastos_copia, suma_gastos_copia;
  END IF;
END $$
