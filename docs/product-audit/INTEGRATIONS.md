# Integraciones

| Integración | Estado | Detalle |
|---|---|---|
| WhatsApp Cloud API (Meta) | 🟡 Implementada, **no verificada con una cuenta real en esta copia** | Webhook `app/webhook`, envío y plantillas (`lib/whatsapp.ts`, `lib/meta.ts`). Requiere token y número del cliente |
| WhatsApp por QR (Baileys) | 🟡 Opcional, solo local | Se instala bajo demanda; no está en `package.json` |
| IA (Anthropic vía Vercel AI SDK) | 🟡 Implementada; en pruebas se usa un modelo simulado | La clave la carga cada instalación desde Ajustes |
| Supabase / Postgres | 🟡 Preparado | Migraciones y RLS probadas en PGlite; sin pruebas contra Supabase real |
| Informes de dominio y multas | 🧪 Solo proveedor demo | `lib/informes.ts` define la interfaz; no hay proveedor real elegido |
| Mercado Libre | 🧪 **Simulado** | `lib/conectores-publicidad.ts`: sin OAuth ni llamadas reales. Notas de investigación en `docs/autonomous-development/DECISIONS.md` |
| Meta Ads (Marketing API) | 🧪 **Simulado** | Ídem. Permisos previstos: `ads_management`, `pages_manage_ads`, `pages_read_engagement`, `pages_show_list` |
| Cobro (p. ej. Mercado Pago) | ⬜ Propuesta | No existe código |
| Correo transaccional | ⬜ Propuesta | No existe |
| ngrok (túnel para webhook local) | 🟡 Opcional | Solo uso local |

Toda publicación o campaña de la demo está **marcada como simulada** (`simulado: true`, ids `SIMULADO-…`); nunca se gasta dinero.
Para conectar lo real hace falta: credenciales y aprobación de cada plataforma, OAuth por agencia, tokens cifrados y la documentación vigente.
