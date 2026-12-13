import { redirect } from "next/navigation";
import { Marco } from "@/cliente/saas/cuenta";
import { sesionDeLaPeticion } from "@/lib/sesion-saas";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mi agencia · FINDCAR", robots: { index: false, follow: false } };
export default async function LayoutCuenta({ children }: { children: React.ReactNode }) {
  const s = await sesionDeLaPeticion();
  if (!s) redirect("/entrar");
  if (!s.a) redirect("/agencias");
  return <Marco modo="agencia">{children}</Marco>;
}
