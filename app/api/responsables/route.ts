import { ErrorPermiso } from "@/lib/agencia-actual";
import { logError } from "@/lib/log";
import { ErrorResponsable, asignarResponsable, leerEquipoBasico, leerResponsables } from "@/lib/responsables-bd";

// Quién lleva a cada cliente. La agencia sale de la sesión; solo se puede asignar a integrantes de esa agencia.
const json = (o: unknown, status = 200) => Response.json(o, { status });

async function manejar(f: () => Promise<Response>): Promise<Response> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErrorPermiso) return json({ ok: false, error: e.message, codigo: e.permiso === "sesion" ? "sesion" : "permiso" }, e.permiso === "sesion" ? 401 : 403);
    if (e instanceof ErrorResponsable) return json({ ok: false, error: e.message }, 400);
    logError("en responsables", e);
    return json({ ok: false, error: "Algo ha fallado. Volvé a intentarlo en un momento." }, 500);
  }
}

export async function GET() {
  return manejar(async () => json({ ok: true, equipo: await leerEquipoBasico(), responsables: await leerResponsables() }));
}

export async function POST(req: Request) {
  return manejar(async () => {
    const c = (await req.json().catch(() => null)) as { leadId?: unknown; usuarioId?: unknown } | null;
    if (!c || typeof c.leadId !== "string" || (c.usuarioId !== null && typeof c.usuarioId !== "string")) return json({ ok: false, error: "Pedido no válido" }, 400);
    await asignarResponsable(c.leadId.slice(0, 120), c.usuarioId as string | null);
    return json({ ok: true });
  });
}
