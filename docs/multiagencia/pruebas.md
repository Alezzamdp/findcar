# Pruebas: resultados reales

Todas con PGlite en memoria (`BD_LOCAL=memoria`), sin red, sin credenciales. Ejecutadas con
`pnpm exec vitest run` el 12-12-2026 sobre la rama `agenciapp-multiagencia`.

## Resultado global

| | Antes (rama `agenciapp-autos`) | Ahora |
|---|---|---|
| Archivos | — | 65 (62 pasan, 3 con fallos) |
| Pruebas | 1716 (1709 ✔, 7 ✘) | 1857 (**1851 ✔, 6 ✘**) |
| `tsc --noEmit` (tras `next typegen`) | limpio | limpio |
| `next build` | correcto | correcto |

### Las 6 que fallan (ya fallaban antes; ninguna es de esta fase)

| Prueba | Por qué |
|---|---|
| `claves.test.ts` ×2 («deja el archivo con permisos 600», «quita la línea y la variable») | Comprueban permisos POSIX `0600`; en Windows el sistema devuelve `0666`. |
| `configuracion-servidor.test.ts` ×3 | Simulan un error de escritura de archivo por permisos; en Windows el error no se produce. |
| `copias.test.ts` («nombre por fecha UTC y permisos 0600») | Mismo motivo: modo de archivo `0666` (438 en decimal) en lugar de `0600` (384). |

No se desactivó ni se saltó ninguna prueba. La séptima que fallaba antes (`golden.test.ts › c-agenda`, por pasarse de
los 5 s con la máquina cargada) ahora pasa porque se subió el límite global a 30 s (`vitest.config.ts`: `testTimeout`
30 000 ms, `hookTimeout` 60 000 ms): las pruebas con PGlite tardan más ahora que arrancan con 9 migraciones.

## Pruebas nuevas o ampliadas

| Archivo | Pruebas | Resultado |
|---|---:|---|
| `lib/migraciones.test.ts` | 6 | 6 ✔ |
| `lib/aislamiento-rls.test.ts` (Grupo 2 en SQL puro: `app_crm` + RLS) | 64 | 64 ✔ |
| `lib/capa-datos-multiagencia.test.ts` (Grupo 1 + Grupo 2 con la capa de datos real) | 48 (24 × 2 grupos) | 48 ✔ |
| `lib/respaldo.test.ts` | 19 | 19 ✔ |
| `lib/freno.test.ts` (+1: freno por agencia) | 10 | 10 ✔ |
| `lib/buzon.test.ts` (+3: dos agencias), `lib/proceso.test.ts`, `lib/bd.test.ts` (adaptadas a agencias) | 20 / 21 / 71 | todas ✔ |

## Qué demuestra cada grupo

**Grupo 1 — sin RLS** (`usarRolApp: false`; la conexión es superusuario y se salta RLS). Comprueba que **la propia capa
de datos** filtra por agencia. Con agencias A y B que comparten teléfono, id de lead, hora de visita, id y código de vehículo:

- cada agencia lee solo lo suyo (`leerBd`, `leerLead`, `leerReservas`, `leerVehiculos`);
- notas, tareas y actividad con los mismos ids no se mezclan; marcar una tarea «hecha» en A no cambia la de B;
- cancelar una visita, cerrar un lead o cambiarlo de etapa en A no cambia B; «devolver al asistente» decide la etapa con las
  visitas de **su** agencia;
- las confirmaciones de entrega con el mismo `wamid` solo cambian el mensaje de la agencia que las recibe;
- `guardarAjustes`, configuración, logos y copias de instrucciones están aislados; un vendedor no puede escribirlos;
- `reiniciarBd` exige `reiniciar_datos` (vendedor y administrador fallan) y solo borra la agencia propia;
- borrar un cliente de A con el mismo id que uno de B no toca a B;
- `editarVehiculo` ignora columnas no permitidas (`id`, `codigo`, `agencia_id`, `estado`, nombres de columna con SQL);
- una foto no se asocia a un vehículo de otra agencia ni se lee, ni se borra desde otra agencia;
- el vendedor no recibe costos ni gastos (y se sabe que están **ocultos**); administrador y propietario sí; un vehículo sin costo, visto
  por quien puede, es `null` con `costosVisibles = true`; escribir costos/gastos sin permiso lanza `ErrorPermiso`;
- el asistente (`sistema`) solo ve autos disponibles de su agencia y nunca costos ni patente;
- catálogo y foto públicos: solo autos disponibles de esa agencia, sin patente, chasis, motor, notas ni costos;
- sin membresía activa (o con la de otra agencia, o dada de baja) no hay ámbito;
- 40 operaciones de A y B intercaladas no mezclan agencias; el aviso de cambio de A no llega al oyente de B.

**Grupo 2 — con RLS** (`usarRolApp: true`): las mismas 24 pruebas, cada transacción como `app_crm` con el contexto firmado.
Más `aislamiento-rls.test.ts`, que lanza consultas **sin ningún filtro de agencia a propósito** (`SELECT`, `UPDATE`, `DELETE`
sin `WHERE`, mover filas entre agencias, insertar con la agencia de otro) y comprueba que la base las frena; además contexto
falsificado/caducado/con otra clave, rotación de clave, último propietario, invitaciones, WhatsApp, auditoría y el catálogo
de la base (RLS forzado en todas las tablas con `agencia_id`).

### Pruebas de mutación (la suite detecta que falla lo que debe fallar)

- En `aislamiento-rls.test.ts` hay una prueba que desactiva RLS y comprueba que las pruebas de lectura cruzada **se rompen**.
- Se quitó a mano el filtro `agencia_id` del `DELETE` de `borrarLead`: el **Grupo 1 falló**
  (`reiniciar los datos de A … no toca a B`) y el Grupo 2 siguió pasando, porque RLS lo frenó. Se restauró y volvió a 48/48.

## Límites de estas pruebas

- Solo PGlite. Nada de lo que depende de Supabase está verificado (pooler, roles reales, JWT, Data API, extensiones): ver
  [verificado-y-pendiente.md](verificado-y-pendiente.md).
- No hay prueba de extremo a extremo con el navegador ni con el webhook real de Meta de dos números: el webhook se
  prueba por su lógica (`resolverAgenciaDeWebhook`), no con tráfico de Meta.
- El buzón se prueba con la base de datos simulada (`buzon.test.ts`): demuestra que dos agencias con el mismo
  teléfono no comparten hilos, lotes, cancelaciones ni reinicios, pero no el recorrido completo por el webhook.
