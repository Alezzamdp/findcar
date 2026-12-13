import Link from "next/link";
import { Aviso, CajaAcceso } from "@/cliente/saas/ui";

export const metadata = { title: "Sin acceso · FINDCAR", robots: { index: false, follow: false } };
export default function NoAutorizado() {
  return (
    <CajaAcceso titulo="No tienes acceso a esta pantalla">
      <Aviso tipo="error">Tu rol no permite ver esta sección, o tu acceso a la agencia fue suspendido.</Aviso>
      <p className="mt-4 text-[13px]"><Link className="underline" href="/cuenta">Volver al inicio</Link></p>
    </CajaAcceso>
  );
}
