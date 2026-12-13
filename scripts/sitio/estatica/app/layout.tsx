import type { Metadata, Viewport } from "next";
import { DM_Mono, Inter_Tight, Jost } from "next/font/google";
import Script from "next/script";
import "./globals.css";

const interTight = Inter_Tight({ subsets: ["latin"], weight: ["300", "400", "500", "600"], variable: "--fuente-inter" });
const jost = Jost({ subsets: ["latin"], weight: ["400", "500"], variable: "--fuente-jost" });
const dmMono = DM_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--fuente-mono" });

export const viewport: Viewport = { themeColor: "#0a1426" };
export const metadata: Metadata = { title: "FINDCAR · demo en el navegador", description: "CRM para agencias de autos corriendo en el navegador, con datos ficticios." };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={`${interTight.variable} ${dmMono.variable} ${jost.variable}`} suppressHydrationWarning>
      <body>
        <Script id="tema" strategy="beforeInteractive">{"try{if(localStorage.getItem('tema')==='oscuro')document.documentElement.classList.add('oscuro')}catch(e){}"}</Script>
        {children}
      </body>
    </html>
  );
}
