import {
  agregarEventoVehiculo,
  agregarFotoVehiculo,
  borrarEventoVehiculo,
  borrarFotoVehiculo,
  borrarVehiculo,
  cambiarEstadoVehiculo,
  crearVehiculo,
  editarVehiculo,
  leerVehiculos,
  patenteDeVehiculo,
} from "@/lib/bd";
import { ErrorPermiso } from "@/lib/agencia-actual";
import { log } from "@/lib/log";
import { esEstadoVehiculo, esGravedad, esTipoEvento, esTipoSinImporte } from "@/lib/vehiculos";

// Stock de vehículos y su ficha histórica. Una sola ruta: GET lo lee todo y POST lleva una `accion`.

const error = (mensaje: string, status = 400) => Response.json({ ok: false, error: mensaje }, { status });

const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

/** Un entero ≥ 0 o null. `undefined` si no vino el campo. */
function entero(v: unknown): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(/[.\s]/g, ""));
  return Number.isInteger(n) && n >= 0 && n < 2_000_000_000 ? n : Number.NaN;
}

export async function GET() {
  return Response.json(await leerVehiculos(), { headers: { "Cache-Control": "no-store" } });
}

/** Sin el permiso, la respuesta es un 403 claro: nunca se ignora en silencio lo que no se pudo guardar. */
export async function POST(request: Request) {
  try {
    return await procesarAccion(request);
  } catch (e) {
    if (e instanceof ErrorPermiso) return error(e.message, 403);
    // Datos no válidos que la capa de datos rechaza (origen, porcentajes, vendedor de otra agencia): un 400 claro, no un 500.
    if (e instanceof Error && /^(Esa persona|Origen no|El porcentaje)/.test(e.message)) return error(e.message);
    throw e;
  }
}

