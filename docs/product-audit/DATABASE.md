# Base de datos

Motor: PostgreSQL (PGlite en local/demo/pruebas). 13 migraciones en `migraciones/`, sin destructivas.
Las sentencias se separan con líneas `-- @@`.

| Migración | Contenido |
|---|---|
| 0001 | Esquema base heredado (leads, mensajes, visitas, notas, tareas, vehículos…) |
| 0002 | Multiagencia: `agencias`, `usuarios`, `membresias`, `rol_permisos`, `membresia_permisos`, `invitaciones`, rol `app_crm`, esquema `private` |
| 0003–0004 | `agencia_id` en todas las tablas, relleno y **claves compuestas** |
| 0005 | Contexto firmado y funciones de apoyo (`private.app_agencia()`, `app_puede()`) |
| 0006 | Costos y gastos en tablas propias (`vehiculo_costos`, `vehiculo_gastos`) |
| 0007 | RLS y permisos por tabla, privilegios mínimos |
| 0008 | Auditoría |
| 0009 | Ajustes solo con permiso |
| 0010 | Usuarios, plataforma, IA (`uso_ia`, `agencia_limites_ia`, `precios_modelo_ia`) |
| 0011 | Limpieza de costos antiguos |
| 0012 | `usuarios.sesiones_desde`: sesiones revocables |
| 0013 | Publicaciones y campañas (`publicidad_reglas`, `publicaciones`, `campanias`, `publicidad_operaciones`) |

## Entidades principales
- **agencias** 1—N **membresias** N—1 **usuarios**; cada membresía tiene un rol y permisos propios opcionales.
- **vehiculos** (PK `agencia_id, id`) 1—N **vehiculo_eventos**, **vehiculo_fotos**, **vehiculo_costos**, **vehiculo_gastos**.
- **leads** (cliente/consulta) 1—N **mensajes**, **notas**, **tareas**, **visitas**.
- **publicaciones**/**campanias** cuelgan de un vehículo de la misma agencia (FK compuesta).

## Aislamiento
- RLS habilitada y **forzada** en todas las tablas de `public`; política restrictiva `agencia_id = private.app_agencia()`.
- Permisos por tabla: p. ej. costos exigen `ver_costos`/`editar_costos`; el contexto «sistema» (webhook, asistente) nunca los tiene.
- `app_crm` no tiene acceso a `private` ni a columnas de costo de `vehiculos`.
- Pruebas: `lib/aislamiento-rls.test.ts`, `lib/bd.test.ts`, `lib/capa-datos-multiagencia.test.ts`, `lib/publicaciones-bd.test.ts`.

## Límites
Verificado en PGlite. **No** verificado contra Supabase real (ver `docs/multiagencia/verificado-y-pendiente.md`).
