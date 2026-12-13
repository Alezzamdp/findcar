import { entrar, ERROR_CREDENCIALES } from "@/lib/auth-saas";
import { abrirSesion, cuerpo, ipDe, json, manejar, texto } from "@/lib/ruta-saas";

export async function POST(req: Request) {
  return manejar(async () => {
    const c = await cuerpo(req);
    const id = await entrar(texto(c.email, 254), texto(c.clave, 300), ipDe(req));
    if (!id) return json({ ok: false, error: ERROR_CREDENCIALES }, 401);
    const { cookie, destino } = await abrirSesion(id);
    return json({ ok: true, destino }, 200, { "Set-Cookie": cookie });
  });
}
