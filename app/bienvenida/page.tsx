import { redirect } from "next/navigation";
import { Bienvenida } from "@/cliente/saas/cuenta";
import { sesionDeLaPeticion } from "@/lib/sesion-saas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Bienvenida · FINDCAR", robots: { index: false, follow: false } };
export default async function PaginaBienvenida() {
  if (!(await sesionDeLaPeticion())) redirect("/entrar");
  return <Bienvenida />;
}
