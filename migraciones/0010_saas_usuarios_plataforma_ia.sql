-- 0010 · Primera versión navegable del SaaS: datos de agencia, invitaciones completas, identidad (credenciales
-- locales de prueba y vínculo con Supabase Auth), alta y administración desde la plataforma y límites de IA.
-- No borra nada. Cada operación que cambia permisos o estados es una función SECURITY DEFINER que comprueba el
-- contexto firmado (private.ctx()) y el permiso; app_crm no escribe directamente donde la regla es más fina.

CREATE OR REPLACE FUNCTION private.ahora_ms() RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT (extract(epoch FROM now()) * 1000)::bigint $$
-- @@
ALTER TABLE agencias
  ADD COLUMN IF NOT EXISTS nombre_legal text,
  ADD COLUMN IF NOT EXISTS cuit text,
  ADD COLUMN IF NOT EXISTS direccion text,
  ADD COLUMN IF NOT EXISTS telefono text,
  ADD COLUMN IF NOT EXISTS email_contacto text,
  ADD COLUMN IF NOT EXISTS logo_url text,
  ADD COLUMN IF NOT EXISTS pais text NOT NULL DEFAULT 'AR',
  ADD COLUMN IF NOT EXISTS idioma text NOT NULL DEFAULT 'es-AR',
  ADD COLUMN IF NOT EXISTS propietario_principal uuid REFERENCES usuarios(id) ON DELETE RESTRICT
-- @@
ALTER TABLE agencias DROP CONSTRAINT IF EXISTS agencias_cuit_formato
-- @@
ALTER TABLE agencias ADD CONSTRAINT agencias_cuit_formato CHECK (cuit IS NULL OR cuit ~ '^[0-9]{2}-?[0-9]{8}-?[0-9]$')
-- @@
-- Al agregar columnas la agencia local ya existente queda con su primer propietario como principal.
UPDATE agencias a SET propietario_principal = (
  SELECT m.usuario_id FROM membresias m WHERE m.agencia_id = a.id AND m.rol = 'propietario' AND m.activa ORDER BY m.creada_en LIMIT 1)
WHERE propietario_principal IS NULL
-- @@
-- Lo que la propia agencia puede editar de sí misma (el propietario o quien tenga «configurar»). El estado, el plan y
-- el propietario principal solo los cambia la plataforma.
GRANT UPDATE (nombre, zona_horaria, nombre_legal, cuit, direccion, telefono, email_contacto, logo_url, pais, idioma) ON agencias TO app_crm
-- @@
GRANT SELECT (nombre_legal, cuit, direccion, telefono, email_contacto, logo_url, pais, idioma, propietario_principal) ON agencias TO app_crm
-- @@
-- ---- Invitaciones: estado completo, reenvío y revocación ----
ALTER TABLE invitaciones
  ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'equipo' CHECK (tipo IN ('equipo', 'activacion')),
  ADD COLUMN IF NOT EXISTS revocada_en bigint,
  ADD COLUMN IF NOT EXISTS envios integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS ultimo_envio bigint
