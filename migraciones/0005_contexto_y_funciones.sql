-- 0005 · Contexto firmado por transacción y funciones de apoyo (todas en el esquema private).
-- El contexto es un texto «JSON|HMAC» que la aplicación escribe con set_config(..., true).
-- La base comprueba la firma y la caducidad, y después vuelve a comprobar en cada consulta que el
-- usuario, la membresía y la agencia siguen activos. Sin firma válida no hay contexto: falla cerrado.
-- Limitación: la firma no protege contra una aplicación comprometida que conozca la clave.

DO $$
DECLARE esq text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pgcrypto') THEN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
      CREATE EXTENSION pgcrypto WITH SCHEMA extensions;
    ELSE
      CREATE EXTENSION pgcrypto;
    END IF;
  END IF;
  SELECT n.nspname INTO esq FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto';
  EXECUTE format($f$CREATE OR REPLACE FUNCTION private.hmac_hex(p_dato text, p_clave bytea) RETURNS text
    LANGUAGE sql STABLE SET search_path = ''
    AS 'SELECT encode(%1$I.hmac(convert_to(p_dato, ''UTF8''), p_clave, ''sha256''), ''hex'')'$f$, esq);
  EXECUTE format($f$CREATE OR REPLACE FUNCTION private.sha256_hex(p_dato text) RETURNS text
    LANGUAGE sql STABLE SET search_path = ''
    AS 'SELECT encode(%1$I.digest(convert_to(p_dato, ''UTF8''), ''sha256''), ''hex'')'$f$, esq);
