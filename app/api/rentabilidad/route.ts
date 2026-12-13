import { ErrorPermiso } from "@/lib/agencia-actual";
import { logError } from "@/lib/log";
import { leerRentabilidad } from "@/lib/rentabilidad-bd";

// Solo con el permiso «ver_costos». La agencia sale de la sesión.
export async function GET() {
  try {
    return Response.json({ ok: true, ...(await leerRentabilidad()) });
  } catch (e) {
    if (e instanceof ErrorPermiso) return Response.json({ ok: false, error: e.message, codigo: e.permiso === "sesion" ? "sesion" : "permiso" }, { status: e.permiso === "sesion" ? 401 : 403 });
    logError("en rentabilidad", e);
    return Response.json({ ok: false, error: "Algo ha fallado. Volvé a intentarlo en un momento." }, { status: 500 });
  }
}
