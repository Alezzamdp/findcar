# FINDCAR · producto

> Estado: **en desarrollo**. Todo lo que figura acá existe en el código salvo donde se diga lo contrario. Ver [ROADMAP.md](ROADMAP.md) e [INTEGRATIONS.md](INTEGRATIONS.md).

## Qué es
FINDCAR es un SaaS de gestión para **agencias de autos** (concesionarias y agencias chicas de usados): un CRM con
asistente de WhatsApp con IA, stock con ficha histórica de cada vehículo, agenda de visitas, calculadora de financiación
y administración de varios negocios (multiagencia) con roles. Nace de un CRM de WhatsApp genérico (código abierto, MIT)
adaptado a autos; el nombre interno histórico del repositorio es «AgenciApp».

## Problema que apunta a resolver
- Las consultas llegan por WhatsApp y web a cualquier hora y se contestan tarde o no se contestan.
- El stock, los costos y la historia de cada unidad viven en planillas y chats.
- No hay registro claro de quién consultó por qué auto, quién lo atendió y si hubo visita.

## Usuarios
| Rol | Qué hace |
|---|---|
| Propietario de agencia | Ve todo: clientes, stock, costos, equipo, configuración |
| Administrador | Como el propietario, sin tocar propietarios ni acciones críticas |
| Vendedor | Opera clientes, visitas y stock; **no** ve costos ni equipo |
| Administrador de plataforma | Da de alta agencias, límites y precios de IA; **no** ve clientes ni conversaciones |

## Cómo funciona (resumen)
1. El cliente escribe por WhatsApp (o desde la web de la agencia). El asistente de IA contesta, propone visita y la
   agenda; las reglas (huecos, cuándo pasar a una persona, publicidad) las decide **código**, no el modelo.
2. El dueño ve en «Hoy» a quién le toca atender, las visitas y los pendientes.
3. El stock tiene ficha por vehículo (eventos, fotos, costos y gastos con permiso aparte) y calculadora de financiación.
4. Cada agencia es un espacio aislado (RLS en base de datos); un usuario puede pertenecer a una o más agencias.

## Valor y diferencia (afirmaciones respaldadas por el código)
- Aislamiento por agencia **impuesto por la base de datos** (RLS forzada, contexto firmado), con pruebas.
- Costos y gastos separados del resto, con permisos propios; el asistente y el webhook nunca los ven.
- Asistente que no inventa reglas: el modelo conversa, el código decide.
- Demo reproducible, con datos ficticios, que prueba aislamiento y roles contra el servidor real.

## Lo que NO es (todavía)
No hay WhatsApp conectado a un número real en esta copia, ni cobro, ni publicación real en Mercado Libre o Meta, ni
informes reales de dominio y multas. Ver [INTEGRATIONS.md](INTEGRATIONS.md).

## Objetivos
Que una agencia se registre, cargue su stock, conecte su WhatsApp y trabaje desde un solo panel; y que la plataforma
administre muchas agencias sin mezclar datos.
