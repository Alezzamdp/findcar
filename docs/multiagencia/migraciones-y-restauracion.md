# Migraciones, vuelta atrás y restauración

## Cómo funcionan las migraciones

- Archivos `migraciones/NNNN_nombre.sql`. Las sentencias se separan con una línea `-- @@`.
- `lib/migraciones.ts` (`migrar(bd)`) se ejecuta al abrir la base de datos: toma un `pg_advisory_lock`, aplica en orden
  las pendientes, **cada una en su transacción**, y anota `version`, `nombre`, `suma` (SHA-256 del texto con saltos
  de línea normalizados) y `aplicada_en` en `schema_migraciones`.
- Una migración ya aplicada **no se repite**. Si su archivo cambió (otra `suma`), el arranque falla con
  «ya estaba aplicada pero el archivo cambió»: no se edita una migración aplicada, se añade otra.
- Si una sentencia falla, **se deshace la migración entera**.
- Todas son aditivas (`CREATE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, relleno con verificación de que no queda
  ningún `NULL`). Ninguna borra datos ni columnas.

| # | Qué hace |
|---|---|
| 0001 | Esquema heredado, idempotente |
| 0002 | Esquema `private`, rol `app_crm`, tablas de agencias, usuarios, membresías, permisos, invitaciones, conexiones, auditoría, uso de IA |
| 0003 | `agencia_id` en las 12 tablas; crea la «agencia principal» solo si hay datos heredados; rellena y comprueba |
| 0004 | Claves primarias y foráneas compuestas |
| 0005 | Contexto firmado, funciones de permisos, alta de agencias, número de WhatsApp, invitaciones, catálogo público |
| 0006 | `vehiculo_costos` y `vehiculo_gastos` (copia de `costo` y `monto`, con verificación de conteo y suma) |
| 0007 | RLS, políticas y permisos de columna |
| 0008 | Auditoría con lista blanca de columnas |
| 0009 | `ajustes` solo editable con «configurar» |

## Ejecutar sobre una copia (nunca sobre `datos/`)

La primera vez que esta rama abre una base heredada, **la migra**. Por eso:

1. Con el CRM **cerrado**, copiar `datos/` a otra carpeta de otro disco (por ejemplo `<carpeta de respaldos>\datos-AAAAMMDD-HHMMSS`).
2. Arrancar la rama con `BD_LOCAL` apuntando a **la copia**, no a `datos/`.
3. Comprobar el resultado con `node scripts/spikes/contar-respaldo.mjs <carpeta-copia>` (cuenta filas; se niega a abrir `datos/`).
4. Solo cuando todo esté revisado, decidir si se migra la base real.

Respaldo ya hecho antes de empezar: `<carpeta de respaldo>` (leads 20, mensajes 115, visitas 8, notas 2,
tareas 2, actividad 71, vehículos 5, eventos 5, fotos 9). La carpeta `datos/` original **no se tocó** en ningún momento.

## Volver al estado anterior

- Código: `git switch agenciapp-autos` (la rama anterior no se modificó) o `git switch main`.
- Datos: no se migró ninguna base real. Si una copia de prueba se migró y se quiere volver, se borra la copia y se
  vuelve a copiar `datos/` o el respaldo `datos-20261212-223658`.
- Si se migró una base real por error: cerrar el CRM, restaurar la carpeta desde el respaldo y volver a la rama anterior.
  Las migraciones no tienen «bajada» a propósito (no borran nada, así que la rama anterior las ignora: añaden columnas y
  tablas, pero **cambian las claves primarias**, por lo que la rama anterior **no** funciona sobre una base ya migrada;
  hay que restaurar la copia).

## Respaldo y restauración de una agencia (`lib/respaldo.ts`)

- `exportarAgencia()` (permiso `configurar`) → objeto con las 14 tablas, lista de archivos (fotos y logos) con SHA-256,
  y SHA-256 de todo el contenido. Los costos y gastos solo van con `ver_costos`/`ver_gastos`, y el respaldo dice
  `"incluidos"` u `"omitidos"`.
- `escribirRespaldo(ruta, r)` escribe el JSON (permisos 0600) y `ruta.sha256`; `leerRespaldo(ruta)` rechaza un archivo alterado.
- `importarAgencia(r)` (permiso `reiniciar_datos`, solo propietario): valida **todo** antes de escribir (formato, columnas
  conocidas, claves repetidas, referencias, hashes de fotos y logos, versión de migración), exige que la agencia
  de destino esté vacía y escribe en una transacción (todo o nada). Nunca acepta `agencia_id` del archivo.
- Los usuarios no viajan; `creado_por` y `actualizado_por` se descartan.
- Probado: copia idéntica (mismo hash) en otra agencia y **en una base nueva desde cero**.
- No hay botón ni ruta HTTP para esto todavía: se usa desde código o scripts.

## Paso futuro de PGlite a Supabase (NO ejecutado)

1. Crear un proyecto Supabase **nuevo** y hacer los spikes S1–S5 y S7 (ver [verificado-y-pendiente.md](verificado-y-pendiente.md)).
2. Definir `SUPABASE_DB_URL` (en el entorno, nunca en un archivo del repositorio) y `CTX_SECRETO` (≥ 32 caracteres).
3. Dejar que la primera conexión aplique las migraciones (base vacía → no crea agencias).
4. Con el CRM local **cerrado**, exportar cada agencia de la copia de `datos/` y `importarAgencia` en su agencia de destino
   (creada por la plataforma con `private.crear_agencia`). Comparar `sha256` del respaldo exportado desde Supabase con
   el original: tiene que coincidir.
5. No borrar nada de PGlite hasta haber operado un tiempo con Supabase.
