import { redirect } from "next/navigation";
import { Selector } from "@/cliente/saas/cuenta";
import { sesionDeLaPeticion } from "@/lib/sesion-saas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Elegir agencia · FINDCAR", robots: { index: false, follow: false } };
export default async function PaginaAgencias() {
  if (!(await sesionDeLaPeticion())) redirect("/entrar");
  return <Selector />;
}