-- @@
CREATE UNIQUE INDEX IF NOT EXISTS invitaciones_una_pendiente ON invitaciones (agencia_id, email) WHERE usada_en IS NULL AND revocada_en IS NULL
-- @@
-- El hash del token no se lee con SELECT: quien pueda listar invitaciones no puede aceptarlas.
REVOKE SELECT, INSERT, DELETE ON invitaciones FROM app_crm
-- @@
GRANT SELECT (id, agencia_id, email, rol, tipo, creada_por, creada_en, expira_en, usada_en, revocada_en, envios, ultimo_envio) ON invitaciones TO app_crm
-- @@
-- Aceptar: ahora también falla si fue revocada, y no cambia a quien ya es miembro con un rol mayor por una invitación vieja.
CREATE OR REPLACE FUNCTION private.aceptar_invitacion(p_token text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE inv public.invitaciones%ROWTYPE; u uuid := private.app_usuario(); ahora bigint := private.ahora_ms();
BEGIN
  IF private.app_via() IS DISTINCT FROM 'identidad' OR u IS NULL THEN RAISE EXCEPTION 'Sin identidad' USING ERRCODE = '42501'; END IF;
  SELECT i.* INTO inv FROM public.invitaciones i JOIN public.usuarios us ON us.email = i.email
  WHERE i.token_hash = private.sha256_hex(p_token) AND us.id = u AND i.usada_en IS NULL AND i.revocada_en IS NULL AND i.expira_en > ahora
    AND EXISTS (SELECT 1 FROM public.agencias a WHERE a.id = i.agencia_id AND a.estado = 'activa')
  FOR UPDATE OF i;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitación no válida' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.membresias (agencia_id, usuario_id, rol) VALUES (inv.agencia_id, u, inv.rol)
    ON CONFLICT (agencia_id, usuario_id) DO UPDATE SET rol = EXCLUDED.rol, activa = true;
  UPDATE public.invitaciones SET usada_en = ahora WHERE id = inv.id;
  INSERT INTO public.auditoria (agencia_id, usuario_id, via, tabla, registro_id, accion, despues)
    VALUES (inv.agencia_id, u, 'identidad', 'invitaciones', inv.id::text, 'update', jsonb_build_object('estado', 'aceptada', 'rol', inv.rol));
  RETURN inv.agencia_id;
END $$
-- @@
CREATE OR REPLACE FUNCTION private.invitar(p_email text, p_rol text, p_token_hash text, p_expira bigint) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ag uuid := private.app_agencia(); id uuid; v_email text := lower(trim(p_email)); ahora bigint := private.ahora_ms();
BEGIN
  IF private.app_via() IS DISTINCT FROM 'usuario' OR ag IS NULL OR NOT private.app_puede('gestionar_usuarios') THEN
    RAISE EXCEPTION 'Sin permiso para invitar' USING ERRCODE = '42501';
  END IF;
  IF p_rol NOT IN ('propietario', 'administrador', 'vendedor') THEN RAISE EXCEPTION 'Rol no válido' USING ERRCODE = '22023'; END IF;
  IF p_rol = 'propietario' AND NOT private.app_puede('gestionar_propietarios') THEN
    RAISE EXCEPTION 'Solo un propietario puede invitar a otro propietario' USING ERRCODE = '42501';
  END IF;
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Correo no válido' USING ERRCODE = '22023'; END IF;
  IF p_expira <= ahora THEN RAISE EXCEPTION 'La invitación ya nace vencida' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.membresias m JOIN public.usuarios u ON u.id = m.usuario_id WHERE m.agencia_id = ag AND u.email = v_email AND m.activa) THEN
    RAISE EXCEPTION 'Esa persona ya es parte del equipo' USING ERRCODE = '23505';
  END IF;
  -- Una invitación vencida que nadie usó deja de bloquear: se marca revocada y se emite una nueva.
  UPDATE public.invitaciones SET revocada_en = ahora
   WHERE agencia_id = ag AND email = v_email AND usada_en IS NULL AND revocada_en IS NULL AND expira_en <= ahora;
  BEGIN
    INSERT INTO public.invitaciones (agencia_id, email, rol, token_hash, creada_por, creada_en, expira_en, ultimo_envio)
      VALUES (ag, v_email, p_rol, p_token_hash, private.app_usuario(), ahora, p_expira, ahora) RETURNING invitaciones.id INTO id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Ya hay una invitación pendiente para ese correo' USING ERRCODE = '23505';
  END;
  INSERT INTO public.auditoria (agencia_id, usuario_id, via, tabla, registro_id, accion, despues)
    VALUES (ag, private.app_usuario(), 'usuario', 'invitaciones', id::text, 'insert', jsonb_build_object('email', v_email, 'rol', p_rol));
  RETURN id;
END $$
-- @@
CREATE OR REPLACE FUNCTION private.reenviar_invitacion(p_id uuid, p_token_hash text, p_expira bigint) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ag uuid := private.app_agencia(); inv public.invitaciones%ROWTYPE; ahora bigint := private.ahora_ms();
BEGIN
  IF private.app_via() IS DISTINCT FROM 'usuario' OR ag IS NULL OR NOT private.app_puede('gestionar_usuarios') THEN
    RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO inv FROM public.invitaciones WHERE id = p_id AND agencia_id = ag AND usada_en IS NULL AND revocada_en IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La invitación no existe o ya no está pendiente' USING ERRCODE = '42501'; END IF;
  IF inv.rol = 'propietario' AND NOT private.app_puede('gestionar_propietarios') THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  IF p_expira <= ahora THEN RAISE EXCEPTION 'La invitación ya nace vencida' USING ERRCODE = '22023'; END IF;
  UPDATE public.invitaciones SET token_hash = p_token_hash, expira_en = p_expira, envios = envios + 1, ultimo_envio = ahora WHERE id = p_id;
  INSERT INTO public.auditoria (agencia_id, usuario_id, via, tabla, registro_id, accion, despues)
    VALUES (ag, private.app_usuario(), 'usuario', 'invitaciones', p_id::text, 'update', jsonb_build_object('estado', 'reenviada'));
