-- 0007 · Row Level Security, permisos de columna y privilegios de app_crm.
-- Cada tabla de agencia lleva una política RESTRICTIVA (agencia_id = agencia activa del contexto, que
-- la base valida contra la membresía) más políticas PERMISIVAS que dicen quién puede qué.
-- No hay políticas «true»: sin contexto firmado válido, app_crm no ve ni escribe nada.

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['leads','mensajes','visitas','notas','tareas','actividad','proyectos','mensajes_procesados',
      'ajustes','vehiculos','vehiculo_eventos','vehiculo_fotos'] LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN agencia_id SET DEFAULT private.app_agencia()', t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS aislamiento ON %I', t);
    EXECUTE format($p$CREATE POLICY aislamiento ON %I AS RESTRICTIVE FOR ALL TO app_crm
      USING (agencia_id = (SELECT private.app_agencia()))
      WITH CHECK (agencia_id = (SELECT private.app_agencia()))$p$, t);
    EXECUTE format('DROP POLICY IF EXISTS acceso ON %I', t);
    EXECUTE format($p$CREATE POLICY acceso ON %I FOR ALL TO app_crm
      USING ((SELECT private.app_via()) IN ('usuario', 'sistema') AND (SELECT private.app_puede('operar')))
      WITH CHECK ((SELECT private.app_via()) IN ('usuario', 'sistema') AND (SELECT private.app_puede('operar')))$p$, t);
  END LOOP;
END $$
-- @@
-- ---- Costos y gastos: permisos propios; el contexto «sistema» (asistente y webhook) nunca los tiene ----
ALTER TABLE vehiculo_costos ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE vehiculo_costos FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY aislamiento ON vehiculo_costos AS RESTRICTIVE FOR ALL TO app_crm
  USING (agencia_id = (SELECT private.app_agencia())) WITH CHECK (agencia_id = (SELECT private.app_agencia()))
-- @@
CREATE POLICY ver ON vehiculo_costos FOR SELECT TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('ver_costos')))
-- @@
CREATE POLICY alta ON vehiculo_costos FOR INSERT TO app_crm
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('editar_costos')))
-- @@
CREATE POLICY cambio ON vehiculo_costos FOR UPDATE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('editar_costos')))
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('editar_costos')))
-- @@
CREATE POLICY baja ON vehiculo_costos FOR DELETE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('editar_costos')))
-- @@
ALTER TABLE vehiculo_gastos ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE vehiculo_gastos FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY aislamiento ON vehiculo_gastos AS RESTRICTIVE FOR ALL TO app_crm
  USING (agencia_id = (SELECT private.app_agencia())) WITH CHECK (agencia_id = (SELECT private.app_agencia()))
-- @@
CREATE POLICY ver ON vehiculo_gastos FOR SELECT TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('ver_gastos')))
-- @@
CREATE POLICY alta ON vehiculo_gastos FOR INSERT TO app_crm
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('editar_gastos')))
-- @@
CREATE POLICY cambio ON vehiculo_gastos FOR UPDATE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('editar_gastos')))
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('editar_gastos')))
-- @@
CREATE POLICY baja ON vehiculo_gastos FOR DELETE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('editar_gastos')))
-- @@
-- ---- Agencias, usuarios, membresías (el usuario ve las suyas sin tener agencia activa) ----
ALTER TABLE agencias ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE agencias FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY ver ON agencias FOR SELECT TO app_crm
  USING (id = (SELECT private.app_agencia())
         OR id IN (SELECT m.agencia_id FROM membresias m WHERE m.usuario_id = (SELECT private.app_usuario()) AND m.activa))
-- @@
CREATE POLICY edita ON agencias FOR UPDATE TO app_crm
  USING (id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('configurar')))
  WITH CHECK (id = (SELECT private.app_agencia()))
-- @@
ALTER TABLE usuarios ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE usuarios FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY ver ON usuarios FOR SELECT TO app_crm
  USING (id = (SELECT private.app_usuario())
         OR (SELECT private.app_via()) = 'usuario' AND id IN (SELECT m.usuario_id FROM membresias m WHERE m.agencia_id = (SELECT private.app_agencia())))
-- @@
CREATE POLICY edita_propio ON usuarios FOR UPDATE TO app_crm
  USING (id = (SELECT private.app_usuario())) WITH CHECK (id = (SELECT private.app_usuario()))
