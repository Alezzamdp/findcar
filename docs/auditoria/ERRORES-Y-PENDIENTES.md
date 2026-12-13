# Errores y pendientes priorizados (2026-12-13)

## P0
- **Nunca se probó contra Supabase real**: RLS «probada» es sobre PGlite. Criterio: correr las pruebas de aislamiento contra un proyecto Supabase de prueba. Dependencia: credenciales de un proyecto de prueba (las debe crear el dueño).
- Backups/restauración, rate limiting y recuperación de contraseña en entorno real: sin evidencia.
## P1
- **Hecho en la 0014 (lectura y datos):** `GET /api/rentabilidad` (solo `ver_costos`) calcula ganancia realizada con el precio de venta REAL ya existente en `vehiculo_costos`; un vendido sin precio real se marca `faltaPrecioReal` y no se inventa la ganancia. UI hecha: resumen de cartera arriba de Stock y bloque «Rentabilidad» en cada ficha (solo con ver_costos), verificado en navegador con dueño y vendedor. **Corregido:** «vendidos 30 días» ahora suma lo realmente cobrado (precio real), avisa cuántas ventas no lo tienen y no muestra monto sin permiso de costos. **Corregido también:** un registro de ficha de tipo venta/ingreso/titular con importe se guardaba como GASTO (la demo cargaba el precio de venta como gasto); ahora la API lo rechaza. Prueba automática de la regla (esTipoSinImporte) en lib/vehiculos-importes.test.ts.
- Origen (propio/consignación/inversor/permuta) y porcentajes: **hecho en BD y API (0014)**; UI hecha; la demo ahora trae permuta, inversor, consignación, una venta con ganancia y una con pérdida (cifras verificadas a mano contra el cálculo).
- **Hecho (parcial):** `lib/seguimiento.ts` (8 pruebas) define la próxima acción (visita futura o tarea más cercana) y detecta oportunidades sin próxima acción hace 2+ días, interesados en un modelo ya vendido y pérdidas por precio recuperables (14–90 días); bloque «Oportunidades que se enfrían» en Hoy (verificado en navegador). **Migración 0015 hecha:** responsable de cada cliente (`lead_responsables`, selector «Lo lleva» en la ficha y en las alertas de Hoy) y vendedor de cada venta (`vehiculo_costos.vendedor_id`) con rentabilidad por vendedor (solo con ver_costos). Pendiente: próxima acción como campo propio editable en la ficha del cliente, filtro «mis clientes», avisos al responsable, y que el vendedor sin permiso de costos vea al menos sus propias ventas.
## P2
- Mercado Libre real (necesita paquete contratado, app registrada y certificación): bloqueado por credenciales/contratos del dueño.
- Meta Ads real (App Review): ídem. Toda campaña con gasto exige aprobación explícita (ya: límites en 0).
- UI de Publicar y Anuncios.
## P3
- Inteligencia de mercado, predicciones.
## Fallas de prueba conocidas
6 de permisos de archivo en Windows, históricas, sin relación con el producto.

## Documentación por auto (migración 0016)
Hecho: `vehiculo_documentos` (estado, proveedor, responsable, resultado, fechas de pedido/resultado), costo como gasto del auto (solo con permisos de gastos), bloque en la ficha del auto, auditoría. 10 pruebas nuevas (reglas + BD + permisos + aislamiento); verificado en navegador con dueño y vendedor.
Límites honestos: es un **registro manual**, sin integración con ningún registro ni proveedor; solo el informe de dominio está respaldado por fuente oficial, el resto del catálogo legal (título, VTV, libre deuda, verificación, F.08) está marcado «sin verificar» y depende de la jurisdicción. Pendiente: adjuntar archivos (PDF/fotos), vencimientos y avisos, aviso de documentación incompleta en la lista de Stock y bloqueo opcional de la venta, y cargar casos en la demo.

## Cierre de la tanda (documentación en demo, aviso en Stock, filtro por responsable)
Hecho y verificado en navegador: la demo carga 3 autos con documentación (completa, en trámite, con observaciones); la lista de Stock avisa «Faltan N papeles» o «con observaciones» en autos no vendidos; Clientes tiene filtro por responsable («Sin responsable» / «Los de …»). Nota de entorno: con muchos procesos de demo abiertos la suite completa puede caerse por memoria (Node OnFatalError); con `--maxWorkers=3` pasa: 1989 ok, solo las 6 históricas de Windows fallan.
Sigue pendiente (necesita decisión o credenciales tuyas): Mercado Libre/Meta reales, informes de dominio por proveedor, adjuntos de documentos, Supabase real de prueba, segunda ronda de investigación competitiva, informe final A–H.
