# AUDITORIA_FINDCAR

Documento para una auditoría externa independiente. Fecha: 2026-12-13. Todo lo que dice «funciona» fue ejecutado y está respaldado por una prueba automática o por la jornada de prueba (`scripts/probar-jornada.mjs`); lo que solo tiene pantalla o solo existe simulado está dicho así.

**Enlaces:** código https://github.com/Alezzamdp/findcar · demo en el navegador https://alezzamdp.github.io/findcar/app/ · recorrido con capturas https://alezzamdp.github.io/findcar/
**Regla de lectura:** «Funciona» = hay lógica real y prueba. «Simulado» = hay lógica y datos de ejemplo, sin conexión a ningún servicio real. «Solo pantalla» = se ve, pero no hace el trabajo. «No existe» = no hay nada.

## 1. Descripción general del sistema
FINDCAR es un SaaS de gestión para agencias de autos usados: stock con ficha histórica de cada vehículo, clientes con embudo y seguimiento, agenda de visitas, costos/gastos/rentabilidad con permisos, documentación por unidad, financiación, y un asistente de WhatsApp con IA. Es multiagencia: varias agencias comparten la plataforma sin verse entre sí. **En desarrollo, no listo para producción.** Parte de un CRM de WhatsApp de código abierto (MIT) adaptado a autos.

## 2. Arquitectura técnica
- Next.js 16 (App Router, Turbopack) · React 19 · TypeScript estricto · Tailwind v4 · pnpm · Vitest.
- Datos: PostgreSQL. En local y en la demo corre **PGlite en memoria** (los datos se pierden al reiniciar); en producción está pensado para Supabase/Postgres (**nunca verificado contra un Supabase real**).
- Multiagencia: tablas con `agencia_id`, claves compuestas, **RLS forzada**, funciones definer en el esquema `private`, rol de aplicación `app_crm`, contexto firmado por transacción. Autorización por permisos (`operar`, `configurar`, `ver_costos`, `editar_costos`, `ver_gastos`, `editar_gastos`, `gestionar_usuarios`).
- Reglas de negocio en `lib/` (puras y con pruebas), no en el modelo de IA. IA: Vercel AI SDK con Anthropic (en pruebas, modelo simulado).
- Sesiones por cookie firmada y revocable; cabeceras de seguridad; filtro de acceso en `proxy.ts` + `lib/acceso.ts`.

## 3. Estructura del proyecto
```
app/          páginas y API (App Router): app/api/* son 41 grupos de rutas
cliente/      interfaz React (vista-hoy, vista-leads, vista-stock, ficha, rentabilidad, documentacion, responsable…)
lib/          reglas de negocio, acceso a datos y sus pruebas (*.test.ts, 78 archivos de prueba)
migraciones/  SQL versionado 0001–0016 (sentencias separadas por «-- @@»)
scripts/      demo-saas.mjs (demo), probar-jornada.mjs (jornada del agenciero), pruebas de circuito, sitio/ (versión estática)
docs/         product-audit/ (producto), auditoria/ (estado y pendientes), competencia/ (investigación), multiagencia/ (diseño)
public/       íconos y fotos de la demo (public/demo-fotos, con créditos en CREDITOS-FOTOS.md)
```

## 4. Módulos disponibles
| Módulo | Estado |
|---|---|
| Hoy (a quién atender, visitas, pendientes, «Oportunidades que se enfrían») | Funciona |
| Clientes / embudo, ficha, notas, tareas con fecha, etiquetas, responsable («Lo lleva»), filtro por responsable | Funciona |
| Agenda de visitas (huecos, reservas, cambios) | Funciona |
| Stock y ficha del vehículo (alta, estados, fotos, eventos, gastos, financiación) | Funciona |
| Costos, gastos y permisos (vendedor no ve costos) | Funciona |
| Rentabilidad (por auto, por cartera, por vendedor; origen propio/permuta/inversor/consignación) | Funciona (con reglas por confirmar, ver §10) |
| Documentación por auto (estado, proveedor, responsable, resultado, costo como gasto) | Funciona como **registro manual** |
| Informes de dominio y multas | **Simulado** (proveedor demo; la respuesta dice «Demo») |
| Equipo, invitaciones, roles | Funciona (sin correo: el enlace se muestra) |
| Plataforma (alta de agencias, límites y precios de IA) | Funciona |
| Uso de IA por agencia | Funciona |
| Asistente de WhatsApp | Funciona con modelo y WhatsApp **simulados**; WhatsApp real **no verificado** |
| Publicaciones y campañas (Mercado Libre / Meta) | **Simulado**, solo API, sin pantalla |
| Catálogo y web pública | Parcial (no operativo en modo SaaS) |
| Auditoría (registro de acciones críticas) | Se escribe; sin pantalla para consultarla |

