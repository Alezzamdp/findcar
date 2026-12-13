# Seguridad
- Pendiente de diseño en etapa 2: tokens OAuth cifrados por agencia, nunca al frontend ni a logs; tablas con RLS; permiso explícito para autorizar gasto.
- Hallazgos previos: ver docs/multiagencia/AUDITORIA-ESTADO.md.

## Ciclo 2 · Publicaciones
- Por defecto la agencia no puede gastar: sin límites autorizados toda campaña se rechaza (servidor). Solo `configurar` fija límites; queda usuario y fecha.
- Agencia B no puede ver, pausar, cerrar ni publicar vehículos o campañas de la agencia A (probado).
- Historial append-only (sin UPDATE/DELETE para `app_crm`).
- Límite conocido: un vendedor (`operar`) puede crear campañas dentro de los límites autorizados por el dueño; no hay aprobación por campaña (`autoActivar` se guarda pero aún no cambia el flujo). Decidir antes de conectar gasto real.
