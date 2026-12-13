# Roadmap y decisiones pendientes

## Hecho
Multiagencia con RLS, roles, equipo e invitaciones, plataforma, sesiones revocables, stock con ficha, costos con permisos,
calculadora de financiación, demo con dos agencias, pruebas de aislamiento por HTTP, módulo de publicaciones **simulado** (datos y API).

## Incompleto
- Pantalla de «Publicaciones y campañas» (existe la API, no la interfaz) y gestión de videos.
- Catálogo público y formulario por agencia en modo SaaS.
- Pantalla de auditoría; estadísticas comerciales.
- Fotos de la demo: la copia pública no las incluye.

## Próximo (orden recomendado)
1. Separar por agencia el estado global (asistente, claves de Meta, copias).
2. Limitador de login compartido; correo transaccional.
3. Proveedor real de informes y cobro (decisión de negocio).
4. OAuth real de Mercado Libre y Meta con tokens cifrados.
5. Verificación contra Supabase real; accesibilidad y rendimiento medidos; pruebas E2E en navegador.

## Decisiones pendientes
- ¿Quién autoriza gasto publicitario: solo dueño/admin o también vendedores dentro de un límite?
- Proveedor de informes (Chasis, Argenapi, otro) y de cobro.
- Si el catálogo público de cada agencia vive en dominio propio o bajo el de la plataforma.
- Modelo comercial (planes, límites de IA por plan).

## Oportunidades a contrastar con el mercado
Inventario multicanal, publicación automática en portales, scoring de leads, tasación/permuta, seguimiento posventa,
reportes de rentabilidad por unidad, integración con gestorías y financieras.
