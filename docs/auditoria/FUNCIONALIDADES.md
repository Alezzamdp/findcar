# Funcionalidades vs. el encargo (2026-12-13)

| Requisito | Estado | Hueco concreto |
|---|---|---|
| Vehículo 360: identificación | 3 | falta combustible y transmisión como campos |
| Origen de adquisición (propio/consignación/inversor/permuta) y porcentajes | 3 (BD+API, migración 0014, 8 pruebas) | UI en la ficha; propietario y responsable siguen sin modelar |
| Precio final de venta y comisión de vendedor | 3 (precio_venta_real ya existía; comisión en 0014) | **«vendidos 30 días» sigue sumando precio de LISTA** (lib/estadisticas-stock.ts); precio mínimo sin modelar |
| Documentación (título, cédula, VTV, deudas) | 2 | solo eventos de ficha; sin estado/solicitud/proveedor |
| Historial de precios | 0 | |
| Oportunidad con próxima acción y fecha | 2→3 | próxima acción derivada de visita/tareas + alertas en Hoy; responsable por cliente: sí (0015); sin campo propio de próxima acción |
| Ofertas, reservas formales, motivos de pérdida | 2 | cierre sí/no con motivo existe; ofertas y seña no |
| Rentabilidad por unidad y cartera | 3 (API) | por vendedor: sí (BD, API y UI, 0015); UI: resumen en Stock + bloque en la ficha |
| Datos demo: permuta, consignación, financiación, pérdida, doc. pendiente | parcial | |
| Reinicio seguro de la demo | 3 | el demo en memoria se reinicia al reiniciar el proceso |
