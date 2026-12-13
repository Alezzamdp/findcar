# Auditoría de FINDCAR (13/12/2026)

Rama `agenciapp-multiagencia`. Nada subido a ningún remoto. Distingue lo comprobado, lo que es riesgo y lo que falta.

## Problemas comprobados y estado
| # | Hallazgo | Estado |
|---|---|---|
| 1 | Sin cabeceras de seguridad y `X-Powered-By` expuesto | **Corregido** (`next.config.ts`), comprobado por HTTP |
| 2 | Cerrar sesión no invalidaba la cookie (válida 12 h) | **Corregido**: migración 0012 (`usuarios.sesiones_desde`), también al cambiar la contraseña; 5 tests + prueba HTTP |
| 3 | `POST /api/vehiculos` con `accion: estado` sobre un id inexistente (o de otra agencia) respondía `ok:true` sin hacer nada | **Corregido**: 404. Los datos nunca cambiaron (RLS), pero la respuesta engañaba |
| 4 | `manifest` abría `/cuenta` en vez de `/panel` | **Corregido** |
| 5 | Estado global compartido entre agencias (`agente.md`, claves de Meta, copias, modo prueba, túnel). Comprobado visualmente: una agencia sin nombre propio guardado muestra en el panel el nombre del perfil global del asistente («Demo Autos»); la demo guarda el nombre de cada agencia en su configuración para evitarlo | **Abierto** (riesgo para agencias reales) |
| 6 | Límite de intentos de acceso en memoria del proceso | **Abierto** (no sirve con varias instancias) |
| 7 | Catálogo público y formulario web no operan en modo SaaS | **Abierto** |
| 8 | Informes con proveedor demo, sin cobro | **Abierto** (necesita proveedor y credenciales) |

## Comprobado contra el servidor (31 pruebas HTTP, `scripts/probar-saas.mjs`)
- Una agencia no lee ni modifica vehículos, fotos ni clientes de otra (editar, cambiar estado, agregar evento, borrar, foto, nota).
- Los ids de clientes de ejemplo coinciden entre agencias: una nota escrita desde una agencia cae en su propio cliente y nunca en el de la otra.
- Vendedor: 403 en equipo y plataforma. Administrador y propietario de agencia: 403 en plataforma. Administración de plataforma: 200.
- Sin sesión: 401. POST con `Origin` ajeno: 403. Tras cerrar sesión la cookie vieja da 401 y se puede volver a entrar.
- Cabeceras de seguridad presentes y sin `X-Powered-By`.
- Contraseñas con scrypt; cookie `HttpOnly`, `SameSite=Lax`, `Secure` (salvo `AUTH_COOKIE_INSEGURA=1` en local); todas las tablas con RLS (tests de base de datos); destino de redirección validado.

## Riesgos potenciales (no comprobados contra un entorno real)
- Supabase real, RLS con rol de login real y Auth: solo probado con simulaciones y PGlite.
- Fuerza bruta distribuida: el límite es por correo+IP en memoria.
- Prompts del asistente: sin pruebas de inyección dirigidas.
- Datos económicos: se verificó que el costo de compra no llega al vendedor; no se auditaron todas las pantallas de dinero.

## No hecho
Accesibilidad sistemática, rendimiento medido (Lighthouse, bundle), E2E automatizado en navegador, pruebas de penetración, proveedor real de informes y cobro, simplificación profunda del panel.

## Orden recomendado
1. Separar el estado global por agencia.
2. Proveedor de informes y cobro con credenciales de prueba.
3. Catálogo y formulario públicos por agencia.
4. Límite de intentos en almacén compartido.
5. Verificación contra Supabase real.
6. Accesibilidad y rendimiento medidos.
