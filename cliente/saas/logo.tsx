// La marca FINDCAR (logo de Find Car): símbolo de una C con forma de llave y lupa, y el logotipo con tipografía Jost.
// Sirve en servidor y en cliente.

/** El símbolo solo, sin fondo. `claro` lo pinta para fondos oscuros. */
export function Simbolo({ tamano = 32, claro = false, className }: { tamano?: number; claro?: boolean; className?: string }) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 120 120" role="img" aria-label="FINDCAR" className={className} style={{ color: claro ? "#F4F2EE" : "#0A1426" }}>
      <g fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M65.5 65.5 A29 29 0 1 1 65.5 22.5" />
        <path d="M66 66 L104 104" />
        <path d="M84 84 L95 73" />
        <path d="M96 96 L107 85" />
      </g>
      <circle cx="44" cy="44" r="6.5" fill="#E7222E" />
    </svg>
  );
}

export const Isotipo = Simbolo;

export function Logotipo({ tamano = 28, claro = false }: { tamano?: number; claro?: boolean }) {
  return (
    <span className="inline-flex items-center gap-3">
      <Simbolo tamano={tamano} claro={claro} />
      <span className={`font-[family-name:var(--fuente-jost)] text-[17px] leading-none font-medium tracking-[0.32em] ${claro ? "text-[#F4F2EE]" : "text-tinta"}`}>FIND CAR</span>
    </span>
  );
}
