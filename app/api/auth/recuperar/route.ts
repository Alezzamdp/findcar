import { recuperar } from "@/lib/auth-saas";
import { baseUrl, cuerpo, json, manejar, texto } from "@/lib/ruta-saas";

// Siempre la misma respuesta, exista o no la cuenta. El enlace solo se muestra con AUTH_MOSTRAR_ENLACES=1
// (demos sin correo): en cualquier otro caso tiene que mandarlo un proveedor de correo.
export async function POST(req: Request) {
  return manejar(async () => {
    const c = await cuerpo(req);
    const base = baseUrl(req);
    const r = await recuperar(texto(c.email, 254), `${base}/restablecer`);
    const mostrar = process.env.AUTH_MOSTRAR_ENLACES === "1" && r.tokenLocal;
    return json({
      ok: true,
      mensaje: "Si el correo tiene una cuenta, recibirás un enlace para elegir una contraseña nueva.",
      ...(mostrar ? { enlaceDePrueba: `${base}/restablecer?token=${encodeURIComponent(r.tokenLocal!)}` } : {}),
    });
  });
}
