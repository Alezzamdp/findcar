"use client";

import { Panel } from "@/cliente/panel";
import fixtures from "../fixtures.json";
import { instalar } from "../shim";
import type { Bd } from "@/lib/tipos";

instalar();

export default function Pagina() {
  return (
    <>
      <div style={{ background: "#fff6f6", borderBottom: "1px solid #e0b4b4", padding: "6px 12px", fontSize: 13, color: "#5a1a1a" }}>
        <strong>Demo de FINDCAR corriendo en el navegador</strong> · datos ficticios, sin servidor: los cambios se pierden al recargar. WhatsApp, IA y los informes están simulados. Código: github.com/Alezzamdp/findcar
      </div>
      <Panel inicial={fixtures.leads as unknown as Bd} />
    </>
  );
}
