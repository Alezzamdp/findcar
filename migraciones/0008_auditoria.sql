-- 0008 · Auditoría con lista blanca de columnas. El trigger es SECURITY DEFINER y su dueño es el rol
-- de migraciones (en Supabase, postgres, que salta RLS): app_crm no tiene INSERT en auditoria, así que
-- no puede falsificar filas. Qué se registra lo decide cada trigger con las columnas que se le pasan:
-- una columna nueva NO se audita hasta que alguien la añada a propósito. No se audita contenido de
-- mensajes, notas, fotos ni datos de clientes, ni secretos: esas tablas no tienen trigger.

CREATE OR REPLACE FUNCTION private.auditar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE fila jsonb; a jsonb := NULL; d jsonb := NULL; ag uuid; rid text;
BEGIN
  fila := CASE WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  ag := COALESCE(fila->>'agencia_id', CASE WHEN TG_TABLE_NAME = 'agencias' THEN fila->>'id' END)::uuid;
  rid := COALESCE(fila->>'id', fila->>'vehiculo_id', fila->>'usuario_id', fila->>'agencia_id');
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO a FROM jsonb_each(to_jsonb(OLD)) e WHERE e.key = ANY (TG_ARGV);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT COALESCE(jsonb_object_agg(e.key, e.value), '{}'::jsonb) INTO d FROM jsonb_each(to_jsonb(NEW)) e WHERE e.key = ANY (TG_ARGV);
  END IF;
  -- Un UPDATE que no cambia nada de lo auditado no deja rastro.
  IF TG_OP = 'UPDATE' AND a = d THEN RETURN NULL; END IF;
  INSERT INTO public.auditoria (agencia_id, usuario_id, via, tabla, registro_id, accion, antes, despues)
    VALUES (ag, private.app_usuario(), private.app_via(), TG_TABLE_NAME, rid, lower(TG_OP), a, d);
  RETURN NULL;
END $$
-- @@
REVOKE ALL ON FUNCTION private.auditar() FROM PUBLIC
-- @@
DROP TRIGGER IF EXISTS aud ON vehiculos
-- @@
CREATE TRIGGER aud AFTER INSERT OR UPDATE OR DELETE ON vehiculos FOR EACH ROW
  EXECUTE FUNCTION private.auditar('id', 'codigo', 'marca', 'modelo', 'version', 'anio', 'precio', 'moneda', 'estado')
-- @@
DROP TRIGGER IF EXISTS aud ON vehiculo_costos
-- @@
CREATE TRIGGER aud AFTER INSERT OR UPDATE OR DELETE ON vehiculo_costos FOR EACH ROW
  EXECUTE FUNCTION private.auditar('vehiculo_id', 'costo', 'precio_venta_real')
-- @@
DROP TRIGGER IF EXISTS aud ON vehiculo_gastos
-- @@
CREATE TRIGGER aud AFTER INSERT OR UPDATE OR DELETE ON vehiculo_gastos FOR EACH ROW
  EXECUTE FUNCTION private.auditar('id', 'vehiculo_id', 'tipo', 'monto')
-- @@
DROP TRIGGER IF EXISTS aud ON membresias
-- @@
CREATE TRIGGER aud AFTER INSERT OR UPDATE OR DELETE ON membresias FOR EACH ROW
  EXECUTE FUNCTION private.auditar('usuario_id', 'rol', 'activa')
-- @@
DROP TRIGGER IF EXISTS aud ON membresia_permisos
-- @@
CREATE TRIGGER aud AFTER INSERT OR UPDATE OR DELETE ON membresia_permisos FOR EACH ROW
  EXECUTE FUNCTION private.auditar('usuario_id', 'permiso', 'concedido')
-- @@
DROP TRIGGER IF EXISTS aud ON agencias
-- @@
CREATE TRIGGER aud AFTER INSERT OR UPDATE OR DELETE ON agencias FOR EACH ROW
  EXECUTE FUNCTION private.auditar('slug', 'nombre', 'estado', 'plan')
-- @@
DROP TRIGGER IF EXISTS aud ON agencia_conexiones
-- @@
CREATE TRIGGER aud AFTER INSERT OR UPDATE OR DELETE ON agencia_conexiones FOR EACH ROW
  EXECUTE FUNCTION private.auditar('whatsapp_phone_number_id', 'whatsapp_verificado_en', 'clave_version')
