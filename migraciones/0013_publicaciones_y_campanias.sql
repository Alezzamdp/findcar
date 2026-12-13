-- 0013 · Publicaciones y campañas (FINDCAR Publish & Ads), etapa 2.
-- Tablas nuevas, por agencia, con RLS forzada. No toca datos existentes. Mientras no haya conectores reales,
-- toda fila lleva simulado = true. Los tokens de Mercado Libre y Meta NO viven acá: irán cifrados en
-- agencia_conexiones cuando exista el OAuth real.
-- Permisos: ver y preparar = «operar»; fijar los límites de gasto = «configurar» (propietario/administrador).

CREATE TABLE IF NOT EXISTS publicidad_reglas (
  agencia_id uuid PRIMARY KEY REFERENCES agencias(id) ON DELETE CASCADE,
  presupuesto_diario_max integer NOT NULL DEFAULT 0 CHECK (presupuesto_diario_max >= 0),
  gasto_total_max integer NOT NULL DEFAULT 0 CHECK (gasto_total_max >= 0),
  dias_max integer NOT NULL DEFAULT 0 CHECK (dias_max >= 0),
  auto_activar boolean NOT NULL DEFAULT false,
  autorizado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  actualizado_en bigint NOT NULL
)
-- @@
CREATE TABLE IF NOT EXISTS publicaciones (
  agencia_id uuid NOT NULL,
  id text NOT NULL,
  vehiculo_id text NOT NULL,
  canal text NOT NULL CHECK (canal IN ('mercadolibre', 'meta')),
  clave text NOT NULL,
  estado text NOT NULL CHECK (estado IN ('activa', 'pausada', 'cerrada')),
  id_externo text NOT NULL,
  enlace text,
  simulado boolean NOT NULL DEFAULT true,
  titulo text NOT NULL,
  autorizado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_en bigint NOT NULL,
  PRIMARY KEY (agencia_id, id),
  UNIQUE (agencia_id, clave),
  FOREIGN KEY (agencia_id, vehiculo_id) REFERENCES vehiculos (agencia_id, id) ON DELETE CASCADE
)
-- @@
CREATE INDEX IF NOT EXISTS publicaciones_por_vehiculo ON publicaciones (agencia_id, vehiculo_id)
-- @@
CREATE TABLE IF NOT EXISTS campanias (
  agencia_id uuid NOT NULL,
  id text NOT NULL,
  vehiculo_id text NOT NULL,
  clave text NOT NULL,
  objetivo text NOT NULL CHECK (objetivo IN ('mostrar', 'consultas', 'whatsapp', 'trafico', 'unidad')),
  presupuesto_diario integer NOT NULL CHECK (presupuesto_diario > 0),
  dias integer NOT NULL CHECK (dias > 0),
  estado text NOT NULL CHECK (estado IN ('en_revision', 'activa', 'pausada', 'finalizada')),
  id_externo text NOT NULL,
  simulado boolean NOT NULL DEFAULT true,
  autorizado_por uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_en bigint NOT NULL,
  PRIMARY KEY (agencia_id, id),
  UNIQUE (agencia_id, clave),
  FOREIGN KEY (agencia_id, vehiculo_id) REFERENCES vehiculos (agencia_id, id) ON DELETE CASCADE
)
-- @@
CREATE INDEX IF NOT EXISTS campanias_por_vehiculo ON campanias (agencia_id, vehiculo_id)
-- @@
-- Historial de quién hizo qué. Solo se agrega: no se modifica ni se borra desde la aplicación.
CREATE TABLE IF NOT EXISTS publicidad_operaciones (
  agencia_id uuid NOT NULL,
  id text NOT NULL,
  vehiculo_id text,
  tipo text NOT NULL,
  detalle text NOT NULL,
  usuario_id uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  simulado boolean NOT NULL DEFAULT true,
  ts bigint NOT NULL,
  PRIMARY KEY (agencia_id, id)
)
-- @@
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['publicidad_reglas', 'publicaciones', 'campanias', 'publicidad_operaciones'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY aislamiento ON %I AS RESTRICTIVE FOR ALL TO app_crm
      USING (agencia_id = (SELECT private.app_agencia())) WITH CHECK (agencia_id = (SELECT private.app_agencia()))$p$, t);
    EXECUTE format($p$CREATE POLICY ver ON %I FOR SELECT TO app_crm
      USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))$p$, t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['publicaciones', 'campanias'] LOOP
    EXECUTE format($p$CREATE POLICY alta ON %I FOR INSERT TO app_crm
      WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))$p$, t);
    EXECUTE format($p$CREATE POLICY cambio ON %I FOR UPDATE TO app_crm
      USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))
      WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))$p$, t);
  END LOOP;
  EXECUTE $p$CREATE POLICY alta ON publicidad_operaciones FOR INSERT TO app_crm
    WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('operar')))$p$;
  EXECUTE $p$CREATE POLICY alta ON publicidad_reglas FOR INSERT TO app_crm
    WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('configurar')))$p$;
  EXECUTE $p$CREATE POLICY cambio ON publicidad_reglas FOR UPDATE TO app_crm
    USING ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('configurar')))
    WITH CHECK ((SELECT private.app_via()) = 'usuario' AND (SELECT private.app_puede('configurar')))$p$;
END $$
-- @@
GRANT SELECT, INSERT, UPDATE ON publicidad_reglas, publicaciones, campanias TO app_crm
-- @@
GRANT SELECT, INSERT ON publicidad_operaciones TO app_crm