## 5. Funcionalidades implementadas (con prueba)
Verificadas en la jornada de prueba (30 comprobaciones HTTP, todas OK en esta fecha) y en la suite (1995 pruebas, 1989 pasan; ver §11):
- Alta de vehículo con validación (año inválido se rechaza), código único, estado inicial.
- Costo y gastos sumados en la ficha; un evento «venta» no admite importe (antes contaba como gasto: error corregido).
- Documentación: pedir, recibir, costo del trámite que se suma como gasto del auto, fechas automáticas.
- Alta de cliente, teléfono repetido (409 con la ficha existente), nota, tarea con fecha, edición de datos, responsable.
- Cierre de venta y **ganancia realizada** calculada con precio real, gastos y comisión (con prueba aritmética).
- Permisos: el vendedor recibe 403 en rentabilidad, no ve costos ni gastos y no puede cargarlos.
- Aislamiento: otra agencia no ve autos, clientes ni documentación ajenos; sin sesión la API devuelve 401.
- Aviso de documentación incompleta en la lista de Stock; filtro de clientes por responsable.

## 6. Funcionalidades incompletas
- **Publicar en Mercado Libre / Meta:** solo conectores simulados y API; no hay pantalla de publicación. Existe lógica de límites de gasto (por defecto 0).
- **Documentación:** no hay adjuntos (PDF/fotos del papel), vencimientos ni avisos; los requisitos legales (título, VTV, libre deuda…) son una lista de trabajo **sin verificar** salvo el informe de dominio.
- **Seguimiento:** la «próxima acción» se deriva de visitas y tareas; no es un campo propio editable. No hay avisos al responsable.
- **Vehículo 360:** faltan combustible, transmisión, propietario, precio mínimo e historial de precios.
- **Operaciones de compraventa:** hay cierre sí/no y precio real; **no hay** ofertas, reservas formales con seña ni contrato.
- **Informes:** sin proveedor real; no existe API pública oficial para el informe de dominio (la investigación no la encontró).
- **Rentabilidad:** sin vista por agencia en la plataforma; el vendedor sin permiso de costos no ve ni sus propias ventas.

## 7. Flujos de trabajo de una agencia
1. **Ingreso:** alta del auto → costo y origen (propio/permuta/inversor/consignación) → fotos → documentación → gastos de preparación.
2. **Venta:** consulta (WhatsApp o carga manual) → cliente en el embudo → visita → reserva → cierre con precio real y comisión → ganancia realizada.
3. **Día a día:** panel «Hoy» muestra a quién atender, visitas y oportunidades que se enfrían; el vendedor opera sin ver costos.
4. **Dueño/administrador:** rentabilidad (plata parada, ganancia posible vs. realizada, por vendedor), equipo y permisos.
5. **Plataforma:** alta de agencias y límites de IA.

## 8. Integraciones existentes
| Integración | Estado |
|---|---|
| WhatsApp (Meta Cloud API) | Código presente; **no verificado** de punta a punta en este repositorio. Modo prueba por QR (Baileys) opcional y local. |
| IA (Anthropic vía Vercel AI SDK) | Código presente; las pruebas usan un modelo simulado. |
| Mercado Libre | **No integrado.** Solo conector simulado. |
| Meta Ads | **No integrado.** Solo conector simulado. |
| Informes de dominio/multas | Proveedor demo. |
| Supabase real | **No verificado.** |
| Correo transaccional | No existe (los enlaces de invitación se muestran en pantalla). |

