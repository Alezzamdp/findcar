import type { Metadata, Viewport } from "next";
import { DM_Mono, Inter_Tight, Jost } from "next/font/google";
import { connection } from "next/server";
import Script from "next/script";
import type { CSSProperties } from "react";
import { modoSaas } from "@/lib/agencia-actual";
import { colorTexto } from "@/lib/configuracion";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { RegistrarApp } from "@/cliente/registrar-app";
import "./globals.css";

const interTight = Inter_Tight({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600"],
  variable: "--fuente-inter",
});

const jost = Jost({ subsets: ["latin"], weight: ["400", "500"], variable: "--fuente-jost" });

const dmMono = DM_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--fuente-mono",
});

export const viewport: Viewport = { themeColor: "#0a1426", viewportFit: "cover" };

const COLOR_VALIDO = /^#[0-9a-fA-F]{6}$/;

export async function generateMetadata(): Promise<Metadata> {
  // En ejecución, no al compilar: el nombre y el logo se cambian en Ajustes sin volver a compilar.
  await connection();
  const c = await configuracionParaPintar();
  if (modoSaas()) {
    return {
      title: { default: "FINDCAR · Plataforma para agencias de autos", template: "%s" },
      description: "FINDCAR: CRM, stock, clientes y financiación para agencias de vehículos, con asistente de IA.",
      applicationName: "FINDCAR",
      icons: { icon: "/icono.svg", apple: "/fotos/app-180.png" },
      appleWebApp: { capable: true, title: "FINDCAR", statusBarStyle: "black-translucent" },
    };
  }
  const logo = c.negocio.logoUrl?.startsWith("/api/logo?") ? c.negocio.logoUrl : null;
  return {
    title: c.negocio.nombre,
    description: "Contesta a tus clientes por WhatsApp en segundos, les da cita y te avisa cuando te toca a ti.",
    applicationName: "CRM de WhatsApp con IA",
    icons: { icon: logo ?? "/icono.svg", apple: "/fotos/app-180.png" },
    appleWebApp: { capable: true, title: c.negocio.nombre, statusBarStyle: "black-translucent" },
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  await connection();
  const c = await configuracionParaPintar();
  // El color del negocio pinta los acentos de marca; cualquier otra cosa deja el verde clásico.
  const color = modoSaas() ? null : c.negocio.color;
  const estilo =
    color && COLOR_VALIDO.test(color) ? ({ "--color-marca": color, "--color-marca-texto": colorTexto(color) } as CSSProperties) : undefined;

  return (
    <html lang="es" className={`${interTight.variable} ${dmMono.variable} ${jost.variable}`} style={estilo} suppressHydrationWarning>
      <body>
        <Script id="tema" strategy="beforeInteractive">{"try{if(localStorage.getItem('tema')==='oscuro')document.documentElement.classList.add('oscuro')}catch(e){}"}</Script>
        <RegistrarApp />
        {children}
      </body>
    </html>
  );
}
