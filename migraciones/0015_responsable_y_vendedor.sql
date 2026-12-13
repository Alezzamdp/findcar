-- 0015 · Responsable de cada oportunidad y vendedor de cada venta.
-- · lead_responsables: quién lleva a cada cliente. Tabla aparte para no tocar el modelo de leads ni sus mutaciones.
-- · vehiculo_costos.vendedor_id: quién vendió el auto (privado, con el permiso de costos como el resto de esa tabla).
-- · private.equipo_basico(): nombres y roles del equipo ACTIVO de la agencia para poder elegir responsable. A diferencia de
--   listar_equipo() no devuelve correos ni actividad y la puede usar quien tiene «operar» (el vendedor incluido).
CREATE TABLE IF NOT EXISTS lead_responsables (
  agencia_id uuid NOT NULL,
  lead_id text NOT NULL,
  usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  puesto_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  ts bigint NOT NULL,
  PRIMARY KEY (agencia_id, lead_id),
  FOREIGN KEY (agencia_id, lead_id) REFERENCES leads (agencia_id, id) ON DELETE CASCADE
)
-- @@
CREATE INDEX IF NOT EXISTS lead_responsables_por_usuario ON lead_responsables (agencia_id, usuario_id)
-- @@
ALTER TABLE lead_responsables ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE lead_responsables FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY aislamiento ON lead_responsables AS RESTRICTIVE FOR ALL TO app_crm
  USING (agencia_id = (SELECT private.app_agencia())) WITH CHECK (agencia_id = (SELECT private.app_agencia()))
-- @@
CREATE POLICY ver ON lead_responsables FOR SELECT TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
-- @@
CREATE POLICY alta ON lead_responsables FOR INSERT TO app_crm
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
-- @@
CREATE POLICY cambio ON lead_responsables FOR UPDATE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
-- @@
CREATE POLICY baja ON lead_responsables FOR DELETE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
-- @@
GRANT SELECT, INSERT, UPDATE, DELETE ON lead_responsables TO app_crm
-- @@
ALTER TABLE vehiculo_costos ADD COLUMN IF NOT EXISTS vendedor_id uuid REFERENCES usuarios(id) ON DELETE SET NULL
-- @@
CREATE OR REPLACE FUNCTION private.equipo_basico()
RETURNS TABLE (usuario_id uuid, nombre text, rol text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.usuario_id, u.nombre, m.rol
  FROM public.membresias m JOIN public.usuarios u ON u.id = m.usuario_id
  WHERE m.agencia_id = private.app_agencia() AND m.activa AND private.app_via() = 'usuario' AND private.app_puede('operar')
  ORDER BY CASE m.rol WHEN 'propietario' THEN 0 WHEN 'administrador' THEN 1 ELSE 2 END, u.nombre
$$
-- @@
REVOKE ALL ON FUNCTION private.equipo_basico() FROM PUBLIC
-- @@
GRANT EXECUTE ON FUNCTION private.equipo_basico() TO app_crm
