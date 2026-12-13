import type { MetadataRoute } from "next";
import { modoSaas } from "@/lib/agencia-actual";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";

// Lo que hace que el panel se pueda instalar como app en el celular («Agregar a pantalla de inicio»).
// El nombre sale de Ajustes; los íconos están en /fotos (públicos), no llevan nada del negocio.
export const dynamic = "force-dynamic";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const c = await configuracionParaPintar();
  const nombre = modoSaas() ? "FINDCAR" : c.negocio.nombre || "Mi agencia";
  return {
    name: nombre,
    short_name: nombre.length > 12 ? nombre.slice(0, 12).trim() : nombre,
    description: "Clientes, stock y financiación de tu agencia, en el celular.",
    lang: "es-AR",
    start_url: "/panel",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f5f8fc",
    theme_color: "#0a1426",
    icons: [
      { src: "/fotos/app-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/fotos/app-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/fotos/app-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Stock", url: "/panel#stock", icons: [{ src: "/fotos/app-192.png", sizes: "192x192" }] },
      { name: "Clientes", url: "/panel#clientes", icons: [{ src: "/fotos/app-192.png", sizes: "192x192" }] },
    ],
  };
}
