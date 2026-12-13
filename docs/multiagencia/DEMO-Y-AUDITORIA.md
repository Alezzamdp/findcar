# FINDCAR · demostración, pruebas y guía de auditoría del modo SaaS

FINDCAR es el nombre comercial; «AgenciApp» queda solo como nombre histórico del desarrollo (carpeta, repo y código interno).

## Iniciar la demo (local, datos en memoria)

```
node scripts/demo-saas.mjs            # http://127.0.0.1:8300 (next dev)
node scripts/probar-saas.mjs          # con la demo en marcha: 29 pruebas HTTP de aislamiento, roles, sesión y cabeceras
```

**Reiniciar los datos ficticios:** parar el proceso y volver a ejecutar `node scripts/demo-saas.mjs`. La base está en memoria (`BD_LOCAL=memoria`), así que cada arranque vuelve al estado inicial y no toca ninguna base real. El script no usa `SUPABASE_DB_URL` (la borra del entorno).

Al arrancar, el script crea por la propia API: la configuración de agencia de autos de Demo Autos, 10 vehículos con foto, costo de compra, gastos de preparación, documentación y ventas, y 4 vehículos para la segunda agencia. Las fotos salen de `.pruebas-tmp/fotos-demo/` (carpeta fuera de Git, con `CREDITOS.txt` de autor y licencia, Wikimedia Commons); sin ellas la demo arranca igual, sin fotos.

## Usuarios de demostración

Contraseña de todos: se genera al azar en cada arranque y se imprime en la consola (o se fija con `DEMO_CLAVE`). Solo vale en local: el sembrado exige `SAAS_DEMO=1`, `AUTH_PROVEEDOR=local` y una base local, y nunca corre contra Supabase. Una cuenta propia opcional se carga desde `.pruebas-tmp/demo-admin.env` (`DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_CLAVE`; archivo ignorado por Git).

| Usuario | Agencia y rol | Qué probar |
|---|---|---|
| plataforma@demo.test | Administración de la plataforma | `/plataforma`: agencias, suspender/reactivar, límites de IA, precios |
| dueno@demo.test | Demo Autos · propietario | Panel completo, equipo, invitaciones, costos |
| admin@demo.test | Demo Autos · administrador | Equipo sin poder tocar propietarios |
| vendedor@demo.test | Demo Autos · vendedor | Sin equipo, sin IA, sin costos (403) |
| sur@demo.test | Sur Automotores (demo) · propietario | Otra agencia: no ve nada de Demo Autos |
| vendedor-sur@demo.test | Sur Automotores (demo) · vendedor | Rol limitado en la otra agencia |

Cada cuenta pertenece a una sola agencia: entra directo a `/panel`. Los datos ficticios están marcados («Ejemplo» en clientes y conversaciones; «VEHÍCULO DE DEMOSTRACIÓN» en las notas de cada auto). Los clientes de ejemplo comparten ids entre agencias (mismo teléfono sintético); cada agencia tiene su copia.

Invitaciones y recuperación de contraseña: no hay correo configurado; el enlace se muestra en pantalla (`AUTH_MOSTRAR_ENLACES=1`).

## Funciones disponibles (verificadas en la demo)

Ingreso y cierre de sesión (el cierre invalida la sesión en el servidor), panel Hoy, Clientes (tablero por estado), Agenda de visitas, Stock con fotos, ficha histórica (ingreso, service, reparaciones, documentación, venta), costos y gastos con permiso, equipo e invitaciones, uso de IA por agencia, plataforma, web pública del asistente en `/` y botón «Pedir los dos» informes (dominio y multas).

## Funciones incompletas o pendientes

- **Informes de dominio y multas:** el proveedor es de demostración (datos de ejemplo). Falta elegir proveedor comercial y credenciales; no existe API pública oficial. El cobro del informe no está implementado.
- **WhatsApp:** el pipeline y los mensajes de ejemplo existen, pero no hay número conectado (requiere credenciales de Meta o el modo prueba por QR).
- **Catálogo público y formulario web** (`/catalogo`, formulario de consultas): no operan en modo SaaS porque la agencia pública no se resuelve sin sesión.
- **Registro libre de agencias:** hoy se entra por invitación o desde la plataforma.
- **Estadísticas e informes agregados:** el panel muestra indicadores de Hoy y los de uso de IA; no hay un módulo de estadísticas comerciales completo.
- **Correo saliente:** no existe (invitaciones y recuperación se ven en pantalla).

## Qué NO está verificado
- Supabase real (Auth, RLS con rol de login real, spikes S1–S5 y S7–S9): no se ejecutaron. El adaptador solo se probó con respuestas simuladas.
- Despliegue en Vercel: no realizado.
- Accesibilidad (lector de pantalla, contraste de todas las pantallas), rendimiento medido (Lighthouse/bundle) y E2E en navegador: no se hicieron de forma sistemática.

## Puntos a auditar
- `migraciones/0010`, `0011`, `0012`: funciones `SECURITY DEFINER` en `private`, grants por columna, trigger del último propietario, `usuarios.sesiones_desde`.
- `lib/acceso.ts` (`decidirSaas`): CSRF por Origin/Host, rutas públicas.
- `lib/sesion-saas.ts`: cookie firmada con fecha de emisión; el servidor la invalida al cerrar sesión o cambiar la contraseña, y revalida membresía en cada petición.
- `lib/jwt-supabase.ts`: algoritmo decidido por la clave configurada, no por la cabecera.
- `next.config.ts`: cabeceras de seguridad (nosniff, X-Frame-Options, Referrer-Policy, Permissions-Policy, HSTS, CSP de encuadre/base/formularios).
- Estado global que sigue compartido entre agencias en modo SaaS: `agente.md`, claves/Meta, copias, modo prueba, túnel. **No usar `/panel` con agencias reales hasta aislarlo.**
- Límite de intentos de acceso: en memoria del proceso.
- Enlaces de invitación: se arman con `APP_URL_PUBLICA` o con el Host de la petición.

## Requisitos para una puesta en producción
1. Proyecto Supabase propio: aplicar las migraciones 0001–0012, verificar RLS con el rol de login real y ejecutar los spikes pendientes.
2. Separar por agencia el estado global (instrucciones del asistente, claves de Meta, copias).
3. Límite de intentos de acceso en un almacén compartido (base de datos) si hay más de una instancia.
4. Proveedor de correo para invitaciones y recuperación; desactivar `AUTH_MOSTRAR_ENLACES`.
5. Variables: `AUTH_MODO=saas`, `AUTH_PROVEEDOR=supabase`, `SESION_SECRETO` y `CTX_SECRETO` (≥32 caracteres), `APP_URL_PUBLICA`; nunca `SAAS_DEMO` ni `AUTH_COOKIE_INSEGURA`.
6. Proveedor real de informes y de cobro, con credenciales cargadas desde la configuración, no desde el repositorio.
7. Dominio con HTTPS, y revisión de accesibilidad y rendimiento antes de abrirlo a clientes.

## Resultado de las pruebas (13/12/2026)
- `vitest`: 1925 pasan, 6 fallan. Los 6 son los históricos de Windows por modos de archivo: `claves.test.ts` ×2, `configuracion-servidor.test.ts` ×3, `copias.test.ts` ×1 (esperan permisos POSIX 0600 que NTFS no aplica; no son del código SaaS).
- `tsc --noEmit`: sin errores. `next build`: correcto.
- `scripts/probar-saas.mjs`: 31 de 31 contra la demo en marcha.
- `pnpm audit --prod`: sin vulnerabilidades conocidas.
