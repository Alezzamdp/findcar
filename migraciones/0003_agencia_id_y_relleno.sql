-- 0003 · Agrega agencia_id (todavía opcional) a las 12 tablas del negocio y asigna los datos
-- existentes a la «agencia principal». Si la base no tiene datos, no crea ninguna agencia.
-- No borra ni modifica ninguna fila existente salvo para rellenar agencia_id.

ALTER TABLE leads ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE mensajes ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE visitas ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE notas ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE tareas ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE actividad ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE proyectos ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE mensajes_procesados ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE ajustes ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE vehiculos ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE vehiculo_eventos ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
ALTER TABLE vehiculo_fotos ADD COLUMN IF NOT EXISTS agencia_id uuid
-- @@
DO $$
DECLARE
  hay_datos boolean;
  principal uuid;
  t text;
  sin_asignar bigint;
BEGIN
  hay_datos := EXISTS (SELECT 1 FROM leads) OR EXISTS (SELECT 1 FROM vehiculos) OR EXISTS (SELECT 1 FROM ajustes)
            OR EXISTS (SELECT 1 FROM mensajes_procesados) OR EXISTS (SELECT 1 FROM proyectos);
  SELECT id INTO principal FROM agencias ORDER BY creada_en, id LIMIT 1;
  IF principal IS NULL AND hay_datos THEN
    INSERT INTO agencias (slug, nombre) VALUES ('principal', 'Agencia principal') RETURNING id INTO principal;
    INSERT INTO agencia_conexiones (agencia_id) VALUES (principal);
  END IF;
  IF principal IS NOT NULL THEN
    FOREACH t IN ARRAY ARRAY['leads','mensajes','visitas','notas','tareas','actividad','proyectos',
        'mensajes_procesados','ajustes','vehiculos','vehiculo_eventos','vehiculo_fotos'] LOOP
      EXECUTE format('UPDATE %I SET agencia_id = $1 WHERE agencia_id IS NULL', t) USING principal;
    END LOOP;
  END IF;
  -- Validación posterior: ninguna fila puede quedar sin agencia.
  FOREACH t IN ARRAY ARRAY['leads','mensajes','visitas','notas','tareas','actividad','proyectos',
      'mensajes_procesados','ajustes','vehiculos','vehiculo_eventos','vehiculo_fotos'] LOOP
    EXECUTE format('SELECT count(*) FROM %I WHERE agencia_id IS NULL', t) INTO sin_asignar;
    IF sin_asignar > 0 THEN
      RAISE EXCEPTION 'La tabla % tiene % filas sin agencia: se cancela la migración', t, sin_asignar;
    END IF;
  END LOOP;
END $$
