# Auditoría de seguridad (2026-12-13)

Evidencia previa (pruebas existentes, vitest verde esta sesión): aislamiento entre agencias en BD y HTTP, vendedor sin acceso administrativo, costos ocultos sin permiso, sesiones revocables (0012), cabeceras de seguridad, límites de gasto por agencia en 0013.
**No verificado:** Supabase real, webhooks con agencia equivocada de punta a punta en producción, rate limiting en infraestructura real, backups restaurados. «RLS implementada» no se declara segura hasta correr las pruebas negativas sobre Supabase real.
Nota: este documento resume el estado verificado por pruebas; el detalle está en docs/multiagencia/ y docs/autonomous-development/SECURITY.md.
