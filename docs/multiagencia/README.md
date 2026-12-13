# AgenciApp multiagencia: qué hay, qué se probó y qué falta

Rama: `agenciapp-multiagencia` (base: `agenciapp-autos`, commit `ae6d605`). Nada de esto está desplegado ni conectado a
ninguna base de datos real: todo se probó en PGlite (PostgreSQL 18.6 en memoria).

| Documento | Para qué |
|---|---|
| [arquitectura.md](arquitectura.md) | Cómo está hecho: esquema, roles, RLS, contexto firmado, costos, eventos |
| [verificado-y-pendiente.md](verificado-y-pendiente.md) | Qué está probado en PGlite, qué NO, y los spikes de Supabase (S1–S5, S7–S9) |
| [migraciones-y-restauracion.md](migraciones-y-restauracion.md) | Cómo se aplican las migraciones, cómo volver atrás, respaldo/restauración y paso futuro a Supabase |
| [pruebas.md](pruebas.md) | Resultados reales de las pruebas, por archivo |

## Resumen honesto

- **Hecho y probado (PGlite):** migraciones versionadas e idempotentes; esquema multiagencia con claves compuestas;
  RLS con `FORCE` y rol `app_crm` sin `BYPASSRLS`; contexto firmado con HMAC por transacción; permisos por rol
  (propietario, administrador, vendedor, plataforma); costos en tablas aparte con permisos de columna; auditoría;
  capa de datos (`lib/bd.ts`) reescrita con filtro de agencia explícito en cada consulta; eventos, buzón y freno
  por agencia; exportar/importar/restaurar con hashes.
- **Compatibilidad:** mientras exista una sola agencia el CRM funciona como antes (el panel entra como el
  propietario interno `panel@local.invalid` de la «agencia principal»). La contraseña única del panel sigue siendo
  la única puerta: **todavía no hay login por usuario**.
- **No hecho:** login con Supabase Auth, alta de usuarios/invitaciones desde la interfaz, panel de plataforma, límites
  de uso de IA (la tabla `uso_ia` existe pero nada la escribe), rate limiting general, migración a Supabase.
- **No verificado nunca (necesita Supabase real):** ver [verificado-y-pendiente.md](verificado-y-pendiente.md).

## Cómo volver al estado anterior

Ver [migraciones-y-restauracion.md](migraciones-y-restauracion.md#volver-al-estado-anterior). Resumen: la carpeta `datos/`
original no se tocó; hay una copia en `<carpeta de respaldo>`; la rama anterior sigue intacta
(`git switch agenciapp-autos`).
