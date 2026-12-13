# Módulos

Estado: ✅ implementado y probado · 🟡 parcial · 🧪 simulado/demo · ⬜ propuesta.

| Módulo | Dónde | Qué hace | Estado |
|---|---|---|---|
| Hoy | `cliente/vista-hoy.tsx`, `lib/inicio.ts` | A quién atender, visitas de hoy/mañana, pendientes, indicadores | ✅ |
| Clientes / embudo | `cliente/vista-leads.tsx`, `lib/proceso.ts` | Columnas «Con tu asistente / Con visita / Te toca», ficha, notas, etiquetas, conversación | ✅ |
| Asistente de WhatsApp | `lib/asistente.ts`, `app/api/whatsapp/*`, `app/webhook` | Contesta, propone visita, pasa a persona. Con IA simulada en pruebas | 🟡 (WhatsApp real requiere claves de Meta; no verificado en esta copia) |
| Agenda de visitas | `lib/agenda.ts`, `lib/cita.ts`, `cliente/vista-agenda.tsx` | Huecos, reservas, cambios | ✅ |
| Stock y ficha | `lib/vehiculos.ts`, `cliente/vista-stock.tsx`, `app/api/vehiculos` | Alta, estados, fotos, eventos (service, choque, VTV…), costos y gastos con permiso | ✅ |
| Financiación | `lib/financiacion.ts` | Calculadora de cuotas por vehículo | ✅ (condiciones fijas de ejemplo) |
| Informes de dominio y multas | `lib/informes.ts` | Interfaz de proveedor + proveedor **demo** | 🧪 (sin proveedor real) |
| Catálogo y web pública | `app/catalogo`, `app/web-agencia.tsx` | Catálogo y portada de la agencia | 🟡 (no operativo en modo SaaS) |
| Equipo e invitaciones | `lib/saas.ts`, `app/cuenta/equipo`, `app/api/equipo` | Roles, invitar, suspender | ✅ (sin envío de correo: el enlace se muestra) |
| Plataforma | `app/plataforma`, `app/api/plataforma` | Alta de agencias, suspender, límites y precios de IA | ✅ |
| Uso de IA | `lib/uso-ia.ts`, `app/cuenta/uso-ia` | Consumo y límites por agencia | ✅ |
| Auditoría | tabla `auditoria` | Registro de acciones críticas | 🟡 (se escribe; sin pantalla para consultarlo) |
| Publicaciones y campañas | `lib/publicaciones*.ts`, `lib/conectores-publicidad.ts`, `app/api/publicaciones` | Textos desde la ficha, límites de gasto, publicar/campaña/pausar/cerrar, historial | 🧪 **solo simulado**; sin pantalla todavía |
| Rentabilidad (auto, cartera, vendedor) | `lib/rentabilidad*.ts`, `cliente/rentabilidad.tsx`, `app/api/rentabilidad` | Ganancia posible vs. realizada, origen y reparto; solo con permiso de costos | ✅ (reglas de inversor por confirmar) |
| Documentación por auto | `lib/documentacion*.ts`, `cliente/documentacion.tsx`, `app/api/documentacion` | Estado, proveedor, responsable, costo como gasto | 🟡 registro manual, sin adjuntos |
| Responsable y seguimiento | `lib/responsables-bd.ts`, `lib/seguimiento.ts` | «Lo lleva», filtro, oportunidades que se enfrían | ✅ |
| Videos del vehículo | — | — | ⬜ |
| Estadísticas comerciales | — | — | ⬜ |

Cada módulo de `lib/` tiene su archivo `.test.ts` al lado.
