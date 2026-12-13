// Pantalla de carga mínima: el símbolo se dibuja y el punto late. Sin texto, sin barras.
export function PantallaCarga({ fondo = "claro" }: { fondo?: "claro" | "oscuro" }) {
  const oscuro = fondo === "oscuro";
  return (
    <div role="status" aria-label="Cargando" className={`flex min-h-dvh items-center justify-center ${oscuro ? "bg-tinta" : "bg-fondo"}`}>
      <svg width="56" height="56" viewBox="0 0 120 120" className="anima-latido" style={{ color: oscuro ? "#F4F2EE" : "#0A1426" }} aria-hidden>
        <g fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" className="carga-trazo">
          <path pathLength={1} d="M65.5 65.5 A29 29 0 1 1 65.5 22.5" />
          <path pathLength={1} d="M66 66 L104 104" />
          <path pathLength={1} d="M84 84 L95 73" />
          <path pathLength={1} d="M96 96 L107 85" />
        </g>
        <circle cx="44" cy="44" r="6.5" fill="#E7222E" className="carga-punto" />
      </svg>
    </div>
  );
}

/** Versión pequeña para dentro de una tarjeta o sección. */
export function CargandoSeccion() {
  return (
    <div role="status" aria-label="Cargando" className="flex justify-center py-10">
      <svg width="28" height="28" viewBox="0 0 120 120" className="anima-latido" aria-hidden>
        <circle cx="60" cy="60" r="44" fill="none" stroke="#D9E0EB" strokeWidth="10" />
        <circle cx="60" cy="60" r="44" fill="none" stroke="#1F6FE5" strokeWidth="10" strokeLinecap="round" strokeDasharray="70 210" className="origin-center animate-spin" style={{ animationDuration: "0.9s" }} />
      </svg>
    </div>
  );
}
