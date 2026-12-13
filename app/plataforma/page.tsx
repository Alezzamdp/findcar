import { redirect } from "next/navigation";
import { Marco } from "@/cliente/saas/cuenta";
import { Plataforma } from "@/cliente/saas/plataforma";
import { esPlataforma } from "@/lib/saas";
import { sesionDeLaPeticion } from "@/lib/sesion-saas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Plataforma · FINDCAR", robots: { index: false, follow: false } };
export default async function PaginaPlataforma() {
  const s = await sesionDeLaPeticion();
  if (!s) redirect("/entrar");
  if (!(await esPlataforma(s.u))) redirect("/no-autorizado");
  return (
    <Marco modo="plataforma">
      <Plataforma />
    </Marco>
  );
}
