import { createHmac, createPublicKey, createVerify, timingSafeEqual, type JsonWebKey as JwkNode } from "node:crypto";

// Verificación de los JWT de Supabase Auth, sin dependencias: HS256 (secreto compartido del proyecto) y
// ES256/RS256 (claves públicas del JWKS). El algoritmo lo decide la CLAVE que tenemos configurada, nunca la
// cabecera del token: así ni «alg: none» ni usar la clave pública como secreto HMAC sirven para falsificar.
// ESTO NO SE HA PROBADO CONTRA UN SUPABASE REAL (spike S8): solo contra tokens firmados en las pruebas.

export interface ClavesJwt {
  /** El secreto JWT del proyecto (HS256). */
  secretoHs256?: string;
  /** Las claves públicas de `/auth/v1/.well-known/jwks.json`. */
  jwks?: (JwkNode & { kid?: string; alg?: string })[];
}

export interface OpcionesJwt {
  ahora?: number;
  /** Por defecto «authenticated», el que pone Supabase a los usuarios con sesión. */
  audiencia?: string;
  /** Si se da, el `iss` tiene que coincidir (https://<proyecto>.supabase.co/auth/v1). */
  emisor?: string;
}

export interface IdentidadJwt {
  authId: string;
  email: string;
  emailConfirmado: boolean;
  expira: number;
}

const b64 = (s: string) => Buffer.from(s, "base64url");

/** Devuelve la identidad si el token es válido; null si no (sin explicar por qué: no es información para quien ataca). */
export function verificarJwt(token: string, claves: ClavesJwt, opciones: OpcionesJwt = {}): IdentidadJwt | null {
  try {
    const partes = token.split(".");
    if (partes.length !== 3 || partes.some((p) => !p)) return null;
    const [h, p, s] = partes;
    const cabecera = JSON.parse(b64(h).toString("utf8")) as { alg?: string; kid?: string };
    const datos = `${h}.${p}`;
    const firma = b64(s);
    let valida = false;
    if (cabecera.alg === "HS256" && claves.secretoHs256) {
      const esperada = createHmac("sha256", claves.secretoHs256).update(datos).digest();
      valida = esperada.length === firma.length && timingSafeEqual(esperada, firma);
    } else if ((cabecera.alg === "ES256" || cabecera.alg === "RS256") && claves.jwks?.length) {
      const candidatas = claves.jwks.filter((k) => (!cabecera.kid || k.kid === cabecera.kid) && (!k.alg || k.alg === cabecera.alg));
      for (const k of candidatas) {
        if (cabecera.alg === "ES256" && k.kty !== "EC") continue;
        if (cabecera.alg === "RS256" && k.kty !== "RSA") continue;
        const publica = createPublicKey({ key: k, format: "jwk" });
        const v = createVerify(cabecera.alg === "ES256" ? "SHA256" : "RSA-SHA256");
        v.update(datos);
        const ok = cabecera.alg === "ES256" ? v.verify({ key: publica, dsaEncoding: "ieee-p1363" }, firma) : v.verify(publica, firma);
        if (ok) {
          valida = true;
          break;
        }
      }
    }
    if (!valida) return null;

    const c = JSON.parse(b64(p).toString("utf8")) as Record<string, unknown>;
    const ahora = Math.floor((opciones.ahora ?? Date.now()) / 1000);
    if (typeof c.exp !== "number" || c.exp <= ahora) return null;
    if (typeof c.nbf === "number" && c.nbf > ahora + 5) return null;
    const aud = c.aud;
    const esperadaAud = opciones.audiencia ?? "authenticated";
    if (!(aud === esperadaAud || (Array.isArray(aud) && aud.includes(esperadaAud)))) return null;
    if (opciones.emisor && c.iss !== opciones.emisor) return null;
    if (typeof c.sub !== "string" || !/^[0-9a-f-]{36}$/i.test(c.sub)) return null;
    if (typeof c.email !== "string" || !c.email) return null;
    const meta = (c.user_metadata ?? {}) as Record<string, unknown>;
    return { authId: c.sub, email: c.email.toLowerCase(), emailConfirmado: meta.email_verified === true || typeof c.email_confirmed_at === "string", expira: c.exp * 1000 };
  } catch {
    return null;
  }
}
