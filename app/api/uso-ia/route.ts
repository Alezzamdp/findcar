import { estadoUsoIa, ultimosUsosIa } from "@/lib/uso-ia";
import { json, manejar } from "@/lib/ruta-saas";

export async function GET() {
  return manejar(async () => json({ ok: true, estado: await estadoUsoIa(), usos: await ultimosUsosIa(30) }));
}
