# Estado actual de FINDCAR (2026-12-13)

Rama agenciapp-multiagencia, árbol limpio al empezar (c9c302d). Escala 0–5 del encargo.

| Área | Estado | Evidencia |
|---|---|---|
| Stock + ficha histórica | 3 | pruebas de lib/vehiculos, demo con 10 autos ficticios |
| CRM / «Te toca a ti» / agenda / seguimiento | 3 | lib/inicio.ts + lib/seguimiento.ts (alertas de oportunidades que se enfrían); responsable por cliente y rentabilidad por vendedor (0015) |
| WhatsApp (Meta oficial) | 2 | código y pruebas con Meta simulado; **nunca probado con una cuenta real** |
| Asistente IA | 2 | pruebas con modelo simulado; sin uso real medido |
| Multiagencia (RLS FORCE, roles, sesiones revocables) | 3 | pruebas de BD y HTTP; **sin Supabase real** → no llega a 4 |
| Costos/margen/rentabilidad | 3 | lib/rentabilidad.ts + migración 0014 + GET /api/rentabilidad; 17 pruebas (9 puras, 8 de BD con permisos y aislamiento); UI en Stock y en la ficha (verificada en navegador) |
| Publicar y Anuncios (ML/Meta) | 1–2 | migración 0013, API y pruebas de límites; conectores **simulados**; sin UI |
| Informes de dominio | 1 | proveedor simulado |
| Demo | 3 | datos coherentes, 2 agencias; faltan permuta, consignación, financiación, pérdida (ver FUNCIONALIDADES) |

## Ventajas competitivas demostrables hoy
Menos de tres. Ver docs/competencia/OPORTUNIDADES.md: aislamiento probado (sin comparar contra competidores) y rentabilidad correcta (sin UI). No se inventan más.

## Verificación de esta sesión
- vitest: 1979 pasan, 6 fallan (las 6 históricas de permisos de archivo en Windows: claves ×2, configuracion-servidor ×3, copias ×1; no relacionadas).
- tsc --noEmit: limpio.
