import { restablecer } from "@/lib/auth-saas";
import { cuerpo, json, manejar, texto } from "@/lib/ruta-saas";

export async function POST(req: Request) {
  return manejar(async () => {
    const c = await cuerpo(req);
    await restablecer(texto(c.token || c.accessToken, 4000), texto(c.clave, 300));
    return json({ ok: true, destino: "/entrar" });
  });
}
