-- 0004 · Claves primarias y foráneas compuestas con agencia_id: dos agencias pueden tener el mismo
-- teléfono, el mismo horario de visita o el mismo código de vehículo sin chocar, y ninguna fila
-- hija puede apuntar a un padre de otra agencia. Todo en la transacción de la migración.

-- Se quitan todas las claves foráneas de las tablas del negocio (se vuelven a crear compuestas abajo).
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conrelid::regclass AS tabla, conname FROM pg_constraint
    WHERE contype = 'f' AND connamespace = 'public'::regnamespace
      AND conrelid::regclass::text IN ('mensajes','visitas','notas','tareas','actividad','proyectos','vehiculo_eventos','vehiculo_fotos')
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.tabla, c.conname);
  END LOOP;
END $$
-- @@
ALTER TABLE leads ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE mensajes ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE visitas ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE notas ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE tareas ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE actividad ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE proyectos ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE mensajes_procesados ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE ajustes ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE vehiculos ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE vehiculo_eventos ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE vehiculo_fotos ALTER COLUMN agencia_id SET NOT NULL
-- @@
ALTER TABLE leads DROP CONSTRAINT leads_pkey, ADD PRIMARY KEY (agencia_id, id)
-- @@
ALTER TABLE leads ADD CONSTRAINT leads_agencia_fk FOREIGN KEY (agencia_id) REFERENCES agencias(id) ON DELETE RESTRICT
-- @@
ALTER TABLE mensajes DROP CONSTRAINT mensajes_pkey, ADD PRIMARY KEY (agencia_id, lead_id, id)
-- @@
ALTER TABLE mensajes ADD CONSTRAINT mensajes_lead_fk FOREIGN KEY (agencia_id, lead_id) REFERENCES leads (agencia_id, id) ON DELETE CASCADE
-- @@
ALTER TABLE visitas DROP CONSTRAINT visitas_pkey, DROP CONSTRAINT IF EXISTS visitas_lead_id_key, ADD PRIMARY KEY (agencia_id, hueco_id), ADD CONSTRAINT visitas_agencia_lead_key UNIQUE (agencia_id, lead_id)
-- @@
ALTER TABLE visitas ADD CONSTRAINT visitas_lead_fk FOREIGN KEY (agencia_id, lead_id) REFERENCES leads (agencia_id, id) ON DELETE CASCADE
-- @@
ALTER TABLE notas DROP CONSTRAINT notas_pkey, ADD PRIMARY KEY (agencia_id, id)
-- @@
ALTER TABLE notas ADD CONSTRAINT notas_lead_fk FOREIGN KEY (agencia_id, lead_id) REFERENCES leads (agencia_id, id) ON DELETE CASCADE
-- @@
ALTER TABLE tareas DROP CONSTRAINT tareas_pkey, ADD PRIMARY KEY (agencia_id, id)
-- @@
ALTER TABLE tareas ADD CONSTRAINT tareas_lead_fk FOREIGN KEY (agencia_id, lead_id) REFERENCES leads (agencia_id, id) ON DELETE CASCADE
-- @@
ALTER TABLE actividad DROP CONSTRAINT actividad_pkey, ADD PRIMARY KEY (agencia_id, id)
-- @@
ALTER TABLE actividad ADD CONSTRAINT actividad_lead_fk FOREIGN KEY (agencia_id, lead_id) REFERENCES leads (agencia_id, id) ON DELETE CASCADE
-- @@
ALTER TABLE proyectos DROP CONSTRAINT proyectos_pkey, ADD PRIMARY KEY (agencia_id, id)
-- @@
ALTER TABLE proyectos ADD CONSTRAINT proyectos_lead_fk FOREIGN KEY (agencia_id, lead_id) REFERENCES leads (agencia_id, id) ON DELETE SET NULL (lead_id)
-- @@
ALTER TABLE mensajes_procesados DROP CONSTRAINT mensajes_procesados_pkey, ADD PRIMARY KEY (agencia_id, wamid)
-- @@
ALTER TABLE mensajes_procesados ADD CONSTRAINT mensajes_procesados_agencia_fk FOREIGN KEY (agencia_id) REFERENCES agencias(id) ON DELETE RESTRICT
-- @@
-- ajustes: una fila por agencia. La columna id (siempre 1) queda como legado, sin restricciones.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'public.ajustes'::regclass AND contype = 'c' LOOP
    EXECUTE format('ALTER TABLE ajustes DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$
-- @@
ALTER TABLE ajustes DROP CONSTRAINT ajustes_pkey, ALTER COLUMN id DROP NOT NULL, ALTER COLUMN id SET DEFAULT 1, ADD PRIMARY KEY (agencia_id)
-- @@
ALTER TABLE ajustes ADD CONSTRAINT ajustes_agencia_fk FOREIGN KEY (agencia_id) REFERENCES agencias(id) ON DELETE RESTRICT
-- @@
ALTER TABLE vehiculos DROP CONSTRAINT vehiculos_pkey, DROP CONSTRAINT vehiculos_codigo_key, ADD PRIMARY KEY (agencia_id, id), ADD CONSTRAINT vehiculos_agencia_codigo_key UNIQUE (agencia_id, codigo)
-- @@
ALTER TABLE vehiculos ADD CONSTRAINT vehiculos_agencia_fk FOREIGN KEY (agencia_id) REFERENCES agencias(id) ON DELETE RESTRICT
-- @@
ALTER TABLE vehiculo_eventos DROP CONSTRAINT vehiculo_eventos_pkey, ADD PRIMARY KEY (agencia_id, id)
-- @@
ALTER TABLE vehiculo_eventos ADD CONSTRAINT vehiculo_eventos_vehiculo_fk FOREIGN KEY (agencia_id, vehiculo_id) REFERENCES vehiculos (agencia_id, id) ON DELETE CASCADE
-- @@
ALTER TABLE vehiculo_fotos DROP CONSTRAINT vehiculo_fotos_pkey, ADD PRIMARY KEY (agencia_id, id)
-- @@
ALTER TABLE vehiculo_fotos ADD CONSTRAINT vehiculo_fotos_vehiculo_fk FOREIGN KEY (agencia_id, vehiculo_id) REFERENCES vehiculos (agencia_id, id) ON DELETE CASCADE
-- @@
DROP INDEX IF EXISTS mensajes_por_lead
-- @@
DROP INDEX IF EXISTS mensajes_por_id
-- @@
DROP INDEX IF EXISTS vehiculo_eventos_por_vehiculo
-- @@
DROP INDEX IF EXISTS vehiculo_fotos_por_vehiculo
-- @@
CREATE INDEX mensajes_por_lead ON mensajes (agencia_id, lead_id, orden)
-- @@
CREATE INDEX mensajes_por_id ON mensajes (agencia_id, id) WHERE de = 'agente'
-- @@
CREATE INDEX vehiculos_por_estado ON vehiculos (agencia_id, estado, ingreso DESC)
-- @@
CREATE INDEX vehiculo_eventos_por_vehiculo ON vehiculo_eventos (agencia_id, vehiculo_id, fecha)
-- @@
CREATE INDEX vehiculo_fotos_por_vehiculo ON vehiculo_fotos (agencia_id, vehiculo_id, ts)
