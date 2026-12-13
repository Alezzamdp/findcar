-- 0012 · Las sesiones se pueden invalidar en el servidor.
-- La cookie de sesión está firmada y no guarda estado: hasta ahora cerrar sesión solo la borraba del navegador y seguía
-- valiendo 12 horas. `usuarios.sesiones_desde` (milisegundos) es el instante a partir del cual valen las sesiones de esa
-- persona: toda cookie emitida antes deja de servir. Cerrar sesión y cambiar la contraseña lo adelantan.
-- No toca datos existentes: 0 = todas las sesiones vigentes siguen valiendo.
ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS sesiones_desde bigint NOT NULL DEFAULT 0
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
  UPDATE public.usuarios SET sesiones_desde = private.ahora_ms() WHERE id = r.usuario_id;
  RETURN r.usuario_id;
END $$
