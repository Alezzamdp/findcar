import { ErrorPermiso } from "@/lib/agencia-actual";
import { CATALOGO_DOCUMENTOS } from "@/lib/documentacion";
import { ErrorDocumentacion, guardarDocumento, leerDocumentos } from "@/lib/documentacion-bd";
import { logError } from "@/lib/log";

// Documentación de cada auto. Hoy es un registro manual: NO consulta ningún registro oficial ni proveedor (no hay integración).
const json = (o: unknown, status = 200) => Response.json(o, { status });

async function manejar(f: () => Promise<Response>): Promise<Response> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErrorPermiso) return json({ ok: false, error: e.message, codigo: e.permiso === "sesion" ? "sesion" : "permiso" }, e.permiso === "sesion" ? 401 : 403);
    if (e instanceof ErrorDocumentacion) return json({ ok: false, error: e.message }, 400);
    logError("en documentación", e);
    return json({ ok: false, error: "Algo ha fallado. Volvé a intentarlo en un momento." }, 500);
  }
}

export async function GET(req: Request) {
  return manejar(async () => {
    const v = new URL(req.url).searchParams.get("vehiculo");
    return json({ ok: true, catalogo: CATALOGO_DOCUMENTOS, documentos: await leerDocumentos(v ? v.slice(0, 80) : undefined) });
  });
}

const texto = (v: unknown) => (v === undefined ? undefined : v === null ? null : typeof v === "string" ? v : undefined);

export async function POST(req: Request) {
  return manejar(async () => {
    const c = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!c || typeof c.vehiculoId !== "string" || typeof c.tipo !== "string") return json({ ok: false, error: "Pedido no válido" }, 400);
    let costo: number | null | undefined;
    if (c.costo !== undefined) {
      costo = c.costo === null || c.costo === "" ? null : Number(String(c.costo).replace(/[.\s]/g, ""));
      if (costo !== null && !Number.isInteger(costo)) return json({ ok: false, error: "El costo tiene que ser un número" }, 400);
    }
    await guardarDocumento(c.vehiculoId.slice(0, 80), c.tipo, {
      ...(c.estado !== undefined ? { estado: c.estado as never } : {}),
      proveedor: texto(c.proveedor),
      resultado: texto(c.resultado),
      observaciones: texto(c.observaciones),
      responsableId: c.responsableId === undefined ? undefined : typeof c.responsableId === "string" && c.responsableId ? c.responsableId : null,
      ...(costo !== undefined ? { costo } : {}),
    });
    return json({ ok: true });
  });
}
