# Hoja de ruta (loop autónomo)

Prioridad: P0 seguridad/aislamiento · P1 funciones rotas · P2 calidad · P3 mejoras.

## Módulo Publicaciones y campañas (Publish & Ads) — prioritario
- [x] Etapa 1: reglas puras (`lib/publicaciones.ts`), conectores SIMULADOS (`lib/conectores-publicidad.ts`), pruebas.
- [x] Etapa 2: migración 0013 (reglas, publicaciones, campañas, historial; RLS forzada) + `lib/publicaciones-bd.ts` + `/api/publicaciones`. Falta tabla de videos (etapa 4).
- [ ] Etapa 3: pantalla «Publicaciones y campañas» (elegir vehículo → video → revisar → autorizar → publicar) + demo con métricas ficticias.
- [ ] Etapa 4: almacenamiento de video por agencia (original intacto, miniatura, versiones).
- [ ] Etapa 5 (requiere credenciales y revisión externa): OAuth real por agencia, tokens cifrados, conectores reales.

## Otros (de AUDITORIA-ESTADO.md)
1. P0/P1: separar estado global por agencia (agente.md, claves Meta, copias, modo prueba).
2. Limitador de login compartido (hoy en memoria).
3. Catálogo público y formulario por agencia en modo SaaS.
4. Proveedor real de informes + cobro.
5. Accesibilidad y rendimiento medidos.
