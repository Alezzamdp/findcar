# FINDCAR

SaaS de gestión para **agencias de autos**: CRM con asistente de WhatsApp con IA, stock con ficha histórica de cada vehículo,
agenda de visitas, calculadora de financiación y administración de varias agencias con roles.

> **Estado: en desarrollo, no listo para producción.** Varias integraciones están pendientes o son simuladas.
> Este repositorio es una **copia pública, sin historial original y con datos ficticios**, preparada para auditoría técnica y de producto.
> **Empezá por [AUDITORIA_FINDCAR.md](AUDITORIA_FINDCAR.md)** (qué funciona, qué es simulado, qué falta) y por la [demo en el navegador](https://alezzamdp.github.io/findcar/app/).

**Dónde verlo:** código https://github.com/Alezzamdp/findcar · demo interactiva (sin login, datos ficticios, corre en el navegador) https://alezzamdp.github.io/findcar/app/ · recorrido con capturas y documentación https://alezzamdp.github.io/findcar/

## Problema y público
Las agencias reciben consultas por WhatsApp a cualquier hora, y el stock, los costos y la historia de cada unidad viven en planillas y chats.
FINDCAR apunta a agencias de usados y concesionarias chicas y medianas, y a quien administra varias agencias en una plataforma.

## Qué hay hoy (implementado y con pruebas)
- Panel: Hoy, Clientes (embudo), Agenda de visitas, Stock, Ajustes.
- Stock: ficha por vehículo, estados, fotos, eventos, **costos y gastos con permisos propios**, financiación.
- Multiagencia: RLS forzada en PostgreSQL, contexto firmado, roles (propietario, administrador, vendedor, plataforma), invitaciones, sesiones revocables.
- Plataforma: alta de agencias, límites y precios de IA.
- Rentabilidad por auto, cartera y vendedor (ganancia posible ≠ ganancia realizada; el vendedor no la ve), origen propio/permuta/inversor/consignación.
- Documentación por auto (registro manual: estado, proveedor, responsable, costo como gasto), responsable por cliente y «Oportunidades que se enfrían».
- Demo con dos agencias, 29 pruebas HTTP de aislamiento y permisos y una jornada de agenciero de 30 comprobaciones (`scripts/probar-jornada.mjs`).

## Qué NO está (todavía)
WhatsApp real verificado, informes reales de dominio y multas, cobro, Mercado Libre y Meta Ads reales
(existe un módulo **simulado** con API y sin pantalla), correo transaccional, registro abierto de agencias,
catálogo público en modo SaaS, verificación contra Supabase real. Ver [INTEGRATIONS.md](docs/product-audit/INTEGRATIONS.md) y [ROADMAP.md](docs/product-audit/ROADMAP.md).

## Conectar WhatsApp real (Meta)
No está verificado de punta a punta en este repositorio. El paso que más se olvida: **Publica la app:** en Meta for Developers, «Configuración de la app» → «Básica», pega la URL de tu política de privacidad, «Guardar cambios» y «Publicar». Detalle en [INSTALAR.md](INSTALAR.md).

## Tecnologías
Next.js 16 · React 19 · TypeScript · Tailwind v4 · PostgreSQL (PGlite en local) · Vercel AI SDK (Anthropic) · Vitest · pnpm.

## Estructura
```
app/          páginas y API (App Router)
cliente/      componentes de interfaz
lib/          reglas de negocio, datos y pruebas (*.test.ts)
migraciones/  SQL versionado (0001–0016)
scripts/      demo, pruebas de circuito y utilidades
docs/         product-audit/ (para auditoría), multiagencia/ (diseño y pruebas), autonomous-development/ (registro de trabajo)
```

## Ejecutar la demo
```bash
pnpm install
node scripts/demo-saas.mjs      # http://127.0.0.1:8300, datos ficticios en memoria
```
La contraseña de las cuentas de demo se genera al azar y se imprime en la consola. Usuarios y roles: [DEMO.md](docs/product-audit/DEMO.md).

## Pruebas
```bash
pnpm exec next typegen && pnpm exec tsc --noEmit
pnpm exec vitest run
```
Resultado y limitaciones conocidas (6 pruebas de permisos de archivo fallan en Windows; con muchos procesos abiertos usá `--maxWorkers=3`): [TESTS](docs/autonomous-development/TESTS.md).

## Documentación
[**AUDITORIA_FINDCAR.md**](AUDITORIA_FINDCAR.md) · [Estado y pendientes](docs/auditoria/ERRORES-Y-PENDIENTES.md) · [Competencia](docs/competencia/MAPA-COMPETITIVO.md)

[Producto](docs/product-audit/PRODUCT.md) · [Arquitectura](docs/product-audit/ARCHITECTURE.md) · [Módulos](docs/product-audit/MODULES.md) ·
[Base de datos](docs/product-audit/DATABASE.md) · [Seguridad](docs/product-audit/SECURITY.md) · [Integraciones](docs/product-audit/INTEGRATIONS.md) ·
[Flujos](docs/product-audit/PRODUCT-FLOWS.md) · [Capturas](docs/product-audit/SCREENSHOTS.md) · [Roadmap](docs/product-audit/ROADMAP.md) · [Demo](docs/product-audit/DEMO.md)

## Origen y licencia
El código parte de un CRM de WhatsApp de código abierto (MIT), adaptado a agencias de autos y ampliado con multiagencia.
Licencia MIT (ver [LICENSE](LICENSE)); el README original se conserva en [docs/README-crm-original.md](docs/README-crm-original.md).
Las fotos de ejemplo de `public/fotos` tienen créditos en [CREDITOS-FOTOS.md](CREDITOS-FOTOS.md).
