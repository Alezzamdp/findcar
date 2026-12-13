# Arquitectura

## Stack
Next.js 16 (App Router, Turbopack) · React 19 · TypeScript · Tailwind v4 · pnpm · Vitest.
Datos: PostgreSQL. En local/demo/pruebas **PGlite** (Postgres en memoria o en disco, `BD_LOCAL`); para servidor, Postgres
(Supabase preparado, **no verificado contra una instancia real**). IA: Vercel AI SDK con el proveedor de Anthropic.

## Capas
| Capa | Dónde | Notas |
|---|---|---|
| Interfaz | `app/` (páginas), `cliente/` (componentes de cliente) | El panel es una sola página con vistas: Hoy, Clientes, Agenda, Stock, Ajustes. Fuera del panel: `/cuenta/*` (equipo, datos de agencia, uso de IA), `/plataforma`, `/entrar`, `/invitacion`, `/catalogo` |
| API HTTP | `app/api/**/route.ts` | ~60 rutas. La agencia sale **siempre de la sesión**, nunca del cuerpo |
| Reglas de negocio | `lib/*.ts` | Puras y testeadas: agenda, financiación, spam, vocabulario, informes, publicaciones… |
| Datos | `lib/bd.ts`, `lib/saas.ts`, `lib/publicaciones-bd.ts` | Cada función abre **una** transacción con rol y contexto firmados |
| Migraciones | `migraciones/NNNN_*.sql` | Se aplican una vez y en orden (`lib/migraciones.ts`) |
| Asistente | `lib/asistente.ts`, `lib/agente.ts`, `agente.md`/`perfiles/` | El prompt define el tono; los límites los pone el código |

## Flujo de una petición (modo SaaS)
cookie de sesión firmada (HMAC, 12 h, revocable en servidor) → `ambitoDeLaPeticion()` carga usuario, agencia y permisos
(`cargarAmbito`) → la función de `lib/` abre una transacción → `set_config('role','app_crm')` y `app.ctx` firmado →
RLS filtra por `agencia_id` y permiso → respuesta.

## Multiagencia
- `agencia_id` en todas las tablas de negocio; claves primarias y foráneas **compuestas** `(agencia_id, id)`.
- Roles de base de datos: dueño (migraciones, se salta RLS) y `app_crm` (sin DDL, sin BYPASSRLS, sin acceso a `private`).
- Detalle completo: `docs/multiagencia/arquitectura.md`.

## Modos de ejecución
- **Local de una agencia** (herencia del CRM original): una agencia, panel con contraseña opcional, datos en `datos/`.
- **SaaS** (`AUTH_MODO=saas`): usuarios, membresías, invitaciones, plataforma. Proveedor local (demo) o Supabase (preparado).

## Estado global compartido (limitación conocida)
`agente.md`, claves de Meta, copias, modo prueba y túnel siguen siendo **de una instalación**, no de cada agencia.
Es el principal bloqueo para operar con varias agencias reales. Ver [ROADMAP.md](ROADMAP.md).