END $$
-- @@
CREATE OR REPLACE FUNCTION private.revocar_invitacion(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ag uuid := private.app_agencia(); inv public.invitaciones%ROWTYPE;
BEGIN
  IF private.app_via() IS DISTINCT FROM 'usuario' OR ag IS NULL OR NOT private.app_puede('gestionar_usuarios') THEN
    RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO inv FROM public.invitaciones WHERE id = p_id AND agencia_id = ag AND usada_en IS NULL AND revocada_en IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La invitación no existe o ya no está pendiente' USING ERRCODE = '42501'; END IF;
  IF inv.rol = 'propietario' AND NOT private.app_puede('gestionar_propietarios') THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  UPDATE public.invitaciones SET revocada_en = private.ahora_ms() WHERE id = p_id;
  INSERT INTO public.auditoria (agencia_id, usuario_id, via, tabla, registro_id, accion, despues)
    VALUES (ag, private.app_usuario(), 'usuario', 'invitaciones', p_id::text, 'update', jsonb_build_object('estado', 'revocada'));
END $$
-- @@
-- El equipo de la agencia activa, con la última actividad que la auditoría conozca (no hay otra fuente fiable).
CREATE OR REPLACE FUNCTION private.listar_equipo()
RETURNS TABLE (usuario_id uuid, email text, nombre text, rol text, activa boolean, desde bigint, ultima_actividad bigint, es_yo boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.usuario_id, u.email, u.nombre, m.rol, m.activa, m.creada_en,
         (SELECT max(a.ts) FROM public.auditoria a WHERE a.agencia_id = m.agencia_id AND a.usuario_id = m.usuario_id),
         m.usuario_id = private.app_usuario()
  FROM public.membresias m JOIN public.usuarios u ON u.id = m.usuario_id
  WHERE m.agencia_id = private.app_agencia() AND private.app_via() = 'usuario' AND private.app_puede('gestionar_usuarios')
  ORDER BY m.activa DESC, CASE m.rol WHEN 'propietario' THEN 0 WHEN 'administrador' THEN 1 ELSE 2 END, u.email
$$
-- @@
-- ---- Identidad ----
-- Credenciales del MODO LOCAL de prueba (sin Supabase Auth). Con Supabase Auth esta tabla queda vacía: la contraseña
-- vive en Supabase. app_crm no tiene ningún permiso sobre ella; solo las funciones de abajo la tocan.
CREATE TABLE IF NOT EXISTS private.credenciales (
  usuario_id uuid PRIMARY KEY REFERENCES public.usuarios(id) ON DELETE CASCADE,
  hash text NOT NULL,
  actualizada_en bigint NOT NULL DEFAULT private.ahora_ms()
)
-- @@
CREATE TABLE IF NOT EXISTS private.reinicios_clave (
  token_hash text PRIMARY KEY,
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  expira_en bigint NOT NULL,
  usado_en bigint
)
-- @@
REVOKE ALL ON private.credenciales, private.reinicios_clave FROM PUBLIC, app_crm
-- @@
CREATE OR REPLACE FUNCTION private.credencial_de(p_email text) RETURNS TABLE (usuario_id uuid, hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT c.usuario_id, c.hash FROM private.credenciales c JOIN public.usuarios u ON u.id = c.usuario_id
  WHERE private.app_via() = 'resolucion' AND u.email = lower(trim(p_email)) AND u.activo
$$
-- @@
-- Alta de una cuenta con una invitación (la única forma de que exista un usuario nuevo con contraseña local).
CREATE OR REPLACE FUNCTION private.registrar_por_invitacion(p_token text, p_nombre text, p_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE inv public.invitaciones%ROWTYPE; u uuid;
BEGIN
  IF private.app_via() IS DISTINCT FROM 'resolucion' THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  SELECT i.* INTO inv FROM public.invitaciones i
  WHERE i.token_hash = private.sha256_hex(p_token) AND i.usada_en IS NULL AND i.revocada_en IS NULL AND i.expira_en > private.ahora_ms()
    AND EXISTS (SELECT 1 FROM public.agencias a WHERE a.id = i.agencia_id AND a.estado = 'activa');
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitación no válida' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.usuarios (email, nombre) VALUES (inv.email, left(coalesce(p_nombre, ''), 120)) ON CONFLICT (email) DO NOTHING;
  SELECT us.id INTO u FROM public.usuarios us WHERE us.email = inv.email AND us.activo;
  IF u IS NULL THEN RAISE EXCEPTION 'Invitación no válida' USING ERRCODE = '42501'; END IF;
  -- Quien ya tenía contraseña no la pisa con una invitación: tendrá que iniciar sesión.
  INSERT INTO private.credenciales (usuario_id, hash) VALUES (u, p_hash) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RAISE EXCEPTION 'Esa cuenta ya existe: inicia sesión para aceptar la invitación' USING ERRCODE = '23505'; END IF;
  RETURN u;
END $$
-- @@
CREATE OR REPLACE FUNCTION private.pedir_reinicio_clave(p_email text, p_token_hash text, p_expira bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE u uuid;
BEGIN
  IF private.app_via() IS DISTINCT FROM 'resolucion' THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  SELECT c.usuario_id INTO u FROM private.credenciales c JOIN public.usuarios us ON us.id = c.usuario_id WHERE us.email = lower(trim(p_email)) AND us.activo;
  IF u IS NULL THEN RETURN false; END IF;
  INSERT INTO private.reinicios_clave (token_hash, usuario_id, expira_en) VALUES (p_token_hash, u, p_expira);
  RETURN true;
END $$
-- @@
CREATE OR REPLACE FUNCTION private.aplicar_reinicio_clave(p_token text, p_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r private.reinicios_clave%ROWTYPE;
BEGIN
  IF private.app_via() IS DISTINCT FROM 'resolucion' THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM private.reinicios_clave WHERE token_hash = private.sha256_hex(p_token) AND usado_en IS NULL AND expira_en > private.ahora_ms() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'El enlace no es válido o venció' USING ERRCODE = '42501'; END IF;
  UPDATE private.reinicios_clave SET usado_en = private.ahora_ms() WHERE token_hash = r.token_hash;
  UPDATE private.credenciales SET hash = p_hash, actualizada_en = private.ahora_ms() WHERE usuario_id = r.usuario_id;
  RETURN r.usuario_id;
END $$
-- @@
-- Con Supabase Auth: el usuario que firma el JWT (sub) se liga a la fila de `usuarios` por su correo la primera vez.
-- Nunca crea usuarios: quien no fue dado de alta o invitado no entra.
CREATE OR REPLACE FUNCTION private.usuario_por_auth(p_auth_id uuid, p_email text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE u uuid;
BEGIN
  IF private.app_via() IS DISTINCT FROM 'resolucion' THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  SELECT id INTO u FROM public.usuarios WHERE auth_id = p_auth_id AND activo;
  IF u IS NOT NULL THEN RETURN u; END IF;
  UPDATE public.usuarios SET auth_id = p_auth_id WHERE email = lower(trim(p_email)) AND auth_id IS NULL AND activo RETURNING id INTO u;
  RETURN u;
END $$
-- @@
-- ---- Plataforma ----
-- Alta consistente: agencia + configuración + conexiones + propietario (con membresía ya creada, nunca huérfana) +
-- invitación de activación para que el propietario fije su acceso + auditoría. Todo en la transacción del llamante.
CREATE OR REPLACE FUNCTION private.alta_agencia(p_slug text, p_nombre text, p_email_propietario text, p_datos jsonb, p_token_hash text, p_expira bigint)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE a uuid; u uuid; v_email text := lower(trim(p_email_propietario)); d jsonb := coalesce(p_datos, '{}'::jsonb); ahora bigint := private.ahora_ms();
BEGIN
  IF NOT private.es_plataforma() THEN RAISE EXCEPTION 'Solo la plataforma puede crear agencias' USING ERRCODE = '42501'; END IF;
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'Correo del propietario no válido' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.agencias (slug, nombre, nombre_legal, cuit, direccion, telefono, email_contacto, pais, idioma, zona_horaria, plan)
  VALUES (p_slug, p_nombre, nullif(d->>'nombre_legal', ''), nullif(d->>'cuit', ''), nullif(d->>'direccion', ''), nullif(d->>'telefono', ''),
          nullif(d->>'email_contacto', ''), coalesce(nullif(d->>'pais', ''), 'AR'), coalesce(nullif(d->>'idioma', ''), 'es-AR'),
          coalesce(nullif(d->>'zona_horaria', ''), 'America/Argentina/Buenos_Aires'), coalesce(nullif(d->>'plan', ''), 'base'))
  RETURNING id INTO a;
  INSERT INTO public.ajustes (agencia_id, leads_prueba) VALUES (a, false);
  INSERT INTO public.agencia_conexiones (agencia_id) VALUES (a);
  INSERT INTO public.agencia_limites_ia (agencia_id) VALUES (a);
  INSERT INTO public.usuarios (email) VALUES (v_email) ON CONFLICT (email) DO NOTHING;
  SELECT us.id INTO u FROM public.usuarios us WHERE us.email = v_email AND us.activo;
  IF u IS NULL THEN RAISE EXCEPTION 'Ese usuario está desactivado' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.membresias (agencia_id, usuario_id, rol) VALUES (a, u, 'propietario');
  UPDATE public.agencias SET propietario_principal = u WHERE id = a;
  INSERT INTO public.invitaciones (agencia_id, email, rol, tipo, token_hash, creada_por, creada_en, expira_en, ultimo_envio)
    VALUES (a, v_email, 'propietario', 'activacion', p_token_hash, private.app_usuario(), ahora, p_expira, ahora);
  -- La auditoría de la alta la deja el trigger de agencias (con la vía y el usuario de plataforma).
  RETURN a;
END $$
-- @@
CREATE OR REPLACE FUNCTION private.editar_agencia_plataforma(p_agencia uuid, p_datos jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE d jsonb := coalesce(p_datos, '{}'::jsonb);
BEGIN
  IF NOT private.es_plataforma() THEN RAISE EXCEPTION 'Solo la plataforma' USING ERRCODE = '42501'; END IF;
  UPDATE public.agencias SET
    nombre = coalesce(nullif(d->>'nombre', ''), nombre),
    nombre_legal = CASE WHEN d ? 'nombre_legal' THEN nullif(d->>'nombre_legal', '') ELSE nombre_legal END,
    cuit = CASE WHEN d ? 'cuit' THEN nullif(d->>'cuit', '') ELSE cuit END,
    direccion = CASE WHEN d ? 'direccion' THEN nullif(d->>'direccion', '') ELSE direccion END,
    telefono = CASE WHEN d ? 'telefono' THEN nullif(d->>'telefono', '') ELSE telefono END,
    email_contacto = CASE WHEN d ? 'email_contacto' THEN nullif(d->>'email_contacto', '') ELSE email_contacto END,
    plan = coalesce(nullif(d->>'plan', ''), plan)
  WHERE id = p_agencia;
  IF NOT FOUND THEN RAISE EXCEPTION 'La agencia no existe' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.auditoria (agencia_id, usuario_id, via, tabla, registro_id, accion, despues)
    VALUES (p_agencia, private.app_usuario(), 'plataforma', 'agencias', p_agencia::text, 'update', d - 'cuit');
END $$
-- @@
CREATE OR REPLACE FUNCTION private.cambiar_estado_agencia(p_agencia uuid, p_estado text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT private.es_plataforma() THEN RAISE EXCEPTION 'Solo la plataforma puede cambiar el estado de una agencia' USING ERRCODE = '42501'; END IF;
  UPDATE public.agencias SET estado = p_estado WHERE id = p_agencia;
  IF NOT FOUND THEN RAISE EXCEPTION 'La agencia no existe' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.auditoria (agencia_id, usuario_id, via, tabla, registro_id, accion, despues)
    VALUES (p_agencia, private.app_usuario(), 'plataforma', 'agencias', p_agencia::text, 'update', jsonb_build_object('estado', p_estado));
END $$
-- @@
-- ---- Límites y uso de IA ----
CREATE TABLE IF NOT EXISTS agencia_limites_ia (
  agencia_id uuid PRIMARY KEY REFERENCES agencias(id) ON DELETE RESTRICT,
  -- NULL = sin límite.
  limite_diario_usd numeric(12, 4) CHECK (limite_diario_usd IS NULL OR limite_diario_usd >= 0),
  limite_mensual_usd numeric(12, 4) CHECK (limite_mensual_usd IS NULL OR limite_mensual_usd >= 0),
  bloquear boolean NOT NULL DEFAULT true,
  alerta_pct integer NOT NULL DEFAULT 80 CHECK (alerta_pct BETWEEN 1 AND 100),
  actualizado_en bigint NOT NULL DEFAULT private.ahora_ms()
)
-- @@
INSERT INTO agencia_limites_ia (agencia_id) SELECT id FROM agencias ON CONFLICT DO NOTHING
-- @@
-- Precios por millón de tokens, cargados por la plataforma. Sin precio cargado el costo queda en 0 y la fila dice
-- coste_conocido = false: no se inventa ninguna cifra.
CREATE TABLE IF NOT EXISTS precios_modelo_ia (
  modelo text PRIMARY KEY,
  usd_millon_entrada numeric(12, 6) NOT NULL CHECK (usd_millon_entrada >= 0),
  usd_millon_salida numeric(12, 6) NOT NULL CHECK (usd_millon_salida >= 0),
  actualizado_en bigint NOT NULL DEFAULT private.ahora_ms()
)
-- @@
ALTER TABLE uso_ia
  ADD COLUMN IF NOT EXISTS operacion text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS resultado text NOT NULL DEFAULT 'ok' CHECK (resultado IN ('ok', 'error', 'bloqueado')),
  ADD COLUMN IF NOT EXISTS coste_conocido boolean NOT NULL DEFAULT true
-- @@
ALTER TABLE agencia_limites_ia ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE agencia_limites_ia FORCE ROW LEVEL SECURITY
-- @@
ALTER TABLE precios_modelo_ia ENABLE ROW LEVEL SECURITY
-- @@
ALTER TABLE precios_modelo_ia FORCE ROW LEVEL SECURITY
-- @@
DROP POLICY IF EXISTS ver ON agencia_limites_ia
-- @@
CREATE POLICY ver ON agencia_limites_ia FOR SELECT TO app_crm
  USING (agencia_id = (SELECT private.app_agencia()) AND (SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('ver_uso_ia')))
-- @@
GRANT SELECT ON agencia_limites_ia TO app_crm
-- @@
-- La inserción pasa por registrar_uso_ia (calcula el costo en el servidor de base de datos): nadie lo falsifica a mano.
REVOKE INSERT ON uso_ia FROM app_crm
-- @@
CREATE OR REPLACE FUNCTION private.registrar_uso_ia(p_modelo text, p_origen text, p_operacion text, p_entrada integer, p_salida integer, p_resultado text)
RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE ag uuid := private.app_agencia(); pr public.precios_modelo_ia%ROWTYPE; coste numeric := 0; conocido boolean := false; id bigint;
BEGIN
  IF ag IS NULL OR private.app_via() NOT IN ('usuario', 'sistema') OR NOT private.app_puede('operar') THEN
    RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO pr FROM public.precios_modelo_ia WHERE modelo = p_modelo;
  IF FOUND THEN
    coste := (p_entrada * pr.usd_millon_entrada + p_salida * pr.usd_millon_salida) / 1000000.0;
    conocido := true;
  END IF;
  INSERT INTO public.uso_ia (agencia_id, usuario_id, ts, modelo, origen, operacion, tokens_entrada, tokens_salida, coste_usd, resultado, coste_conocido)
    VALUES (ag, private.app_usuario(), private.ahora_ms(), p_modelo, p_origen, left(coalesce(p_operacion, ''), 80), p_entrada, p_salida, round(coste, 6), p_resultado, conocido)
    RETURNING uso_ia.id INTO id;
  RETURN id;
END $$
-- @@
-- Consumo del día y del mes (en la zona horaria de la agencia) frente a sus límites. Lo puede ver el sistema (para
-- bloquear antes de llamar al modelo) y quien tenga ver_uso_ia.
CREATE OR REPLACE FUNCTION private.estado_uso_ia()
RETURNS TABLE (dia_usd numeric, mes_usd numeric, limite_diario_usd numeric, limite_mensual_usd numeric, bloquear boolean, alerta_pct integer,
               en_alerta boolean, superado boolean, bloqueado boolean, sin_precio integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE ag uuid := private.app_agencia(); z text; ini_dia bigint; ini_mes bigint; l public.agencia_limites_ia%ROWTYPE; d numeric; m numeric; sp integer;
BEGIN
  IF ag IS NULL OR NOT (private.app_via() = 'sistema' OR private.app_puede('ver_uso_ia')) THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  SELECT zona_horaria INTO z FROM public.agencias WHERE id = ag;
  ini_dia := (extract(epoch FROM (date_trunc('day', now() AT TIME ZONE z) AT TIME ZONE z)) * 1000)::bigint;
  ini_mes := (extract(epoch FROM (date_trunc('month', now() AT TIME ZONE z) AT TIME ZONE z)) * 1000)::bigint;
  SELECT * INTO l FROM public.agencia_limites_ia WHERE agencia_id = ag;
  IF NOT FOUND THEN l.bloquear := true; l.alerta_pct := 80; END IF;
  SELECT coalesce(sum(coste_usd) FILTER (WHERE ts >= ini_dia), 0), coalesce(sum(coste_usd) FILTER (WHERE ts >= ini_mes), 0),
         count(*) FILTER (WHERE ts >= ini_mes AND NOT coste_conocido)::integer
    INTO d, m, sp FROM public.uso_ia WHERE agencia_id = ag AND ts >= ini_mes AND resultado <> 'bloqueado';
  RETURN QUERY SELECT d, m, l.limite_diario_usd, l.limite_mensual_usd, l.bloquear, l.alerta_pct,
    (l.limite_diario_usd IS NOT NULL AND d >= l.limite_diario_usd * l.alerta_pct / 100.0) OR (l.limite_mensual_usd IS NOT NULL AND m >= l.limite_mensual_usd * l.alerta_pct / 100.0),
    (l.limite_diario_usd IS NOT NULL AND d >= l.limite_diario_usd) OR (l.limite_mensual_usd IS NOT NULL AND m >= l.limite_mensual_usd),
    l.bloquear AND ((l.limite_diario_usd IS NOT NULL AND d >= l.limite_diario_usd) OR (l.limite_mensual_usd IS NOT NULL AND m >= l.limite_mensual_usd)),
    sp;
END $$
-- @@
CREATE OR REPLACE FUNCTION private.fijar_limites_ia(p_agencia uuid, p_diario numeric, p_mensual numeric, p_bloquear boolean, p_alerta integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT private.es_plataforma() THEN RAISE EXCEPTION 'Solo la plataforma' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.agencia_limites_ia (agencia_id, limite_diario_usd, limite_mensual_usd, bloquear, alerta_pct, actualizado_en)
    VALUES (p_agencia, p_diario, p_mensual, p_bloquear, p_alerta, private.ahora_ms())
  ON CONFLICT (agencia_id) DO UPDATE SET limite_diario_usd = EXCLUDED.limite_diario_usd, limite_mensual_usd = EXCLUDED.limite_mensual_usd,
    bloquear = EXCLUDED.bloquear, alerta_pct = EXCLUDED.alerta_pct, actualizado_en = EXCLUDED.actualizado_en;
  INSERT INTO public.auditoria (agencia_id, usuario_id, via, tabla, registro_id, accion, despues)
    VALUES (p_agencia, private.app_usuario(), 'plataforma', 'agencia_limites_ia', p_agencia::text, 'update',
            jsonb_build_object('diario', p_diario, 'mensual', p_mensual, 'bloquear', p_bloquear, 'alerta', p_alerta));
END $$
-- @@
CREATE OR REPLACE FUNCTION private.fijar_precio_modelo_ia(p_modelo text, p_entrada numeric, p_salida numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT private.es_plataforma() THEN RAISE EXCEPTION 'Solo la plataforma' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.precios_modelo_ia (modelo, usd_millon_entrada, usd_millon_salida, actualizado_en) VALUES (p_modelo, p_entrada, p_salida, private.ahora_ms())
  ON CONFLICT (modelo) DO UPDATE SET usd_millon_entrada = EXCLUDED.usd_millon_entrada, usd_millon_salida = EXCLUDED.usd_millon_salida, actualizado_en = EXCLUDED.actualizado_en;
END $$
-- @@
-- Lo que la plataforma ve de cada agencia: datos de cuenta y totales. Ni clientes, ni conversaciones, ni costos de vehículos.
CREATE OR REPLACE FUNCTION private.listar_agencias_plataforma()
RETURNS TABLE (id uuid, slug text, nombre text, estado text, plan text, creada_en bigint, propietario_email text, usuarios_activos integer,
               invitaciones_pendientes integer, whatsapp_verificado boolean, ultima_actividad bigint, uso_mes_usd numeric, usos_mes integer,
               errores_ia_mes integer, limite_mensual_usd numeric, limite_diario_usd numeric, bloquear boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.id, a.slug, a.nombre, a.estado, a.plan, a.creada_en, po.email,
         (SELECT count(*)::integer FROM public.membresias m WHERE m.agencia_id = a.id AND m.activa),
         (SELECT count(*)::integer FROM public.invitaciones i WHERE i.agencia_id = a.id AND i.usada_en IS NULL AND i.revocada_en IS NULL AND i.expira_en > private.ahora_ms()),
         coalesce(c.whatsapp_verificado_en IS NOT NULL, false),
         (SELECT max(x.ts) FROM public.auditoria x WHERE x.agencia_id = a.id),
         coalesce((SELECT sum(u.coste_usd) FROM public.uso_ia u WHERE u.agencia_id = a.id AND u.ts >= (extract(epoch FROM date_trunc('month', now())) * 1000)::bigint AND u.resultado <> 'bloqueado'), 0),
         (SELECT count(*)::integer FROM public.uso_ia u WHERE u.agencia_id = a.id AND u.ts >= (extract(epoch FROM date_trunc('month', now())) * 1000)::bigint),
         (SELECT count(*)::integer FROM public.uso_ia u WHERE u.agencia_id = a.id AND u.resultado = 'error' AND u.ts >= (extract(epoch FROM date_trunc('month', now())) * 1000)::bigint),
         l.limite_mensual_usd, l.limite_diario_usd, l.bloquear
  FROM public.agencias a
  LEFT JOIN public.usuarios po ON po.id = a.propietario_principal
  LEFT JOIN public.agencia_conexiones c ON c.agencia_id = a.id
  LEFT JOIN public.agencia_limites_ia l ON l.agencia_id = a.id
  WHERE private.es_plataforma()
  ORDER BY a.creada_en DESC
$$
-- @@
CREATE OR REPLACE FUNCTION private.agencia_plataforma(p_agencia uuid)
RETURNS TABLE (id uuid, slug text, nombre text, nombre_legal text, cuit text, direccion text, telefono text, email_contacto text, pais text, idioma text, zona_horaria text, estado text, plan text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT a.id, a.slug, a.nombre, a.nombre_legal, a.cuit, a.direccion, a.telefono, a.email_contacto, a.pais, a.idioma, a.zona_horaria, a.estado, a.plan
  FROM public.agencias a WHERE a.id = p_agencia AND private.es_plataforma()
$$
-- @@
GRANT EXECUTE ON FUNCTION
  private.ahora_ms(), private.invitar(text, text, text, bigint), private.reenviar_invitacion(uuid, text, bigint), private.revocar_invitacion(uuid),
  private.listar_equipo(), private.credencial_de(text), private.registrar_por_invitacion(text, text, text), private.pedir_reinicio_clave(text, text, bigint),
  private.aplicar_reinicio_clave(text, text), private.usuario_por_auth(uuid, text),
  private.alta_agencia(text, text, text, jsonb, text, bigint), private.editar_agencia_plataforma(uuid, jsonb), private.cambiar_estado_agencia(uuid, text),
  private.registrar_uso_ia(text, text, text, integer, integer, text), private.estado_uso_ia(), private.fijar_limites_ia(uuid, numeric, numeric, boolean, integer),
  private.fijar_precio_modelo_ia(text, numeric, numeric), private.listar_agencias_plataforma(), private.agencia_plataforma(uuid)
TO app_crm
-- @@
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC
-- @@
GRANT EXECUTE ON FUNCTION private.ahora_ms() TO app_crm
-- @@
-- Qué invitación es un enlace (antes de tener cuenta): solo lo que la persona necesita ver para aceptarla.
CREATE OR REPLACE FUNCTION private.invitacion_por_token(p_token text)
RETURNS TABLE (email text, rol text, agencia text, tipo text, estado text, expira_en bigint, cuenta_existe boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT i.email, i.rol, a.nombre, i.tipo,
         CASE WHEN i.usada_en IS NOT NULL THEN 'usada' WHEN i.revocada_en IS NOT NULL THEN 'revocada'
              WHEN i.expira_en <= private.ahora_ms() THEN 'vencida' WHEN a.estado <> 'activa' THEN 'agencia_inactiva' ELSE 'pendiente' END,
         i.expira_en,
         EXISTS (SELECT 1 FROM public.usuarios u WHERE u.email = i.email)
  FROM public.invitaciones i JOIN public.agencias a ON a.id = i.agencia_id
  WHERE private.app_via() = 'resolucion' AND i.token_hash = private.sha256_hex(p_token)
$$
-- @@
-- Con Supabase Auth la contraseña no vive aquí: solo se asegura la fila del usuario invitado.
CREATE OR REPLACE FUNCTION private.crear_usuario_por_invitacion(p_token text, p_nombre text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE inv public.invitaciones%ROWTYPE; u uuid;
BEGIN
  IF private.app_via() IS DISTINCT FROM 'resolucion' THEN RAISE EXCEPTION 'Sin permiso' USING ERRCODE = '42501'; END IF;
  SELECT i.* INTO inv FROM public.invitaciones i
  WHERE i.token_hash = private.sha256_hex(p_token) AND i.usada_en IS NULL AND i.revocada_en IS NULL AND i.expira_en > private.ahora_ms()
    AND EXISTS (SELECT 1 FROM public.agencias a WHERE a.id = i.agencia_id AND a.estado = 'activa');
  IF NOT FOUND THEN RAISE EXCEPTION 'Invitación no válida' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.usuarios (email, nombre) VALUES (inv.email, left(coalesce(p_nombre, ''), 120)) ON CONFLICT (email) DO NOTHING;
  SELECT us.id INTO u FROM public.usuarios us WHERE us.email = inv.email AND us.activo;
  RETURN u;
END $$
-- @@
REVOKE ALL ON FUNCTION private.invitacion_por_token(text), private.crear_usuario_por_invitacion(text, text) FROM PUBLIC
-- @@
GRANT EXECUTE ON FUNCTION private.invitacion_por_token(text), private.crear_usuario_por_invitacion(text, text) TO app_crm
-- @@
CREATE OR REPLACE FUNCTION private.listar_precios_ia() RETURNS TABLE (modelo text, usd_millon_entrada numeric, usd_millon_salida numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p.modelo, p.usd_millon_entrada, p.usd_millon_salida FROM public.precios_modelo_ia p WHERE private.es_plataforma() ORDER BY p.modelo
$$
-- @@
REVOKE ALL ON FUNCTION private.listar_precios_ia() FROM PUBLIC
-- @@
GRANT EXECUTE ON FUNCTION private.listar_precios_ia() TO app_crm
