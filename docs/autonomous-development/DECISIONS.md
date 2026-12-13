# Decisiones

## D1 · Publish & Ads arranca 100% simulado
Sin credenciales ni habilitación de Mercado Libre/Meta no se llama a ninguna API. Los conectores simulados devuelven
`simulado: true` e ids `SIMULADO-…`; la interfaz nunca debe presentarlos como reales.

## D2 · Límites de gasto en el servidor, por defecto cero
`REGLAS_POR_DEFECTO` no permite gastar. Una campaña solo se crea si `validarCampania` pasa contra las reglas autorizadas
de la agencia. La pantalla solo muestra; no decide.

## D3 · Textos solo desde la ficha
`generarTextos` usa marca, modelo, versión, año, km, color, precio y notas. Nunca costo, estado mecánico, garantías ni equipamiento.

## D4 · Idempotencia
`claveIdempotencia(agencia, vehículo, canal, contenido)` es determinística; el conector la usa para no duplicar publicaciones o campañas.

## Investigación de APIs (pendiente de verificar a fondo antes de la etapa 5)
- Mercado Libre vehículos: categoría MLA1744 (Autos y Camionetas); marca/modelo obligatorios; el vendedor necesita un
  paquete de publicación contratado con Mercado Libre (no por API); un usuario de prueba debe habilitarse con soporte; desde 01/10/2026
  `country_code2` y `phone2` de `seller_contact` son obligatorios para concesionarios. NO verificado: formato/límites de video y fotos, límite del título.
- Meta Marketing API: permisos `ads_management`, `pages_manage_ads`, `pages_read_engagement`, `pages_show_list`; los anuncios Click-to-WhatsApp admiten video;
  el conjunto de anuncios lleva `promoted_object` con la página. NO verificado: objetivo exacto de campaña para WhatsApp en la versión vigente,
  y la revisión de la app (App Review) para producción.
