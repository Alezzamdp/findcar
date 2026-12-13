import { ErrorPermiso } from "@/lib/agencia-actual";
import { ErrorPublicacion, cerrarPublicacion, crearCampaniaMeta, guardarReglas, leerPanel, pausarCampania, publicarEnMercadoLibre, vistaPrevia } from "@/lib/publicaciones-bd";
import { logError } from "@/lib/log";

// Publicaciones y campañas. Hoy TODO es simulado: la respuesta lo dice siempre (`simulado: true`) y no se llama
// a Mercado Libre ni a Meta. La agencia y el usuario salen de la sesión; el cuerpo solo trae el vehículo y los datos.

const json = (o: unknown, status = 200) => Response.json(o, { status });

async function manejar(f: () => Promise<Response>): Promise<Response> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ErrorPermiso) return json({ ok: false, error: e.message, codigo: e.permiso === "sesion" ? "sesion" : "permiso" }, e.permiso === "sesion" ? 401 : 403);
    if (e instanceof ErrorPublicacion) return json({ ok: false, error: e.message }, 400);
    logError("en publicaciones", e);
    return json({ ok: false, error: "Algo ha fallado. Volvé a intentarlo en un momento." }, 500);
  }
}

const texto = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

export async function GET() {
  return manejar(async () => json({ ok: true, ...(await leerPanel()) }));
}

export async function POST(req: Request) {
  return manejar(async () => {
    const c = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!c || typeof c !== "object") return json({ ok: false, error: "Pedido no válido" }, 400);
    switch (texto(c.accion, 30)) {
      case "vista-previa":
        return json({ ok: true, simulado: true, textos: await vistaPrevia(texto(c.vehiculoId, 80)) });
      case "publicar-ml":
        return json({ ok: true, ...(await publicarEnMercadoLibre(texto(c.vehiculoId, 80))) });
      case "campania":
        return json({
          ok: true,
          ...(await crearCampaniaMeta(texto(c.vehiculoId, 80), { objetivo: texto(c.objetivo, 20), presupuestoDiario: Number(c.presupuestoDiario), dias: Number(c.dias) })),
        });
      case "pausar":
        await pausarCampania(texto(c.id, 80));
        return json({ ok: true });
      case "cerrar":
        await cerrarPublicacion(texto(c.id, 80));
        return json({ ok: true });
      case "reglas":
        await guardarReglas({
          presupuestoDiarioMaximo: Number(c.presupuestoDiarioMaximo),
          gastoTotalMaximo: Number(c.gastoTotalMaximo),
          diasMaximos: Number(c.diasMaximos),
          autoActivar: c.autoActivar === true,
        });
        return json({ ok: true });
      default:
        return json({ ok: false, error: "Acción no válida" }, 400);
    }
  });
}