END $$
-- @@
-- Alta o rotación de la clave del contexto. Solo la ejecuta el rol de migraciones, nunca app_crm.
CREATE OR REPLACE FUNCTION private.fijar_clave_ctx(p_clave text, p_retirar_anteriores boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF length(coalesce(p_clave, '')) < 32 THEN RAISE EXCEPTION 'La clave del contexto debe tener al menos 32 caracteres'; END IF;
  IF p_retirar_anteriores THEN UPDATE private.ctx_claves SET activa = false; END IF;
  INSERT INTO private.ctx_claves (clave) VALUES (convert_to(p_clave, 'UTF8'));
END $$
-- @@
CREATE OR REPLACE FUNCTION private.ctx() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE raw text := nullif(current_setting('app.ctx', true), ''); cuerpo text; firma text; j jsonb;
BEGIN
  IF raw IS NULL OR position('|' IN raw) = 0 THEN RETURN NULL; END IF;
  cuerpo := split_part(raw, '|', 1);
  firma := split_part(raw, '|', 2);
  IF NOT EXISTS (SELECT 1 FROM private.ctx_claves c WHERE c.activa AND private.hmac_hex(cuerpo, c.clave) = firma) THEN
    RETURN NULL;
  END IF;
  j := cuerpo::jsonb;
  IF (j->>'exp')::bigint < (extract(epoch FROM now()) * 1000)::bigint THEN RETURN NULL; END IF;
  RETURN j;
EXCEPTION WHEN others THEN
  RETURN NULL;
END $$
-- @@
-- via: 'identidad' (solo usuario, al entrar), 'usuario' (usuario + agencia), 'sistema' (webhook y asistente de una agencia),
-- 'resolucion' (el webhook buscando a qué agencia pertenece un número) y 'plataforma' (administración global).
CREATE OR REPLACE FUNCTION private.app_via() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$ SELECT private.ctx()->>'v' $$
-- @@
CREATE OR REPLACE FUNCTION private.app_usuario() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT u.id FROM public.usuarios u
  WHERE u.id = (private.ctx()->>'u')::uuid AND u.activo AND private.ctx()->>'v' IN ('identidad', 'usuario', 'plataforma')
$$
-- @@
CREATE OR REPLACE FUNCTION private.app_agencia() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.id FROM public.agencias a
  WHERE a.id = (private.ctx()->>'a')::uuid AND a.estado = 'activa'
    AND (
      private.ctx()->>'v' = 'sistema'
      OR (private.ctx()->>'v' = 'usuario' AND EXISTS (
        SELECT 1 FROM public.membresias m JOIN public.usuarios u ON u.id = m.usuario_id
        WHERE m.agencia_id = a.id AND m.usuario_id = (private.ctx()->>'u')::uuid AND m.activa AND u.activo))
    )
$$
-- @@
CREATE OR REPLACE FUNCTION private.app_rol() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE private.ctx()->>'v'
    WHEN 'sistema' THEN CASE WHEN private.app_agencia() IS NOT NULL THEN 'sistema' END
    WHEN 'usuario' THEN (SELECT m.rol FROM public.membresias m
                         WHERE m.agencia_id = private.app_agencia() AND m.usuario_id = private.app_usuario() AND m.activa)
  END
$$
-- @@
CREATE OR REPLACE FUNCTION private.app_puede(p_permiso text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(
    (SELECT mp.concedido FROM public.membresia_permisos mp
      WHERE mp.agencia_id = private.app_agencia() AND mp.usuario_id = private.app_usuario() AND mp.permiso = p_permiso),
    EXISTS (SELECT 1 FROM public.rol_permisos rp WHERE rp.rol = private.app_rol() AND rp.permiso = p_permiso)
  ) AND private.app_agencia() IS NOT NULL
$$
-- @@
CREATE OR REPLACE FUNCTION private.es_plataforma() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT private.ctx()->>'v' = 'plataforma' AND EXISTS (SELECT 1 FROM public.plataforma_admins p WHERE p.usuario_id = private.app_usuario())
$$
-- @@
-- Nunca queda una agencia sin propietario activo (ni con dos bajas simultáneas: se serializa con la fila de la agencia).
CREATE OR REPLACE FUNCTION private.impedir_sin_propietario() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE pierde boolean;
BEGIN
  IF TG_OP = 'DELETE' THEN
    pierde := OLD.rol = 'propietario' AND OLD.activa;
  ELSE
    pierde := OLD.rol = 'propietario' AND OLD.activa AND (NEW.rol <> 'propietario' OR NOT NEW.activa);
  END IF;
  IF pierde THEN
    PERFORM 1 FROM public.agencias WHERE id = OLD.agencia_id FOR UPDATE;
    IF NOT EXISTS (SELECT 1 FROM public.membresias m WHERE m.agencia_id = OLD.agencia_id
                   AND m.rol = 'propietario' AND m.activa AND m.usuario_id <> OLD.usuario_id) THEN
      RAISE EXCEPTION 'La agencia necesita al menos un propietario activo';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$
-- @@
DROP TRIGGER IF EXISTS sin_propietario ON membresias
-- @@
CREATE TRIGGER sin_propietario BEFORE UPDATE OR DELETE ON membresias
  FOR EACH ROW EXECUTE FUNCTION private.impedir_sin_propietario()
-- @@
-- Alta de una agencia: solo la plataforma. Crea la agencia, su configuración, sus conexiones y su propietario.
CREATE OR REPLACE FUNCTION private.crear_agencia(p_slug text, p_nombre text, p_email_propietario text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a uuid; u uuid; v_email text := lower(trim(p_email_propietario));
BEGIN
  IF NOT private.es_plataforma() THEN RAISE EXCEPTION 'Solo la plataforma puede crear agencias' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.agencias (slug, nombre) VALUES (p_slug, p_nombre) RETURNING id INTO a;
  INSERT INTO public.ajustes (agencia_id, leads_prueba) VALUES (a, false);
  INSERT INTO public.agencia_conexiones (agencia_id) VALUES (a);
  INSERT INTO public.usuarios (email) VALUES (v_email) ON CONFLICT (email) DO NOTHING;
  SELECT us.id INTO u FROM public.usuarios us WHERE us.email = v_email;
  INSERT INTO public.membresias (agencia_id, usuario_id, rol) VALUES (a, u, 'propietario');
  RETURN a;
END $$
-- @@
CREATE OR REPLACE FUNCTION private.cambiar_estado_agencia(p_agencia uuid, p_estado text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT private.es_plataforma() THEN RAISE EXCEPTION 'Solo la plataforma puede cambiar el estado de una agencia' USING ERRCODE = '42501'; END IF;
  UPDATE public.agencias SET estado = p_estado WHERE id = p_agencia;
END $$
-- @@
-- Un número de WhatsApp se vincula como «pendiente»: no enruta nada hasta que la plataforma lo verifica con Meta.
CREATE OR REPLACE FUNCTION private.vincular_numero_whatsapp(p_phone_number_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT private.app_puede('gestionar_conexiones') THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  UPDATE public.agencia_conexiones SET whatsapp_phone_number_id = p_phone_number_id, whatsapp_verificado_en = NULL,
    actualizada_en = (extract(epoch FROM now()) * 1000)::bigint
  WHERE agencia_id = private.app_agencia();
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'No se pudo vincular ese número' USING ERRCODE = '23505';
END $$
-- @@
CREATE OR REPLACE FUNCTION private.confirmar_numero_whatsapp(p_agencia uuid, p_phone_number_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT private.es_plataforma() THEN RAISE EXCEPTION 'Solo la plataforma verifica números' USING ERRCODE = '42501'; END IF;
  UPDATE public.agencia_conexiones SET whatsapp_verificado_en = (extract(epoch FROM now()) * 1000)::bigint
  WHERE agencia_id = p_agencia AND whatsapp_phone_number_id = p_phone_number_id;
END $$
-- @@
CREATE OR REPLACE FUNCTION private.resolver_agencia_por_numero(p_phone_number_id text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF private.app_via() IS DISTINCT FROM 'resolucion' THEN RETURN NULL; END IF;
  RETURN (SELECT c.agencia_id FROM public.agencia_conexiones c JOIN public.agencias a ON a.id = c.agencia_id
          WHERE c.whatsapp_phone_number_id = p_phone_number_id AND c.whatsapp_verificado_en IS NOT NULL AND a.estado = 'activa');
END $$
-- @@
-- Aceptar una invitación: el usuario ya está identificado y el email de su cuenta tiene que ser el invitado.
CREATE OR REPLACE FUNCTION private.aceptar_invitacion(p_token text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE inv public.invitaciones%ROWTYPE; u uuid := private.app_usuario(); ahora bigint := (extract(epoch FROM now()) * 1000)::bigint;
BEGIN
  IF private.app_via() IS DISTINCT FROM 'identidad' OR u IS NULL THEN RAISE EXCEPTION 'Sin identidad' USING ERRCODE = '42501'; END IF;
  SELECT i.* INTO inv FROM public.invitaciones i JOIN public.usuarios us ON us.email = i.email
  WHERE i.token_hash = private.sha256_hex(p_token) AND us.id = u AND i.usada_en IS NULL AND i.expira_en > ahora
    AND EXISTS (SELECT 1 FROM public.agencias a WHERE a.id = i.agencia_id AND a.estado = 'activa')
  FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitación no válida' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.membresias (agencia_id, usuario_id, rol) VALUES (inv.agencia_id, u, inv.rol)
    ON CONFLICT (agencia_id, usuario_id) DO UPDATE SET rol = EXCLUDED.rol, activa = true;
  UPDATE public.invitaciones SET usada_en = ahora WHERE id = inv.id;
  RETURN inv.agencia_id;
END $$
-- @@
-- Catálogo público: solo vehículos disponibles de agencias activas y solo las columnas publicables.
CREATE SCHEMA IF NOT EXISTS publico
-- @@
REVOKE ALL ON SCHEMA publico FROM PUBLIC
-- @@
CREATE OR REPLACE FUNCTION publico.catalogo(p_slug text)
RETURNS TABLE (id text, codigo text, marca text, modelo text, version text, anio integer, km integer, color text,
                precio integer, moneda text, estado text, ingreso bigint, fotos jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT v.id, v.codigo, v.marca, v.modelo, v.version, v.anio, v.km, v.color, v.precio, v.moneda, v.estado, v.ingreso,
         COALESCE((SELECT jsonb_agg(f.id ORDER BY f.ts) FROM public.vehiculo_fotos f
                   WHERE f.agencia_id = v.agencia_id AND f.vehiculo_id = v.id), '[]'::jsonb)
  FROM public.vehiculos v JOIN public.agencias a ON a.id = v.agencia_id
  WHERE a.slug = p_slug AND a.estado = 'activa' AND v.estado = 'disponible'
  ORDER BY v.ingreso DESC
$$
-- @@
CREATE OR REPLACE FUNCTION publico.foto(p_slug text, p_foto_id text) RETURNS TABLE (mime text, datos text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT f.mime, f.datos FROM public.vehiculo_fotos f
  JOIN public.vehiculos v ON v.agencia_id = f.agencia_id AND v.id = f.vehiculo_id
  JOIN public.agencias a ON a.id = v.agencia_id
  WHERE a.slug = p_slug AND a.estado = 'activa' AND v.estado = 'disponible' AND f.id = p_foto_id
$$
-- @@
-- Permisos de ejecución: nada para PUBLIC; app_crm solo lo que necesita.
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS firma FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname IN ('private', 'publico') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f.firma);
  END LOOP;
END $$
-- @@
GRANT USAGE ON SCHEMA private, publico TO app_crm
-- @@
GRANT EXECUTE ON FUNCTION private.app_via(), private.app_usuario(), private.app_agencia(), private.app_rol(),
  private.app_puede(text), private.es_plataforma(), private.crear_agencia(text, text, text),
  private.cambiar_estado_agencia(uuid, text), private.vincular_numero_whatsapp(text),
  private.confirmar_numero_whatsapp(uuid, text), private.resolver_agencia_por_numero(text),
  private.aceptar_invitacion(text), publico.catalogo(text), publico.foto(text, text) TO app_crm
