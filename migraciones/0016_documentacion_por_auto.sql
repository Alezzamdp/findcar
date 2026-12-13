-- 0016 · Documentación por auto: un registro por (vehículo, tipo de documento).
-- El costo NO vive acá: se guarda como un gasto del auto (vehiculo_gastos, con sus permisos propios), así un vendedor sin
-- permiso de gastos no ve cuánto costó cada trámite. `gasto_id` solo enlaza ambos.
-- Quedan fuera de esta migración los archivos adjuntos (PDF/fotos del papel): ver docs/auditoria.
CREATE TABLE IF NOT EXISTS vehiculo_documentos (
  agencia_id uuid NOT NULL,
  vehiculo_id text NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('titulo', 'cedula', 'informe_dominio', 'verificacion_policial', 'libre_deuda', 'vtv', 'formulario_08', 'historial', 'peritaje', 'garantia')),
  estado text NOT NULL CHECK (estado IN ('pendiente', 'solicitado', 'recibido', 'observado', 'no_aplica')),
  proveedor text,
  resultado text,
  observaciones text,
  responsable_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  gasto_id text,
  solicitado_en bigint,
  resultado_en bigint,
  actualizado_en bigint NOT NULL,
  actualizado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  PRIMARY KEY (agencia_id, vehiculo_id, tipo),
  FOREIGN KEY (agencia_id, vehiculo_id) REFERENCES vehiculos (agencia_id, id) ON DELETE CASCADE
)
-- @@
ALTER TABLE vehiculo_documentos ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE vehiculo_documentos FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY aislamiento ON vehiculo_documentos AS RESTRICTIVE FOR ALL TO app_crm
  USING (agencia_id = (SELECT private.app_agencia())) WITH CHECK (agencia_id = (SELECT private.app_agencia()))
-- @@
CREATE POLICY ver ON vehiculo_documentos FOR SELECT TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
-- @@
CREATE POLICY alta ON vehiculo_documentos FOR INSERT TO app_crm
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
-- @@
CREATE POLICY cambio ON vehiculo_documentos FOR UPDATE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
-- @@
GRANT SELECT, INSERT, UPDATE ON vehiculo_documentos TO app_crm
-- @@
DROP TRIGGER IF EXISTS aud ON vehiculo_documentos
-- @@
CREATE TRIGGER aud AFTER INSERT OR UPDATE OR DELETE ON vehiculo_documentos FOR EACH ROW
  EXECUTE FUNCTION private.auditar('vehiculo_id', 'tipo', 'estado', 'responsable_id')
