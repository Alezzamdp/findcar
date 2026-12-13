-- 0009 · La configuración de la agencia (tabla ajustes) solo la cambia quien tiene el permiso «configurar».
-- Leerla puede cualquiera que opere (el asistente y los vendedores necesitan el nombre, el horario, etc.).

DROP POLICY IF EXISTS acceso ON ajustes
-- @@
CREATE POLICY lectura ON ajustes FOR SELECT TO app_crm
  USING ((SELECT private.app_via()) IN ('usuario', 'sistema') AND (SELECT private.app_puede('operar')))
-- @@
CREATE POLICY alta ON ajustes FOR INSERT TO app_crm
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('configurar')))
-- @@
CREATE POLICY cambio ON ajustes FOR UPDATE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('configurar')))
  WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('configurar')))
-- @@
CREATE POLICY baja ON ajustes FOR DELETE TO app_crm
  USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('configurar')))
