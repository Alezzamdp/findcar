# Cómo se preparó esta copia pública

## Origen
Copia **limpia y con historial nuevo** de una rama de desarrollo privada (`git archive` del último commit). No se publica el historial original.

## Excluido y por qué
| Excluido | Motivo |
|---|---|
| Historial Git original | Historial nuevo; el original no se publica |
| `.env`, `.env.local` y cualquier `.env*` real | Secretos (no se leyeron; solo existen `.env.example` y `.env.pruebas.example` sin valores) |
| `datos/` | Base y copias del CRM local (pueden contener clientes reales) |
| `bd-pruebas/`, `logs/`, `agente.md` | Datos locales, registros y la configuración activa de una instalación |
| `node_modules/`, `.next/`, `*.tsbuildinfo`, `next-env.d.ts` | Dependencias y compilaciones |
| `.pruebas-tmp/` | Material temporal y fotos de demo descargadas |
| Contraseña fija de la demo | Se reemplazó por una generada al azar en cada arranque |
| Nombre comercial real de la agencia del autor | Se renombró la agencia de demo a «Demo Autos» |
| Rutas locales y de respaldos | Se reemplazaron por texto genérico |
| `.github/workflows/mac.yml` | Prueba manual de instalación en macOS; el token de publicación no puede subir workflows y no hace falta para auditar |

## Controles ejecutados antes de publicar
1. Búsqueda de patrones de secretos (claves `sk-…`, `AKIA…`, tokens `ghp_/gho_`, JWT, claves privadas, tokens de Meta `EAA…`, URLs `postgres://usuario:clave@…`) en **todos** los archivos de la copia y en el **historial original**. Los únicos hallazgos son valores inventados dentro de pruebas (p. ej. `postgres://usuario:clave666666@db.ejemplo.co`) e imágenes PNG en base64.
2. Búsqueda de correos, teléfonos y nombres personales. Los teléfonos que aparecen son de ejemplo (`…555…`, `549112345…`). Los correos de la demo son `@demo.test`.
3. Revisión visual de todas las capturas: solo datos ficticios.
4. `tsc --noEmit`, `next build`, `vitest run` y las pruebas HTTP de la demo (ver abajo).

## Resultado de pruebas en esta copia
- `tsc --noEmit`: sin errores.
- `next build`: correcto.
- `vitest run`: 1945 pasan, 6 fallan. Los 6 son pruebas de permisos de archivo POSIX (`claves` ×2, `configuracion-servidor` ×3, `copias` ×1) que no se cumplen en Windows; no son fallos del producto.
- `scripts/probar-saas.mjs` contra la demo: 29 correctas, 0 con fallo.

## Límites
Las capturas y la demo no incluyen fotos de vehículos. El historial es un único commit. Una auditoría de seguridad externa no se hizo.
