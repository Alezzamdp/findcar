import type { NextConfig } from "next";

// Cabeceras de seguridad para todas las respuestas. No se pone una CSP de scripts estricta porque Next.js usa
// scripts en línea; sí se cierra lo que no depende de eso: quién puede incrustar la página, a dónde envía formularios,
// qué base y qué plugins admite. HSTS solo lo respetan los navegadores en https (en http://localhost se ignora).
const CABECERAS_SEGURIDAD = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: CABECERAS_SEGURIDAD }];
  },
  // CLAUDE.md describe el proyecto para Claude Code: Next no debe añadir ni tocar archivos de agentes.
  agentRules: false,
  logging: { incomingRequests: false },
  images: { unoptimized: true },
  // Las migraciones SQL se leen del disco al arrancar: tienen que ir en el empaquetado.
  outputFileTracingIncludes: { "/*": ["./migraciones/**/*"] },
  // Los dos motores de la base de datos se cargan tal cual desde node_modules: PGlite trae su
  // propio Postgres en WebAssembly y no se puede empaquetar. El túnel de ngrok es un módulo
  // nativo y también se carga tal cual.
  serverExternalPackages: ["postgres", "@electric-sql/pglite", "@ngrok/ngrok"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
