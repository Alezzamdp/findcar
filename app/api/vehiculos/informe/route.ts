import { patenteDeVehiculo } from "@/lib/bd";
import { normalizarPatente, patenteValida, proveedorActual } from "@/lib/informes";

// Informe de dominio o de multas de un vehículo del stock. Es del dueño: pide sesión en modo servidor
// y no está en la lista pública. Con el proveedor demo los datos son de ejemplo y la respuesta lo dice.

const error = (mensaje: string, status = 400) => Response.json({ ok: false, error: mensaje }, { status });

export async function GET(peticion: Request) {
  const url = new URL(peticion.url);
  const id = url.searchParams.get("id") ?? "";
  const tipo = url.searchParams.get("tipo");
  if (tipo !== "dominio" && tipo !== "multas") return error("Pedí «dominio» o «multas»");
  // Con `id` se usa la patente de la ficha del stock; con `patente`, la que se escribe (un auto que no es del stock).
  const escrita = url.searchParams.get("patente");
  let guardada: string | null | undefined;
  if (id) {
    guardada = await patenteDeVehiculo(id);
    if (guardada === undefined) return error("Ese vehículo ya no existe", 404);
  } else if (escrita !== null) {
    guardada = escrita;
  } else {
    return error("Falta el vehículo o la patente");
  }
  const patente = normalizarPatente(guardada ?? "");
  if (!patenteValida(patente)) return error("Cargá la patente del vehículo (por ejemplo AB123CD) para pedir el informe");
  const proveedor = proveedorActual();
  try {
    const resultado = tipo === "dominio" ? await proveedor.dominio(patente) : await proveedor.multas(patente);
    return Response.json({ ok: true, tipo, demo: proveedor.demo, proveedor: proveedor.nombre, resultado });
  } catch {
    return error("No se pudo consultar el informe. Probá de nuevo en un rato.", 502);
  }
}
