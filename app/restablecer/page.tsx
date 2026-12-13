import { Restablecer } from "@/cliente/saas/acceso";

export const metadata = { title: "Nueva contraseña · FINDCAR", robots: { index: false, follow: false } };
export default async function PaginaRestablecer({ searchParams }: PageProps<"/restablecer">) {
  const p = await searchParams;
  return <Restablecer token={typeof p.token === "string" ? p.token : null} />;
}
