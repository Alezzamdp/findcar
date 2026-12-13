# Arquitectura multiagencia

## Esquema

- Tablas en `public`; funciones auxiliares y `SECURITY DEFINER` en el esquema `private`; consultas públicas en `publico`.
  (Un esquema `crm` aparte quedó **diferido**: mover tablas no aporta aislamiento y complica las migraciones.)
- Tablas nuevas: `agencias`, `usuarios`, `plataforma_admins`, `membresias`, `rol_permisos`, `membresia_permisos`,
  `invitaciones`, `agencia_conexiones`, `auditoria`, `uso_ia`, `vehiculo_costos`, `vehiculo_gastos`,
  `schema_migraciones`, `private.ctx_claves`.
- `agencia_id` en las 12 tablas existentes. Claves primarias y foráneas **compuestas** con `agencia_id`: el mismo teléfono,
  el mismo hueco de visita o el mismo id de vehículo pueden existir en dos agencias; una nota, foto o evento solo
  puede colgar de un padre de su propia agencia (la base lo impone, no la aplicación).
- Un cliente por agencia es único por `(agencia_id, id)`; una visita por `(agencia_id, hueco_id)`; un vehículo por
  `(agencia_id, id)` y `(agencia_id, codigo)`.

## Roles de base de datos

| Rol | Uso |
|---|---|
| `postgres` (dueño) | Migraciones y tareas de administración. Superusuario: **se salta RLS**. |
| `app_crm` | Ejecución normal. `NOLOGIN` en la migración, `NOBYPASSRLS`, sin DDL, sin acceso a `private`. La app pasa a este rol **dentro de cada transacción** (`set_config('role','app_crm',true)`). |

> En producción el rol de ejecución debería ser el rol **de login** de la conexión, no un `SET ROLE`: con `SET ROLE`
> sobre una conexión privilegiada, un `RESET ROLE` lo deshace. Hay una prueba que documenta ese límite. Cambiarlo es
> el spike S1.

## Contexto de agencia

Cada función exportada de `lib/bd.ts` abre **una** transacción y escribe `app.ctx = JSON|HMAC-SHA256(clave)` con
`set_config(..., is_local=true)`. La base lo valida en **cada** sentencia (`private.ctx()`): firma, caducidad (30 s),
y vuelve a comprobar que el usuario, su membresía y la agencia siguen activos. Sin contexto válido, las políticas
no devuelven ninguna fila (falla cerrado).

Vías (`via`): `identidad` (solo ver sus agencias), `usuario`, `sistema` (webhook y asistente: nunca ve costos),
`resolucion` (resolver número de WhatsApp y catálogo público), `plataforma`.

**Lo que el HMAC no resuelve:** si alguien compromete la aplicación o conoce la clave (`CTX_SECRETO`), puede firmar
el contexto que quiera. Tampoco frena una inyección SQL que ejecute dentro de la transacción con el contexto ya
puesto (RLS la limita a esa agencia y a esos permisos, pero no la evita). Es una defensa en profundidad, no un perímetro.

## Políticas

En las 12 tablas con `agencia_id`: `ENABLE` + `FORCE ROW LEVEL SECURITY`; una política **restrictiva**
`agencia_id = private.app_agencia()` y otra permisiva por vía y permiso. No hay políticas genéricas «público».
`ajustes` solo se escribe con el permiso `configurar` (migración 0009).

## Permisos

| Permiso | Propietario | Administrador | Vendedor | Sistema |
|---|:-:|:-:|:-:|:-:|
| operar (leads, visitas, vehículos, fotos…) | ✔ | ✔ | ✔ | ✔ |
| ver_costos / editar_costos | ✔ | ✔ | ✘ | ✘ |
| ver_gastos / editar_gastos | ✔ | ✔ | ✘ | ✘ |
| configurar | ✔ | ✔ | ✘ | ✘ |
| gestionar_usuarios | ✔ | ✔ (no propietarios) | ✘ | ✘ |
| gestionar_propietarios, reiniciar_datos, gestionar_conexiones, ver_auditoria | ✔ | ✘ | ✘ | ✘ |

`membresia_permisos` permite excepciones por usuario (solo las concede el propietario, nunca a sí mismo).
Plataforma es otra identidad (`plataforma_admins`), separada de la administración de una agencia.

Reglas de base de datos: nadie se sube el rol a sí mismo; un administrador no crea ni toca propietarios; un trigger
(`impedir_sin_propietario`) impide desactivar o borrar al **último propietario**, incluso con una conexión privilegiada.

## Costos

- `vehiculos.costo` y `vehiculo_eventos.monto` (columnas heredadas) **ya no se leen ni escriben**: `app_crm` no tiene
  permiso de columna sobre ellas, así que un `SELECT *` falla en voz alta en vez de filtrar un dato.
  Siguen en la tabla (no se borran datos): una migración posterior las eliminará cuando se verifique.
- `vehiculo_costos` (costo de adquisición, precio de venta real) y `vehiculo_gastos` (reacondicionamiento y otros;
  los antiguos `monto` se copiaron como tipo `otro`) se leen y escriben solo con `ver_/editar_costos` y `ver_/editar_gastos`.
- Margen estimado = precio − costo − gastos; margen real = precio de venta real − costo − gastos.
- **«Sin permiso» ≠ «sin dato»:** `leerVehiculos()` devuelve `costosVisibles`/`gastosVisibles`; con `false`, `costo`,
  `gastos` y `monto` vienen `null` *porque están ocultos*. Las estadísticas devuelven `null` en capital, margen y
  «sin costo» y el panel muestra «Sin acceso» en lugar de ceros. Escribir sin permiso lanza `ErrorPermiso` (403 en la
  API): nunca se ignora en silencio.
- El vendedor y el asistente no reciben costos en ninguna respuesta de la API.

## Aplicación

- `lib/agencia-actual.ts`: `Ambito` (agencia, usuario, rol, permisos) en `AsyncLocalStorage`; `exigir`/`puede`.
- `lib/bd.ts`: cada función usa `enAgencia(...)`; consultas con `agencia_id` explícito (la RLS es la segunda barrera,
  no la primera). `editarVehiculo` tiene lista blanca de columnas. `reiniciarBd` exige `reiniciar_datos`.
- Webhook: resuelve la agencia por `phone_number_id` **solo si la plataforma verificó ese número**; con una única
  agencia y ningún número verificado cae a la agencia local (compatibilidad); en cualquier otro caso se ignora.
  El asistente trabaja como `sistema` de esa agencia.
- Estado en memoria **por agencia**: `lib/eventos.ts` (avisos, «escribiendo»), `lib/buzon.ts` (hilos, colas, reinicios),
  `lib/freno.ts` (teléfono y tope diario; la IP sigue siendo global). Se usa `globalThis` para compartir entre rutas
  de Next, pero siempre con clave de agencia.
- Catálogo y foto públicos: `publico.catalogo(slug)` y `publico.foto(slug, id)`, solo autos disponibles de agencias
  activas y solo columnas publicables. Las fotos del panel van por `/api/vehiculos/foto-interna/…` (con sesión).
