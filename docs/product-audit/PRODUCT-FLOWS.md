# Flujos de producto (y su estado real)

| Flujo | Cómo es hoy | Estado |
|---|---|---|
| Alta de agencia | La crea un administrador de plataforma (`/plataforma`: nombre, identificador, correo del propietario). El propietario recibe un enlace de invitación (no se envía correo) | ✅; **sin registro libre** |
| Invitar a alguien | `/cuenta/equipo`: correo + rol → enlace de invitación → alta con contraseña | ✅ |
| Alta de vehículo | Stock → «+ Vehículo» (marca, modelo, año, km, precio…) → ficha con ID corto | ✅ |
| Gestión de stock | Estados disponible/reservado/vendido, fotos (hasta 8), eventos de historia, costos y gastos con permiso | ✅ |
| Registro de clientes | Entran por WhatsApp/web (o «+ Cliente»); ficha con auto de interés, forma de pago, zona, etiquetas, notas privadas | ✅ |
| Consultas | Conversación en el panel; el asistente contesta y pasa a persona cuando corresponde | 🟡 (IA y WhatsApp reales no verificados aquí) |
| Seguimiento comercial | Columnas del embudo, «¿Cómo fue la visita?», tareas con fecha | ✅ |
| WhatsApp | Webhook y envío por la API de Meta; modo QR opcional | 🟡 |
| Visitas | El asistente propone huecos y reserva; vista Agenda | ✅ |
| Reservas de vehículo | Cambio de estado a «reservado» en la ficha | ✅ (sin seña ni pago) |
| Operaciones/venta | Estado «vendido» y evento de venta con precio real | 🟡 (sin módulo de operaciones completo) |
| Informe de dominio y multas | Botones en la ficha; datos **de ejemplo** | 🧪 |
| Publicaciones (Mercado Libre) | API: vista previa de textos desde la ficha → publicar **simulado**; idempotente | 🧪 sin pantalla |
| Campañas (Meta) | API: objetivo + presupuesto + días validados contra los límites autorizados → campaña **simulada**; pausar | 🧪 sin pantalla |
| Cobro / suscripción | No existe | ⬜ |
