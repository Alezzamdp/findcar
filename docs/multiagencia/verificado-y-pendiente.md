# Qué está verificado y qué no

## Verificado en PGlite 0.5.10 (PostgreSQL 18.6, en memoria)

Probado con pruebas automáticas (ver [pruebas.md](pruebas.md)):

- Migraciones desde cero y repetibles; checksum; reversión de una migración que falla; migración de datos heredados de
  una sola agencia sin perder filas.
- Claves compuestas y claves foráneas compuestas (`ON DELETE SET NULL (col)` incluido).
- RLS con `FORCE`, política restrictiva + permisivas, rol `app_crm` sin `BYPASSRLS`, permisos de columna.
- Contexto firmado: firma falsa, alterada, caducada, con otra clave; rotación de clave; 40 transacciones intercaladas
  sin mezclar agencias; ni el rol ni el contexto se filtran a la conexión después de una transacción (ni fallida).
- Funciones `SECURITY DEFINER` con `search_path` vacío y sin `EXECUTE` para `PUBLIC`.
- Último propietario protegido por trigger, también contra una conexión privilegiada.
- `pgcrypto` (HMAC-SHA256) cargado como extensión de PGlite.

## NO verificado (necesita un proyecto Supabase real)

Nada de lo siguiente se probó. No se ha usado ninguna credencial ni ninguna base real.

| Spike | Pregunta | Cómo comprobarlo (sin tocar producción) |
|---|---|---|
| **S1** | ¿Se puede crear un rol de login propio (`app_crm`, `NOBYPASSRLS`) y conectarse con él por el pooler? | Proyecto Supabase **nuevo y vacío**. Crear el rol con contraseña desde el SQL editor, conectar por `:5432` y por `:6543` y ejecutar `lib/aislamiento-rls.test.ts` apuntado a esa URL. Hoy el rol es `NOLOGIN` y se usa con `SET ROLE`. |
| **S2** | ¿`set_config(..., true)` y `SET ROLE` se mantienen dentro de una transacción con el pooler en modo transacción (`:6543`)? | Misma base: transacción con `set_config` + 2 consultas; comprobar que no se pierde ni se filtra a otra sesión (prueba de 40 transacciones concurrentes). |
| **S3** | ¿Los triggers `SECURITY DEFINER` (auditoría, último propietario) corren con el dueño esperado y con `FORCE RLS`? | Ejecutar las pruebas de auditoría y de último propietario contra Supabase. |
| **S4** | ¿`pgcrypto`/`hmac` está disponible y en qué esquema (`extensions`)? ¿Coste por llamada? | `SELECT extensions.hmac('x','k','sha256')`; medir 10 000 llamadas. La migración 0005 detecta el esquema, pero no se ejecutó allí. |
| **S5** | ¿Los esquemas `private` y `publico` quedan fuera de la Data API de Supabase (PostgREST)? ¿Está desactivada la Data API para las tablas de `public`? | Ajustes → API: «Exposed schemas». Con la clave anónima, intentar leer `/rest/v1/leads` y comprobar que no responde. **Si las tablas de `public` están expuestas, cualquiera con la clave anónima puede intentarlas; las políticas lo frenan pero la superficie sobra.** |
| **S7** | Versión de PostgreSQL de Supabase frente a la de PGlite (18.6). | `SELECT version()`; las migraciones usan solo SQL estándar, pero no se ha corrido en otra versión. |
| **S8** | Verificación del JWT de Supabase Auth y alta de `usuarios.auth_id`. | No se implementó el login por usuario; requiere proyecto de Supabase Auth y claves, que no se piden en el chat. |
| **S9** | Camino de datos PGlite → Postgres/Supabase con el exportador/importador. | Ver [migraciones-y-restauracion.md](migraciones-y-restauracion.md#paso-futuro-de-pglite-a-supabase-no-ejecutado). |
| (S6) | Capacidades de PGlite: hecho (`scripts/spikes/s6-pglite.mjs`). | — |

## Riesgos pendientes (por orden de importancia)

1. **No hay login por usuario.** La contraseña única del panel entra como el propietario interno de la agencia local.
   Con dos agencias reales, **el panel solo sirve a la agencia local** hasta que se implemente el login (S8). Las
   pruebas de aislamiento demuestran la base y la capa de datos, no una puerta de entrada multiagencia.
2. **`SET ROLE` frente a rol de login** (S1): en PGlite el rol se activa por transacción; contra un Postgres real el
   mismo código solo es seguro si el rol de la conexión **no** es privilegiado.
3. **Clave de contexto:** en modo Supabase `CTX_SECRETO` (≥ 32 caracteres) es obligatoria; en local se genera una al
   azar por proceso. No está en ningún archivo ni en el repositorio.
4. **Columnas heredadas `vehiculos.costo` y `vehiculo_eventos.monto`** siguen existiendo con datos (sin acceso para
   `app_crm`). Quien tenga la conexión privilegiada las ve. Falta la migración de limpieza, que **no** se hizo para no
   borrar datos.
5. **`uso_ia`** existe pero nada la rellena ni aplica límites. No hay rate limiting general.
6. **Fotos en la base de datos** (base64): el exportador las incluye con hash, pero el tamaño crece con el stock. Falta
   decidir almacenamiento de objetos.
7. **Cabeceras de seguridad** y `ANIO_MAX = 2026` (`lib/financiacion.ts`): pendientes, ajenos a esta fase.
