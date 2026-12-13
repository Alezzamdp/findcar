# Demo

Datos **ficticios**, en memoria. Nunca tocan una base real ni envían mensajes. Cada arranque vuelve al estado inicial.

```
pnpm install
node scripts/demo-saas.mjs                 # next dev en http://127.0.0.1:8300
# o: pnpm exec next build && node scripts/demo-saas.mjs produccion
```

La contraseña de **todas** las cuentas de la demo se genera al azar en cada arranque y se imprime en la consola
(`Contraseña de TODAS las cuentas…`); también se puede fijar con la variable `DEMO_CLAVE`. No hay ninguna fija en el repositorio.

## Usuarios

| Usuario | Agencia · rol | Qué probar |
|---|---|---|
| plataforma@demo.test | Plataforma | `/plataforma`: agencias, límites de IA, precios |
| dueno@demo.test | Demo Autos · propietario | Todo, incluidos costos y equipo |
| admin@demo.test | Demo Autos · administrador | Equipo sin tocar propietarios |
| vendedor@demo.test | Demo Autos · vendedor | Sin equipo ni costos (403) |
| sur@demo.test | Sur Automotores (demo) · propietario | Otra agencia: no ve nada de Demo Autos |
| vendedor-sur@demo.test | Sur Automotores (demo) · vendedor | |

## Qué hay cargado
10 vehículos en Demo Autos (con costos, gastos y ventas ficticios) y 4 en Sur; clientes, conversaciones y visitas de ejemplo
marcados «Ejemplo». Sin fotos de vehículos en esta copia.

## Pruebas contra la demo en marcha
```
DEMO_CLAVE=<la de la consola> node scripts/probar-saas.mjs
```
29 comprobaciones HTTP: aislamiento entre agencias, permisos por rol, costos ocultos al vendedor, 401 sin sesión, CSRF,
cierre de sesión real y cabeceras.

## Limitaciones
- El panel muestra al inicio el asistente de puesta en marcha (se puede saltar con «Lo dejo para luego»).
- WhatsApp, IA, informes, Mercado Libre y Meta no están conectados: todo es de ejemplo o simulado.
- El módulo de publicaciones solo tiene API (`/api/publicaciones`); no hay pantalla.
- `DEMO_ABIERTA=1 node scripts/demo-saas.mjs` habilita `/demo`: entra directo como propietario de la agencia ficticia, sin contraseña (solo para demos públicas con datos ficticios; en cualquier otro caso responde 404).