## 9. Base de datos y relaciones
Postgres; 16 migraciones aditivas. Tablas principales: `agencias`, `usuarios`, `membresias`, `membresia_permisos`, `rol_permisos`, `invitaciones`, `leads`, `mensajes`, `notas`, `tareas`, `visitas`, `lead_responsables`, `vehiculos`, `vehiculo_eventos`, `vehiculo_fotos`, `vehiculo_costos` (costo, precio real, origen, % inversor/consignación, comisión, vendedor), `vehiculo_gastos`, `vehiculo_documentos`, `publicaciones`, `campanias`, `publicidad_reglas`, `publicidad_operaciones`, `ajustes`, `auditoria`, `uso_ia`, `agencia_limites_ia`, `precios_modelo_ia`, `plataforma_admins`. Todo cuelga de `agencia_id` con clave compuesta `(agencia_id, id)`; costos y gastos viven aparte para poder negarlos por permiso con RLS. Detalle en `docs/product-audit/DATABASE.md`.

## 10. Limitaciones actuales
- La demo en memoria pierde todo al reiniciar. La demo del navegador (GitHub Pages) **no tiene servidor**: es la interfaz real sobre datos de ejemplo, los cambios viven en la pestaña y las pantallas calculadas en el servidor (rentabilidad) muestran la foto inicial; no hay WhatsApp, IA ni base de datos.
- Reglas de reparto por confirmar con el dueño del negocio: con inversor, las **pérdidas las absorbe la agencia** y la participación se aplica solo a ganancias positivas; en consignación la comisión es un % del precio final.
- La investigación de la competencia es de una sola ronda; muchos competidores quedaron «no verificado» (`docs/competencia/`). Hoy hay menos de 3 ventajas demostrables.
- Un solo idioma (español rioplatense) y una sola moneda por cartera (ARS y USD nunca se mezclan).

## 11. Problemas técnicos conocidos
- 6 pruebas fallan **solo en Windows** (permisos de archivo 0600/0700): `claves.test.ts` ×2, `configuracion-servidor.test.ts` ×3, `copias.test.ts` ×1. Pasan en Linux/macOS según el diseño de la prueba (no verificado aquí).
- `conexion.test.ts` falló una vez de forma intermitente; pasa sola.
- Con muchos procesos de demo abiertos, la suite completa puede caerse por memoria; con `--maxWorkers=3` pasa.
- Mercado Libre: un cliente de la API (OAuth, armado de ítems) fue desarrollado en la rama de trabajo privada pero **no se incluye ni se usa** en este repositorio, por decisión explícita de no integrar Mercado Libre por ahora.
- Errores encontrados y **ya corregidos** durante esta auditoría: «vendidos 30 días» sumaba precio de lista; un evento con importe se contaba como gasto aunque fuera una venta; la copia pública fallaba 2 pruebas (ruta `/demo` sin clasificar y README sin el paso de Meta); `negocios/agencia-autos.json` estaba ignorado y la demo de quien clonaba el repo no configuraba el sector; la demo no tenía fotos de vehículos.

## 12. Funcionalidades que todavía no existen
Conexión real a Mercado Libre y a Meta Ads · pantalla de publicación y de campañas · informes reales de dominio y multas · adjuntos y vencimientos de documentación · ofertas, señas y contratos · historial de precios · «próxima acción» como campo propio · avisos al responsable · pantalla de auditoría · correo transaccional · registro abierto de agencias · cobro/suscripciones · app móvil nativa · verificación contra un Supabase real.

## Cómo reproducir
```bash
pnpm install
pnpm exec next build
DEMO_ABIERTA=1 PUERTO_DEMO=8340 node scripts/demo-saas.mjs produccion     # demo; imprime la clave de las cuentas
DEMO_CLAVE=<la que imprimió> node scripts/probar-jornada.mjs http://127.0.0.1:8340   # 30 comprobaciones
pnpm exec vitest run --maxWorkers=3
```
Cuentas de demo: `dueno@demo.test` (propietario), `vendedor@demo.test`, `sur@demo.test` (otra agencia). Con `DEMO_ABIERTA=1`, `/demo` entra como propietario sin clave **solo** en la demo local.
