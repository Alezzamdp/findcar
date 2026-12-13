# Seguridad (descripción de diseño)

No incluye configuraciones de ninguna instalación real. Hallazgos y estado detallado: `docs/multiagencia/AUDITORIA-ESTADO.md`.

- **Autenticación**: contraseñas con scrypt; proveedor local (demo) o Supabase (preparado). Límite de 5 intentos por 10 min
  (en memoria de proceso: no sirve con varias instancias).
- **Sesiones**: cookie `HttpOnly`, `SameSite=Lax`, `Secure` salvo demo local; firmada con HMAC; 12 h; **revocable en servidor**
  (cierre de sesión y cambio de contraseña).
- **Roles**: propietario, administrador, vendedor (+ administrador de plataforma aparte). Permisos por rol con excepciones por usuario.
- **Aislamiento**: RLS forzada + contexto firmado y de corta vida. La agencia nunca viene del navegador.
- **CSRF**: los POST con `Origin` ajeno se rechazan.
- **Cabeceras**: nosniff, frame-ancestors none, HSTS, referrer-policy, permissions-policy; CSP parcial (sin restringir scripts).
- **Datos sensibles**: costos y gastos con permisos propios; el rol «sistema» no los ve.
- **Secretos**: nunca en el repositorio (`.env*` ignorado); las claves de integraciones se cargan desde la interfaz.
- **Dependencias**: `pnpm audit --prod` sin vulnerabilidades conocidas al momento de la auditoría.

## Limitaciones conocidas
1. Estado global compartido entre agencias (ver ARCHITECTURE.md).
2. Limitador de login en memoria.
3. Sin verificación contra Supabase real ni prueba de penetración externa.
4. Sin envío de correo (invitaciones y recuperación muestran el enlace).
5. CSP sin restricción de scripts.
6. Un vendedor puede crear campañas dentro de los límites que fijó el dueño (sin aprobación por campaña).