async function procesarAccion(request: Request) {
  const c = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!c || typeof c.accion !== "string") return error("Falta la acción");
  const id = typeof c.id === "string" ? c.id : "";

  switch (c.accion) {
    case "crear": {
      const marca = texto(c.marca, 60);
      const modelo = texto(c.modelo, 60);
      if (!marca || !modelo) return error("Poné al menos la marca y el modelo");
      const anio = entero(c.anio);
      const km = entero(c.km);
      const precio = entero(c.precio);
      if ([anio, km, precio].some((n) => Number.isNaN(n))) return error("Año, kilómetros y precio tienen que ser números");
      if (typeof anio === "number" && (anio < 1950 || anio > new Date().getFullYear() + 1)) return error("El año no parece correcto");
      const nuevo = await crearVehiculo({
        marca,
        modelo,
        version: texto(c.version, 80) ?? undefined,
        anio: anio ?? undefined,
        km: km ?? undefined,
        color: texto(c.color, 40) ?? undefined,
        patente: texto(c.patente, 12)?.toUpperCase().replace(/\s+/g, "") ?? undefined,
        chasis: texto(c.chasis, 30)?.toUpperCase() ?? undefined,
        motor: texto(c.motor, 30)?.toUpperCase() ?? undefined,
        precio: precio ?? undefined,
        moneda: c.moneda === "USD" ? "USD" : "ARS",
        notas: texto(c.notas, 500) ?? undefined,
      });
      log(`Vehículo dado de alta: ${marca} ${modelo}`);
      return Response.json({ ok: true, id: nuevo });
    }

    case "editar": {
      const precio = entero(c.precio);
      const km = entero(c.km);
      const costo = c.costo === undefined ? undefined : entero(c.costo);
      if ([precio, km, costo].some((n) => n !== undefined && Number.isNaN(n))) return error("El precio, el costo y los kilómetros tienen que ser números");
      let ingreso: number | undefined;
      if (c.ingreso !== undefined) {
        const t = typeof c.ingreso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.ingreso) ? Date.parse(`${c.ingreso}T12:00:00`) : Number.NaN;
        if (Number.isNaN(t) || t > Date.now() + 86_400_000) return error("La fecha de ingreso tiene que ser un día que ya pasó (AAAA-MM-DD)");
        ingreso = t;
      }
      const precioReal = c.precioVentaReal === undefined ? undefined : entero(c.precioVentaReal);
      const comisionV = c.comisionVendedor === undefined ? undefined : entero(c.comisionVendedor);
      const pctInv = c.participacionInversorPct === undefined ? undefined : entero(c.participacionInversorPct);
      const pctCons = c.comisionConsignacionPct === undefined ? undefined : entero(c.comisionConsignacionPct);
      if ([precioReal, comisionV, pctInv, pctCons].some((n) => n !== undefined && Number.isNaN(n))) return error("Los importes y porcentajes tienen que ser números");
      if ([pctInv, pctCons].some((n) => typeof n === "number" && n > 100)) return error("El porcentaje va de 0 a 100");
      if (c.propiedad !== undefined && !["propio", "consignacion", "inversor", "permuta"].includes(c.propiedad as string)) return error("Origen no válido");
      if (c.vendedorId !== undefined && c.vendedorId !== null && typeof c.vendedorId !== "string") return error("Vendedor no válido");
      const ok = await editarVehiculo(id, {
        precio,
        ...(c.vendedorId !== undefined ? { vendedorId: c.vendedorId as string | null } : {}),
        ...(precioReal !== undefined ? { precioVentaReal: precioReal } : {}),
        ...(comisionV !== undefined ? { comisionVendedor: comisionV } : {}),
        ...(pctInv !== undefined ? { participacionInversorPct: pctInv } : {}),
        ...(pctCons !== undefined ? { comisionConsignacionPct: pctCons } : {}),
        ...(c.propiedad !== undefined ? { propiedad: c.propiedad as "propio" } : {}),
        km,
        ...(costo !== undefined ? { costo } : {}),
        ...(ingreso !== undefined ? { ingreso } : {}),
        ...(c.moneda === "USD" || c.moneda === "ARS" ? { moneda: c.moneda } : {}),
        ...(c.notas !== undefined ? { notas: texto(c.notas, 500) } : {}),
        ...(c.patente !== undefined ? { patente: texto(c.patente, 12)?.toUpperCase().replace(/\s+/g, "") ?? null } : {}),
        ...(c.chasis !== undefined ? { chasis: texto(c.chasis, 30)?.toUpperCase() ?? null } : {}),
        ...(c.motor !== undefined ? { motor: texto(c.motor, 30)?.toUpperCase() ?? null } : {}),
      });
      return ok ? Response.json({ ok: true }) : error("Ese vehículo ya no existe", 404);
    }

    case "estado": {
      if (!esEstadoVehiculo(c.estado)) return error("Estado desconocido");
      if ((await patenteDeVehiculo(id)) === undefined) return error("Ese vehículo ya no existe", 404);
      await cambiarEstadoVehiculo(id, c.estado);
      return Response.json({ ok: true });
    }

    case "foto": {
      const r = typeof c.dataUrl === "string" ? await agregarFotoVehiculo(id, c.dataUrl) : { error: "Falta la foto" };
      return "error" in r ? error(r.error) : Response.json({ ok: true, id: r.id });
    }

    case "borrar-foto":
      return typeof c.fotoId === "string" && (await borrarFotoVehiculo(c.fotoId)) ? Response.json({ ok: true }) : error("Esa foto ya no existe", 404);

    case "borrar":
      return (await borrarVehiculo(id)) ? Response.json({ ok: true }) : error("Ese vehículo ya no existe", 404);

    case "evento": {
      if (!esTipoEvento(c.tipo)) return error("Elegí el tipo de registro");
      const titulo = texto(c.titulo, 120);
      if (!titulo) return error("Poné un título para el registro");
      const fecha = texto(c.fecha, 10) ?? new Date().toISOString().slice(0, 10);
      const km = entero(c.km);
      const monto = entero(c.monto);
      if ([km, monto].some((n) => Number.isNaN(n))) return error("Los kilómetros y el monto tienen que ser números");
      // Lo cobrado por la venta NO es un gasto: se carga como «Precio real de venta» en Rentabilidad. Si no, inflaría el costo del auto.
      if (esTipoSinImporte(c.tipo) && monto !== undefined && monto !== null) {
        return error("Ese tipo de registro no lleva importe de gasto. El precio de venta va en Rentabilidad (precio real de venta).");
      }
      const ok = await agregarEventoVehiculo(id, {
        tipo: c.tipo,
        fecha,
        km: km ?? null,
        titulo,
        detalle: texto(c.detalle, 600),
        gravedad: esGravedad(c.gravedad) ? c.gravedad : null,
        monto: monto ?? null,
      });
      return ok ? Response.json({ ok: true }) : error("No se pudo guardar el registro (revisá la fecha)", 400);
    }

    case "borrar-evento":
      return (await borrarEventoVehiculo(typeof c.eventoId === "string" ? c.eventoId : ""))
        ? Response.json({ ok: true })
        : error("Ese registro ya no existe", 404);

    default:
      return error("Acción desconocida");
  }
}
