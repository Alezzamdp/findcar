import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Invitacion } from "@/cliente/saas/acceso";
import { infoInvitacion } from "@/lib/saas";
import { COOKIE_SESION, leerSesionSaas } from "@/lib/sesion-saas";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Invitación · FINDCAR", robots: { index: false, follow: false } };

export default async function PaginaInvitacion({ searchParams }: PageProps<"/invitacion">) {
  const p = await searchParams;
  const token = typeof p.token === "string" ? p.token : "";
  const info = token ? await infoInvitacion(token).catch(() => null) : null;
  const sesion = leerSesionSaas((await cookies()).get(COOKIE_SESION)?.value);
  return (
    <Invitacion
      datos={info ? { token, agencia: info.agencia, email: info.email, rol: info.rol, estado: info.estado, cuentaExiste: info.cuentaExiste, conSesion: !!sesion } : null}
    />
  );
}
