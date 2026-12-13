# FINDCAR — Informe final de la tanda autónoma (2026-12-13)

Todo quedó en commits locales de la rama `agenciapp-multiagencia`. No hubo push, deploy, cambios de producción ni de bases reales.

## A. Qué se auditó
UX, técnica y seguridad: ver `ESTADO-ACTUAL.md`, `AUDITORIA-*.md`, `FUNCIONALIDADES.md` (cada función con escala 0–5) y `ERRORES-Y-PENDIENTES.md`.

## B. Competencia
`docs/competencia/*`: mapa, comparativa, precios, integraciones, oportunidades y fuentes. Una sola ronda de búsqueda; muchos competidores quedaron «no verificado». Ventajas demostrables hoy: menos de 3 (documentado, sin inflar).

## C. Qué se construyó
- Rentabilidad pura y por pantalla (potencial ≠ realizada; vendedor sin permiso no ve nada) — 0014.
- «Vendidos 30 días» con precio real; casos demo de permuta, inversor, consignación, venta con pérdida.
- Seguimiento: «Oportunidades que se enfrían» en Hoy.
- Responsable por cliente, vendedor por venta, rentabilidad por vendedor, filtro por responsable — 0015.
- Documentación por auto con costo como gasto — 0016; aviso en Stock; casos en la demo.
- Versión estática navegable publicada en https://alezzamdp.github.io/findcar/app/ (repo público findcar).

## D. Pruebas
1989 pasan; fallan 6 históricas de permisos de archivo en Windows. `tsc` limpio. Pantallas verificadas en navegador con dueño y vendedor. Nada probado contra Supabase real.

## E. Seguridad
Pruebas negativas de aislamiento entre agencias y de permisos en rentabilidad, responsables y documentación. Hallazgo corregido: cualquier evento con monto se contaba como gasto.

## F. Límites honestos
Mercado Libre y Meta no están integrados (sin simulaciones presentadas como reales). Informes de dominio y documentación son registro manual; solo el informe de dominio tiene fuente oficial. Reglas de reparto con inversor (pérdidas a cargo de la agencia) pendientes de confirmar con el dueño.

## G. Pendientes que necesitan decisión o credenciales
Credenciales/contratos de Mercado Libre y Meta; proyecto Supabase de prueba para correr las migraciones 0014–0016; confirmar regla del inversor; adjuntos de documentos y vencimientos; próxima acción como campo propio; segunda ronda de investigación.

## H. Cómo seguir
1) Proyecto Supabase de prueba y correr 0014–0016. 2) Confirmar reglas de inversor/consignación. 3) Decidir Mercado Libre primero (hay API documentada) y pedir credenciales.
