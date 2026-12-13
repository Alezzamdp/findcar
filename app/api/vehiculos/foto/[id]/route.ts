import { leerFotoPublica } from "@/lib/bd";

// La imagen de una foto de vehículo. Es lo único de Stock que ve el público (el catálogo): solo fotos de autos disponibles, nada del historial. Las del panel van por /foto-interna.

export async function GET(_: Request, contexto: { params: Promise<{ id: string }> }) {
  const { id } = await contexto.params;
  const foto = await leerFotoPublica(id);
  if (!foto) return new Response("No encontrada", { status: 404 });
  return new Response(Buffer.from(foto.datos, "base64"), {
    headers: { "content-type": foto.mime, "cache-control": "public, max-age=31536000, immutable" },
  });
}
