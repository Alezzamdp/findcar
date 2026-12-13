# Pruebas
- Ciclo 1: `vitest lib/publicaciones.test.ts` 12/12; `tsc --noEmit` limpio.
- Ciclo 2: `publicaciones-bd.test.ts` 8/8. Suite completa: 1945 pasan, 6 fallan (los históricos de permisos de archivo en Windows: claves ×2, configuracion-servidor ×3, copias ×1). `tsc` limpio.