-- @@
ALTER TABLE membresias ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE membresias FORCE ROW LEVEL SECURITY
-- @@
-- Sin política restrictiva genérica: rompería la lista de agencias antes de elegir una.
CREATE POLICY ver ON membresias FOR SELECT TO app_crm
  USING (usuario_id = (SELECT private.app_usuario())
         OR (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario'))
-- @@
CREATE POLICY alta ON membresias FOR INSERT TO app_crm
  WITH CHECK (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario'
              AND (SELECT private.app_puede('gestionar_usuarios')) AND usuario_id <> (SELECT private.app_usuario())
              AND (rol <> 'propietario' OR (SELECT private.app_puede('gestionar_propietarios'))))
-- @@
CREATE POLICY cambio ON membresias FOR UPDATE TO app_crm
  USING (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario'
         AND (SELECT private.app_puede('gestionar_usuarios')) AND usuario_id <> (SELECT private.app_usuario())
         AND (rol <> 'propietario' OR (SELECT private.app_puede('gestionar_propietarios'))))
  WITH CHECK (agencia_id = (SELECT private.app_agencia()) AND usuario_id <> (SELECT private.app_usuario())
              AND (rol <> 'propietario' OR (SELECT private.app_puede('gestionar_propietarios'))))
-- @@
CREATE POLICY baja ON membresias FOR DELETE TO app_crm
  USING (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario'
         AND (SELECT private.app_puede('gestionar_usuarios')) AND usuario_id <> (SELECT private.app_usuario())
         AND (rol <> 'propietario' OR (SELECT private.app_puede('gestionar_propietarios'))))
-- @@
ALTER TABLE membresia_permisos ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE membresia_permisos FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY propietario ON membresia_permisos FOR ALL TO app_crm
  USING (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario'
         AND (SELECT private.app_puede('gestionar_propietarios')) AND usuario_id <> (SELECT private.app_usuario()))
  WITH CHECK (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_puede('gestionar_propietarios'))
              AND usuario_id <> (SELECT private.app_usuario()))
-- @@
ALTER TABLE invitaciones ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE invitaciones FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY gestion ON invitaciones FOR ALL TO app_crm
  USING (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('gestionar_usuarios')))
  WITH CHECK (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_puede('gestionar_usuarios'))
              AND (rol <> 'propietario' OR (SELECT private.app_puede('gestionar_propietarios'))))
-- @@
ALTER TABLE agencia_conexiones ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE agencia_conexiones FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY ver ON agencia_conexiones FOR SELECT TO app_crm
  USING (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('gestionar_conexiones')))
-- @@
ALTER TABLE auditoria ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE auditoria FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY ver ON auditoria FOR SELECT TO app_crm
  USING (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('ver_auditoria'))
         AND (tabla NOT IN ('vehiculo_costos', 'vehiculo_gastos') OR (SELECT private.app_puede('ver_costos'))))
-- @@
ALTER TABLE uso_ia ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE uso_ia FORCE ROW LEVEL SECURITY
-- @@
CREATE POLICY ver ON uso_ia FOR SELECT TO app_crm
  USING (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('ver_uso_ia')))
-- @@
CREATE POLICY alta ON uso_ia FOR INSERT TO app_crm
  WITH CHECK (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) IN ('usuario', 'sistema')
              AND (usuario_id IS NULL OR usuario_id = (SELECT private.app_usuario())))
-- @@
ALTER TABLE rol_permisos ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE rol_permisos FORCE ROW LEVEL SECURITY
-- @@
-- Datos de referencia (qué puede cada rol), no de ninguna agencia: se pueden leer, nunca escribir.
CREATE POLICY lectura ON rol_permisos FOR SELECT TO app_crm USING ((SELECT private.app_via()) IN ('usuario', 'sistema', 'identidad'))
-- @@
ALTER TABLE plataforma_admins ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE plataforma_admins FORCE ROW LEVEL SECURITY
-- @@
ALTER TABLE schema_migraciones ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE schema_migraciones FORCE ROW LEVEL SECURITY
-- @@
ALTER TABLE private.ctx_claves ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE private.ctx_claves FORCE ROW LEVEL SECURITY
-- @@
-- ---- Privilegios: partimos de cero y damos solo lo necesario ----
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM app_crm
-- @@
REVOKE ALL ON ALL TABLES IN SCHEMA private FROM app_crm
-- @@
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM app_crm
-- @@
GRANT SELECT, INSERT, UPDATE, DELETE ON leads, mensajes, visitas, notas, tareas, actividad, proyectos,
  mensajes_procesados, ajustes, vehiculo_fotos, vehiculo_costos, vehiculo_gastos, membresia_permisos TO app_crm
-- @@
-- vehiculos sin la columna costo y vehiculo_eventos sin monto: un SELECT * de app_crm falla en voz alta.
DO $$
DECLARE cols_v text; cols_e text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols_v
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'vehiculos' AND column_name <> 'costo';
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY ordinal_position) INTO cols_e
    FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'vehiculo_eventos' AND column_name <> 'monto';
  EXECUTE format('GRANT SELECT (%1$s), INSERT (%1$s), UPDATE (%1$s) ON vehiculos TO app_crm', cols_v);
  EXECUTE format('GRANT SELECT (%1$s), INSERT (%1$s), UPDATE (%1$s) ON vehiculo_eventos TO app_crm', cols_e);
END $$
-- @@
GRANT DELETE ON vehiculos, vehiculo_eventos TO app_crm
-- @@
GRANT SELECT ON agencias, rol_permisos, agencia_conexiones, auditoria TO app_crm
-- @@
GRANT UPDATE (nombre, zona_horaria) ON agencias TO app_crm
-- @@
GRANT SELECT (id, email, nombre, activo) ON usuarios TO app_crm
-- @@
GRANT UPDATE (nombre) ON usuarios TO app_crm
-- @@
GRANT SELECT ON membresias TO app_crm
-- @@
GRANT INSERT (agencia_id, usuario_id, rol), UPDATE (rol, activa) ON membresias TO app_crm
-- @@
GRANT DELETE ON membresias TO app_crm
-- @@
GRANT SELECT, INSERT, DELETE ON invitaciones TO app_crm
-- @@
GRANT SELECT, INSERT ON uso_ia TO app_crm
