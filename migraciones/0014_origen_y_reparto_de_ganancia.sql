-- 0014 · Origen del auto (propio, consignación, inversor, permuta) y datos para repartir la ganancia.
-- Van en vehiculo_costos: es la tabla privada de la 0006 (RLS por agencia + permiso ver_costos/editar_costos), así que un
-- vendedor sin permiso no ve ni el origen económico ni los porcentajes. No se borra ni se cambia nada existente:
-- todos los autos actuales quedan como «propio», que es lo que ya se calculaba.
ALTER TABLE vehiculo_costos ADD COLUMN IF NOT EXISTS propiedad text NOT NULL DEFAULT 'propio'
  CHECK (propiedad IN ('propio', 'consignacion', 'inversor', 'permuta'))
-- @@
ALTER TABLE vehiculo_costos ADD COLUMN IF NOT EXISTS participacion_inversor_pct integer
  CHECK (participacion_inversor_pct BETWEEN 0 AND 100)
-- @@
ALTER TABLE vehiculo_costos ADD COLUMN IF NOT EXISTS comision_consignacion_pct integer
  CHECK (comision_consignacion_pct BETWEEN 0 AND 100)
-- @@
ALTER TABLE vehiculo_costos ADD COLUMN IF NOT EXISTS comision_vendedor integer
  CHECK (comision_vendedor >= 0)
