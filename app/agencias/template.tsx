// Transición suave entre secciones: cada cambio de ruta entra con un fundido corto.
export default function Plantilla({ children }: { children: React.ReactNode }) {
  return <div className="anima-aparecer">{children}</div>;
}
