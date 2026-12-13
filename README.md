# FINDCAR

SaaS de gestión para agencias de autos: CRM con asistente de WhatsApp, stock con ficha de cada vehículo, clientes y seguimiento, agenda de visitas, costos y rentabilidad con permisos, documentación por auto y varias agencias con roles.

**Probarlo (demo en el navegador, sin login, datos ficticios):** https://alezzamdp.github.io/findcar/app/
La demo corre en el navegador sin servidor: los cambios se pierden al recargar y no hay WhatsApp ni IA reales.

> En desarrollo, no listo para producción. Mercado Libre, Meta Ads, informes de dominio reales y WhatsApp real no están conectados.

## Ejecutarlo con servidor (local)
```bash
pnpm install
pnpm exec next build
node scripts/demo-saas.mjs produccion     # http://127.0.0.1:8300, datos ficticios en memoria; imprime la clave de la demo
```

## Pruebas
```bash
pnpm exec next typegen && pnpm exec tsc --noEmit
pnpm exec vitest run --maxWorkers=3
```
Seis pruebas de permisos de archivo fallan en Windows.

## Conectar WhatsApp real (Meta)
No está verificado de punta a punta. El paso que más se olvida: **Publica la app:** en Meta for Developers, «Configuración de la app» → «Básica», pega la URL de tu política de privacidad, «Guardar cambios» y «Publicar». Detalle en [INSTALAR.md](INSTALAR.md).

Licencia MIT.
