# Integraciones: lo que permiten las APIs y lo que FINDCAR tiene (2026-12-13)

## Mercado Libre (F7, F8, F9) — hechos de la documentación oficial
- Categoría autos y camionetas MLA1744; marca y modelo obligatorios.
- El vendedor necesita un **paquete de publicación contratado con un ejecutivo de ML**: no se contrata por API.
- Usuario de prueba: hay que pedir a soporte que lo habilite como vehículos.
- Desde 01/10/2026, vendedores con perfil concesionario deben enviar country_code2 y phone2 en seller_contact.
- Certificarse como integrador exige OAuth 2.0 server-side, chequeo de vulnerabilidades, callback HTTPS y evaluar fotos/videos, notificaciones y preguntas/respuestas.
- **No verificado:** límites de fotos/video y de título.
- FINDCAR: conector **simulado** (lib/conectores-publicidad.ts). Estado 1.

## Meta (F10, F11)
- Click-to-WhatsApp: permisos ads_management, pages_manage_ads, pages_read_engagement, pages_show_list; requiere Página vinculada al número.
- Producción requiere App Review; cuentas propias: acceso estándar; cuentas de terceros: acceso avanzado.
- FINDCAR: conector simulado; límites de gasto por defecto 0 (no gasta). Estado 1.

## Informes de dominio (F12)
- Existe el informe oficial (DNRPA/Mi Argentina) con titularidad, prendas, embargos e inhibiciones; el certificado solo lo piden el titular o la justicia. **No se encontró API pública oficial**; cualquier automatización pasaría por un proveedor privado a confirmar.
- FINDCAR: proveedor simulado; la pantalla debe decir que es demo.
