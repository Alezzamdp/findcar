# Cambios

## Ciclo 1
- `lib/publicaciones.ts`: textos desde la ficha, faltantes, límites de gasto, idempotencia, validación de video.
- `lib/conectores-publicidad.ts`: conectores simulados de Mercado Libre y Meta (idempotentes, marcados como simulados).
- `lib/publicaciones.test.ts`: 12 pruebas.

## Ciclo 2
- `migraciones/0013_publicaciones_y_campanias.sql`: `publicidad_reglas`, `publicaciones`, `campanias`, `publicidad_operaciones` (RLS forzada, aislamiento restrictivo por agencia; ver/preparar = `operar`, fijar límites = `configurar`; el historial solo admite INSERT).
- `lib/publicaciones-bd.ts`: vista previa, publicar (simulado), crear campaña (valida límites en el servidor), pausar, cerrar, reglas; idempotente por clave.
- `app/api/publicaciones/route.ts`: GET panel; POST vista-previa | publicar-ml | campania | pausar | cerrar | reglas.
- `lib/publicaciones-bd.test.ts`: 8 pruebas (aislamiento entre agencias, permisos por rol, límites, idempotencia, historial).
