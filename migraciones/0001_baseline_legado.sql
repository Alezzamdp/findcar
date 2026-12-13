-- 0001 · Línea base: el esquema que antes creaba lib/bd.ts al arrancar (agencia única).
-- Es idempotente: sobre una base que ya lo tiene no cambia nada. Los bloques se separan con «-- @@».

CREATE TABLE IF NOT EXISTS leads (
  id text PRIMARY KEY,
  telefono text NOT NULL,
  perfil_id text NOT NULL,
  perfil_nombre text NOT NULL,
  nombre text NOT NULL,
  email text,
  zona text,
  origen text NOT NULL,
  estado text NOT NULL CHECK (estado IN ('nuevo', 'conversacion', 'visita', 'persona', 'spam')),
  datos jsonb NOT NULL,
  huecos_ofrecidos jsonb NOT NULL,
  motivo_persona text,
  motivo_spam text,
  ms_primer_whatsapp integer,
  creado_en bigint NOT NULL,
  actualizado_en bigint NOT NULL,
  cambio_estado_en bigint NOT NULL
)
-- @@
CREATE TABLE IF NOT EXISTS mensajes (
  orden bigint GENERATED ALWAYS AS IDENTITY,
  lead_id text NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  id text NOT NULL,
  de text NOT NULL CHECK (de IN ('cliente', 'agente')),
  texto text NOT NULL,
  ts bigint NOT NULL,
  plantilla boolean NOT NULL DEFAULT false,
  audio boolean NOT NULL DEFAULT false,
  manual boolean NOT NULL DEFAULT false,
  PRIMARY KEY (lead_id, id)
)
-- @@
CREATE TABLE IF NOT EXISTS visitas (
  hueco_id text PRIMARY KEY,
  lead_id text NOT NULL UNIQUE REFERENCES leads(id) ON DELETE CASCADE,
  texto text NOT NULL,
  nombre text NOT NULL,
  perfil_nombre text NOT NULL,
  prueba boolean NOT NULL
)
-- @@
CREATE TABLE IF NOT EXISTS notas (
  id text PRIMARY KEY,
  lead_id text NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  texto text NOT NULL,
  ts bigint NOT NULL
)
-- @@
CREATE TABLE IF NOT EXISTS tareas (
  id text PRIMARY KEY,
  lead_id text NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  texto text NOT NULL,
  vence text,
  hecha boolean NOT NULL DEFAULT false,
  ts bigint NOT NULL
)
-- @@
CREATE TABLE IF NOT EXISTS actividad (
  id text PRIMARY KEY,
  lead_id text NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  texto text NOT NULL,
  ts bigint NOT NULL
)
-- @@
CREATE TABLE IF NOT EXISTS proyectos (
  id text PRIMARY KEY,
  foto integer NOT NULL,
  tipo text NOT NULL,
  barrio text NOT NULL,
  estado text NOT NULL CHECK (estado IN ('Proyecto', 'Licencias', 'En obra', 'Acabados', 'Entregada')),
  avance integer NOT NULL CHECK (avance BETWEEN 0 AND 100),
  descripcion text NOT NULL,
  lead_id text REFERENCES leads(id) ON DELETE SET NULL
)
-- @@
CREATE TABLE IF NOT EXISTS mensajes_procesados (wamid text PRIMARY KEY)
-- @@
CREATE TABLE IF NOT EXISTS ajustes (id integer PRIMARY KEY CHECK (id = 1), leads_prueba boolean NOT NULL)
-- @@
CREATE TABLE IF NOT EXISTS vehiculos (
  id text PRIMARY KEY,
  codigo text NOT NULL UNIQUE,
  marca text NOT NULL,
  modelo text NOT NULL,
  version text,
  anio integer,
  km integer,
  color text,
  patente text,
  chasis text,
  motor text,
  precio integer,
  moneda text NOT NULL DEFAULT 'ARS' CHECK (moneda IN ('ARS', 'USD')),
  estado text NOT NULL DEFAULT 'disponible' CHECK (estado IN ('disponible', 'reservado', 'vendido')),
  ingreso bigint NOT NULL,
  notas text
)
-- @@
CREATE TABLE IF NOT EXISTS vehiculo_eventos (
  id text PRIMARY KEY,
  vehiculo_id text NOT NULL REFERENCES vehiculos(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  fecha text NOT NULL,
  km integer,
  titulo text NOT NULL,
  detalle text,
  gravedad text,
  monto integer,
  ts bigint NOT NULL
)
-- @@
CREATE TABLE IF NOT EXISTS vehiculo_fotos (
  id text PRIMARY KEY,
  vehiculo_id text NOT NULL REFERENCES vehiculos(id) ON DELETE CASCADE,
  mime text NOT NULL,
  datos text NOT NULL,
  ts bigint NOT NULL
)
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS presupuesto integer
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS cobrado integer
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS etiquetas jsonb NOT NULL DEFAULT '[]'
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS ejemplo boolean NOT NULL DEFAULT false
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS silenciado_en bigint
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS fuente jsonb
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS ms_primera_respuesta integer
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS cierre text CHECK (cierre IN ('si', 'no'))
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS cierre_en bigint
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS motivo_cierre text
-- @@
ALTER TABLE leads ADD COLUMN IF NOT EXISTS vuelta_vista_en bigint
-- @@
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_origen_check
-- @@
ALTER TABLE leads ADD CONSTRAINT leads_origen_check CHECK (origen IN ('formulario', 'whatsapp', 'prueba', 'manual'))
-- @@
ALTER TABLE mensajes ADD COLUMN IF NOT EXISTS entrega text
-- @@
ALTER TABLE mensajes ADD COLUMN IF NOT EXISTS fallo text
-- @@
ALTER TABLE mensajes ADD COLUMN IF NOT EXISTS plantilla_nombre text
-- @@
ALTER TABLE ajustes ADD COLUMN IF NOT EXISTS configuracion jsonb NOT NULL DEFAULT '{}'
-- @@
ALTER TABLE ajustes ADD COLUMN IF NOT EXISTS logos jsonb NOT NULL DEFAULT '{}'
-- @@
ALTER TABLE ajustes ADD COLUMN IF NOT EXISTS ejemplos_de text
-- @@
ALTER TABLE ajustes ADD COLUMN IF NOT EXISTS instrucciones jsonb NOT NULL DEFAULT '{}'
-- @@
ALTER TABLE vehiculos ADD COLUMN IF NOT EXISTS costo integer
