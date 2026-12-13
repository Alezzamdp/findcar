-- 0002 · Estructura multiagencia: roles de base de datos, esquema private y las tablas nuevas.
-- No toca ninguna tabla del negocio.

CREATE SCHEMA IF NOT EXISTS private
-- @@
REVOKE ALL ON SCHEMA private FROM PUBLIC
-- @@
-- Rol de ejecución: sin login (lo activa el administrador con su contraseña), sin BYPASSRLS, sin DDL.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_crm') THEN
    CREATE ROLE app_crm NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
  -- El rol de migraciones puede asumirlo con SET ROLE (el tráfico normal usa solo app_crm).
  EXECUTE format('GRANT app_crm TO %I', current_user);
END $$
-- @@
REVOKE CREATE ON SCHEMA public FROM PUBLIC
-- @@
REVOKE ALL ON SCHEMA public FROM app_crm
-- @@
GRANT USAGE ON SCHEMA public TO app_crm
-- @@
CREATE TABLE IF NOT EXISTS agencias (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  nombre text NOT NULL CHECK (length(nombre) BETWEEN 1 AND 120),
  -- La baja es lógica: una agencia nunca se borra con un DELETE.
  estado text NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'suspendida', 'baja')),
  plan text NOT NULL DEFAULT 'base',
  zona_horaria text NOT NULL DEFAULT 'America/Argentina/Buenos_Aires',
  creada_en bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint
)
-- @@
CREATE TABLE IF NOT EXISTS usuarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- El id de Supabase Auth (auth.users.id). Sin clave foránea: PGlite no tiene el esquema auth.
  auth_id uuid UNIQUE,
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  nombre text NOT NULL DEFAULT '',
  activo boolean NOT NULL DEFAULT true,
  creado_en bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint
)
-- @@
-- La plataforma es un ámbito aparte: no es un rol de ninguna agencia.
CREATE TABLE IF NOT EXISTS plataforma_admins (
  usuario_id uuid PRIMARY KEY REFERENCES usuarios(id) ON DELETE RESTRICT
)
-- @@
CREATE TABLE IF NOT EXISTS membresias (
  agencia_id uuid NOT NULL REFERENCES agencias(id) ON DELETE RESTRICT,
  usuario_id uuid NOT NULL REFERENCES usuarios(id) ON DELETE RESTRICT,
  rol text NOT NULL CHECK (rol IN ('propietario', 'administrador', 'vendedor')),
  activa boolean NOT NULL DEFAULT true,
  creada_en bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint,
  PRIMARY KEY (agencia_id, usuario_id)
)
-- @@
CREATE INDEX IF NOT EXISTS membresias_por_usuario ON membresias (usuario_id) WHERE activa
-- @@
-- Permisos por rol. 'sistema' es el contexto del webhook y del asistente: nunca ve costos.
CREATE TABLE IF NOT EXISTS rol_permisos (
  rol text NOT NULL,
  permiso text NOT NULL,
  PRIMARY KEY (rol, permiso)
)
-- @@
INSERT INTO rol_permisos (rol, permiso) VALUES
  ('propietario', 'operar'), ('propietario', 'ver_costos'), ('propietario', 'editar_costos'),
  ('propietario', 'ver_gastos'), ('propietario', 'editar_gastos'), ('propietario', 'gestionar_usuarios'),
  ('propietario', 'gestionar_propietarios'), ('propietario', 'configurar'), ('propietario', 'gestionar_conexiones'),
  ('propietario', 'ver_auditoria'), ('propietario', 'ver_uso_ia'), ('propietario', 'reiniciar_datos'),
  ('administrador', 'operar'), ('administrador', 'ver_costos'), ('administrador', 'editar_costos'),
  ('administrador', 'ver_gastos'), ('administrador', 'editar_gastos'), ('administrador', 'gestionar_usuarios'),
  ('administrador', 'configurar'), ('administrador', 'ver_uso_ia'),
  ('vendedor', 'operar'),
  ('sistema', 'operar')
ON CONFLICT DO NOTHING
-- @@
-- Personalización futura: una excepción a los permisos de su rol, solo para un usuario de una agencia.
CREATE TABLE IF NOT EXISTS membresia_permisos (
  agencia_id uuid NOT NULL,
  usuario_id uuid NOT NULL,
  permiso text NOT NULL,
  concedido boolean NOT NULL,
  PRIMARY KEY (agencia_id, usuario_id, permiso),
  FOREIGN KEY (agencia_id, usuario_id) REFERENCES membresias (agencia_id, usuario_id) ON DELETE CASCADE
)
-- @@
-- El token de la invitación se guarda como hash: quien lea la tabla no puede aceptarla.
CREATE TABLE IF NOT EXISTS invitaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  agencia_id uuid NOT NULL REFERENCES agencias(id) ON DELETE RESTRICT,
  email text NOT NULL CHECK (email = lower(email)),
  rol text NOT NULL CHECK (rol IN ('propietario', 'administrador', 'vendedor')),
  token_hash text NOT NULL UNIQUE,
  creada_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creada_en bigint NOT NULL,
  expira_en bigint NOT NULL,
  usada_en bigint
)
-- @@
CREATE TABLE IF NOT EXISTS agencia_conexiones (
  agencia_id uuid PRIMARY KEY REFERENCES agencias(id) ON DELETE RESTRICT,
  -- Un número solo se enruta cuando la plataforma lo ha verificado con Meta (verificado_en no nulo).
  whatsapp_phone_number_id text UNIQUE,
  whatsapp_verificado_en bigint,
  -- Los tokens NO viven en esta tabla: aquí solo la versión de la clave guardada en el gestor de secretos.
  clave_version integer NOT NULL DEFAULT 0,
  actualizada_en bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint
)
-- @@
CREATE TABLE IF NOT EXISTS auditoria (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agencia_id uuid REFERENCES agencias(id) ON DELETE RESTRICT,
  usuario_id uuid,
  via text,
  sesion_bd text NOT NULL DEFAULT session_user,
  ts bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint,
  tabla text NOT NULL,
  registro_id text,
  accion text NOT NULL CHECK (accion IN ('insert', 'update', 'delete')),
  antes jsonb,
  despues jsonb
)
-- @@
CREATE INDEX IF NOT EXISTS auditoria_por_agencia ON auditoria (agencia_id, ts DESC)
-- @@
CREATE TABLE IF NOT EXISTS uso_ia (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  agencia_id uuid NOT NULL REFERENCES agencias(id) ON DELETE RESTRICT,
  usuario_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  ts bigint NOT NULL,
  modelo text NOT NULL,
  origen text NOT NULL DEFAULT 'asistente' CHECK (origen IN ('asistente', 'copiloto')),
  tokens_entrada integer NOT NULL CHECK (tokens_entrada >= 0),
  tokens_salida integer NOT NULL CHECK (tokens_salida >= 0),
  coste_usd numeric(12, 6) NOT NULL CHECK (coste_usd >= 0)
)
-- @@
CREATE INDEX IF NOT EXISTS uso_ia_por_agencia ON uso_ia (agencia_id, ts DESC)
-- @@
-- Claves del contexto firmado. app_crm no tiene ningún permiso sobre este esquema.
CREATE TABLE IF NOT EXISTS private.ctx_claves (
  kid integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  clave bytea NOT NULL,
  activa boolean NOT NULL DEFAULT true,
  creada_en bigint NOT NULL DEFAULT (extract(epoch FROM now()) * 1000)::bigint
)
