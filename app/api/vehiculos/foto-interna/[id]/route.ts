import { leerFotoVehiculo } from "@/lib/bd";

// La foto de cualquier vehículo de la agencia del panel (también vendidos y reservados). Va detrás de la sesión:
// no está en la lista pública de lib/acceso.ts. El público usa /api/vehiculos/foto/<id>, que solo sirve autos disponibles.

export async function GET(_: Request, contexto: { params: Promise<{ id: string }> }) {
  const { id } = await contexto.params;
  const foto = await leerFotoVehiculo(id);
  if (!foto) return new Response("No encontrada", { status: 404 });
  return new Response(Buffer.from(foto.datos, "base64"), {
    headers: { "content-type": foto.mime, "cache-control": "private, max-age=3600" },
  });
}
