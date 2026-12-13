import { enAgencia } from "./bd";
import { conTraduccion } from "./saas";

// Uso de IA por agencia. Los tokens son los que informa el proveedor (reales); el costo es una ESTIMACIÓN
// calculada en la base de datos con los precios por millón de tokens que la plataforma haya cargado. Sin precio
// cargado para el modelo el costo queda en 0 y la fila queda marcada como «sin precio»: no se inventa ninguna cifra.

export interface EstadoUsoIa {
  diaUsd: number;
  mesUsd: number;
  limiteDiarioUsd: number | null;
  limiteMensualUsd: number | null;
  bloquear: boolean;
  alertaPct: number;
  enAlerta: boolean;
  superado: boolean;
  /** Si hay que dejar de llamar al modelo ahora mismo. */
  bloqueado: boolean;
  /** Usos de este mes cuyo modelo no tenía precio (su costo no está contado). */
  sinPrecio: number;
}

export async function estadoUsoIa(): Promise<EstadoUsoIa> {
  const [f] = await conTraduccion(() => enAgencia(({ q }) => q.filas<Record<string, unknown>>("SELECT * FROM private.estado_uso_ia()")));
  const n = (v: unknown) => (v == null ? null : Number(v));
  return {
    diaUsd: Number(f.dia_usd), mesUsd: Number(f.mes_usd), limiteDiarioUsd: n(f.limite_diario_usd), limiteMensualUsd: n(f.limite_mensual_usd),
    bloquear: f.bloquear === true, alertaPct: Number(f.alerta_pct), enAlerta: f.en_alerta === true, superado: f.superado === true,
    bloqueado: f.bloqueado === true, sinPrecio: Number(f.sin_precio),
  };
}

export interface UsoIa {
  modelo: string;
  origen?: "asistente" | "copiloto";
  operacion: string;
  tokensEntrada: number;
  tokensSalida: number;
  resultado: "ok" | "error" | "bloqueado";
}

/** Anota un uso de la agencia en curso (con la persona de la sesión, si la hay). */
export async function registrarUsoIa(u: UsoIa): Promise<void> {
  const entero = (n: number) => Math.max(0, Math.min(2_000_000_000, Math.round(Number.isFinite(n) ? n : 0)));
  await enAgencia(({ q }) =>
    q.filas("SELECT private.registrar_uso_ia($1, $2, $3, $4, $5, $6)", [
      u.modelo.slice(0, 120) || "desconocido", u.origen ?? "asistente", u.operacion, entero(u.tokensEntrada), entero(u.tokensSalida), u.resultado,
    ]),
  );
}

/** Los últimos usos de la agencia (para quien tenga ver_uso_ia; si no, RLS devuelve vacío). */
export async function ultimosUsosIa(limite = 50): Promise<{ ts: number; modelo: string; operacion: string; entrada: number; salida: number; costeUsd: number; costeConocido: boolean; resultado: string }[]> {
  const f = await enAgencia(({ q }) =>
    q.filas<{ ts: number; modelo: string; operacion: string; tokens_entrada: number; tokens_salida: number; coste_usd: string; coste_conocido: boolean; resultado: string }>(
      "SELECT ts, modelo, operacion, tokens_entrada, tokens_salida, coste_usd, coste_conocido, resultado FROM uso_ia ORDER BY ts DESC LIMIT $1",
      [Math.min(200, Math.max(1, limite))],
    ),
  );
  return f.map((x) => ({ ts: x.ts, modelo: x.modelo, operacion: x.operacion, entrada: x.tokens_entrada, salida: x.tokens_salida, costeUsd: Number(x.coste_usd), costeConocido: x.coste_conocido, resultado: x.resultado }));
}
