// Acceso a datos de Publicaciones y campañas. La agencia y el usuario salen siempre del ámbito de la sesión;
// los límites de gasto se validan acá (servidor) y la base los protege con RLS (migración 0013).

import { ErrorPermiso, exigir } from "./agencia-actual";
import { enAgencia, leerVehiculos } from "./bd";
import { conectores } from "./conectores-publicidad";
import {
  REGLAS_POR_DEFECTO,
  claveIdempotencia,
  esObjetivo,
  faltantesParaPublicar,
  generarTextos,
  validarCampania,
  type Canal,
  type ObjetivoCampania,
  type ReglasAgencia,
} from "./publicaciones";

export class ErrorPublicacion extends Error {}

export interface FilaPublicacion {
  id: string; vehiculoId: string; canal: Canal; estado: string; idExterno: string; enlace: string | null;
  simulado: boolean; titulo: string; creadoEn: number;
}
export interface FilaCampania {
  id: string; vehiculoId: string; objetivo: ObjetivoCampania; presupuestoDiario: number; dias: number;
  estado: string; idExterno: string; simulado: boolean; creadoEn: number;
}
export interface FilaOperacion { id: string; vehiculoId: string | null; tipo: string; detalle: string; simulado: boolean; ts: number }

const id = () => crypto.randomUUID();

async function registrar(q: { ejecutar: (s: string, p: unknown[]) => Promise<unknown> }, ag: string, usuario: string | null, vehiculoId: string | null, tipo: string, detalle: string) {
  await q.ejecutar(
    "INSERT INTO publicidad_operaciones (agencia_id, id, vehiculo_id, tipo, detalle, usuario_id, simulado, ts) VALUES ($1,$2,$3,$4,$5,$6,true,$7)",
    [ag, id(), vehiculoId, tipo, detalle.slice(0, 500), usuario, Date.now()],
  );
}

export async function leerReglas(): Promise<ReglasAgencia> {
  return enAgencia(async ({ q, ag }) => {
    const r = await q.filas<{ presupuesto_diario_max: number; gasto_total_max: number; dias_max: number; auto_activar: boolean }>(
      "SELECT presupuesto_diario_max, gasto_total_max, dias_max, auto_activar FROM publicidad_reglas WHERE agencia_id = $1",
      [ag],
    );
    if (r.length === 0) return REGLAS_POR_DEFECTO;
    return { presupuestoDiarioMaximo: r[0].presupuesto_diario_max, gastoTotalMaximo: r[0].gasto_total_max, diasMaximos: r[0].dias_max, autoActivar: r[0].auto_activar };
  });
}

const entero = (n: unknown, max: number): number => {
  const v = Number(n);
  if (!Number.isInteger(v) || v < 0 || v > max) throw new ErrorPublicacion("Los límites tienen que ser números enteros válidos");
  return v;
};

/** Solo quien puede configurar la agencia autoriza límites de gasto. Queda registrado quién y cuándo. */
export async function guardarReglas(r: ReglasAgencia): Promise<void> {
  const ok = {
    presupuestoDiarioMaximo: entero(r.presupuestoDiarioMaximo, 100_000_000),
    gastoTotalMaximo: entero(r.gastoTotalMaximo, 1_000_000_000),
    diasMaximos: entero(r.diasMaximos, 365),
    autoActivar: r.autoActivar === true,
  };
  await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    await q.ejecutar(
      `INSERT INTO publicidad_reglas (agencia_id, presupuesto_diario_max, gasto_total_max, dias_max, auto_activar, autorizado_por, actualizado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (agencia_id) DO UPDATE SET presupuesto_diario_max = $2, gasto_total_max = $3, dias_max = $4, auto_activar = $5, autorizado_por = $6, actualizado_en = $7`,
      [ag, ok.presupuestoDiarioMaximo, ok.gastoTotalMaximo, ok.diasMaximos, ok.autoActivar, ambito.usuarioId, Date.now()],
    );
    await registrar(q, ag, ambito.usuarioId, null, "reglas", `Límites: ${ok.presupuestoDiarioMaximo}/día, ${ok.gastoTotalMaximo} total, ${ok.diasMaximos} días`);
  });
}

export async function leerPanel(): Promise<{ reglas: ReglasAgencia; publicaciones: FilaPublicacion[]; campanias: FilaCampania[]; operaciones: FilaOperacion[]; simulado: true }> {
  const reglas = await leerReglas();
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    const [p, c, o] = await Promise.all([
      q.filas<Record<string, unknown>>("SELECT * FROM publicaciones WHERE agencia_id = $1 ORDER BY creado_en DESC", [ag]),
      q.filas<Record<string, unknown>>("SELECT * FROM campanias WHERE agencia_id = $1 ORDER BY creado_en DESC", [ag]),
      q.filas<Record<string, unknown>>("SELECT * FROM publicidad_operaciones WHERE agencia_id = $1 ORDER BY ts DESC LIMIT 50", [ag]),
    ]);
    return {
      reglas,
      simulado: true as const,
      publicaciones: p.map((x) => ({ id: String(x.id), vehiculoId: String(x.vehiculo_id), canal: x.canal as Canal, estado: String(x.estado), idExterno: String(x.id_externo), enlace: (x.enlace as string) ?? null, simulado: !!x.simulado, titulo: String(x.titulo), creadoEn: Number(x.creado_en) })),
      campanias: c.map((x) => ({ id: String(x.id), vehiculoId: String(x.vehiculo_id), objetivo: x.objetivo as ObjetivoCampania, presupuestoDiario: Number(x.presupuesto_diario), dias: Number(x.dias), estado: String(x.estado), idExterno: String(x.id_externo), simulado: !!x.simulado, creadoEn: Number(x.creado_en) })),
      operaciones: o.map((x) => ({ id: String(x.id), vehiculoId: (x.vehiculo_id as string) ?? null, tipo: String(x.tipo), detalle: String(x.detalle), simulado: !!x.simulado, ts: Number(x.ts) })),
    };
  });
}

async function vehiculoPublicable(vehiculoId: string) {
  const { vehiculos } = await leerVehiculos();
  const v = vehiculos.find((x) => x.id === vehiculoId);
  if (!v) throw new ErrorPublicacion("Ese vehículo no existe");
  const faltan = faltantesParaPublicar(v, v.fotos.length);
  if (faltan.length) throw new ErrorPublicacion(`Falta completar la ficha: ${faltan.join(", ")}`);
  return v;
}

/** Vista previa: nada se publica ni se guarda. */
export async function vistaPrevia(vehiculoId: string) {
  const v = await vehiculoPublicable(vehiculoId);
  return generarTextos(v);
}

export async function publicarEnMercadoLibre(vehiculoId: string): Promise<{ publicacion: FilaPublicacion; repetida: boolean }> {
  const v = await vehiculoPublicable(vehiculoId);
  const textos = generarTextos(v);
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    const clave = claveIdempotencia(ag, vehiculoId, "mercadolibre", textos.titulo);
    const previa = await q.filas<Record<string, unknown>>("SELECT * FROM publicaciones WHERE agencia_id = $1 AND clave = $2", [ag, clave]);
    const aFila = (x: Record<string, unknown>): FilaPublicacion => ({ id: String(x.id), vehiculoId: String(x.vehiculo_id), canal: x.canal as Canal, estado: String(x.estado), idExterno: String(x.id_externo), enlace: (x.enlace as string) ?? null, simulado: !!x.simulado, titulo: String(x.titulo), creadoEn: Number(x.creado_en) });
    if (previa.length) return { publicacion: aFila(previa[0]), repetida: true };
    const r = await conectores().ml.publicar({ clave, textos, vehiculoId, precio: v.precio });
    const pid = id();
    await q.ejecutar(
      "INSERT INTO publicaciones (agencia_id, id, vehiculo_id, canal, clave, estado, id_externo, enlace, simulado, titulo, autorizado_por, creado_en) VALUES ($1,$2,$3,'mercadolibre',$4,$5,$6,$7,$8,$9,$10,$11)",
      [ag, pid, vehiculoId, clave, r.estado, r.idExterno, r.enlace, r.simulado, textos.titulo, ambito.usuarioId, Date.now()],
    );
    await registrar(q, ag, ambito.usuarioId, vehiculoId, "publicacion", `Publicación SIMULADA en Mercado Libre: ${textos.titulo}`);
    return { publicacion: { id: pid, vehiculoId, canal: "mercadolibre" as Canal, estado: r.estado, idExterno: r.idExterno, enlace: r.enlace, simulado: r.simulado, titulo: textos.titulo, creadoEn: Date.now() }, repetida: false };
  });
}

export async function crearCampaniaMeta(vehiculoId: string, pedido: { objetivo: string; presupuestoDiario: number; dias: number }): Promise<{ campania: FilaCampania; repetida: boolean }> {
  if (!esObjetivo(pedido.objetivo)) throw new ErrorPublicacion("Objetivo no válido");
  const v = await vehiculoPublicable(vehiculoId);
  const reglas = await leerReglas();
  const veredicto = validarCampania({ objetivo: pedido.objetivo, presupuestoDiario: Number(pedido.presupuestoDiario), dias: Number(pedido.dias) }, reglas);
  if (!veredicto.ok) throw new ErrorPublicacion(veredicto.motivos.join(". "));
  const textos = generarTextos(v);
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    const clave = claveIdempotencia(ag, vehiculoId, "meta", `${pedido.objetivo}|${pedido.presupuestoDiario}|${pedido.dias}|${textos.textoPrincipalMeta}`);
    const previa = await q.filas<Record<string, unknown>>("SELECT * FROM campanias WHERE agencia_id = $1 AND clave = $2", [ag, clave]);
    const aFila = (x: Record<string, unknown>): FilaCampania => ({ id: String(x.id), vehiculoId: String(x.vehiculo_id), objetivo: x.objetivo as ObjetivoCampania, presupuestoDiario: Number(x.presupuesto_diario), dias: Number(x.dias), estado: String(x.estado), idExterno: String(x.id_externo), simulado: !!x.simulado, creadoEn: Number(x.creado_en) });
    if (previa.length) return { campania: aFila(previa[0]), repetida: true };
    const r = await conectores().meta.crearCampania({ clave, textos, objetivo: pedido.objetivo as ObjetivoCampania, presupuestoDiario: Number(pedido.presupuestoDiario), dias: Number(pedido.dias) });
    const cid = id();
    await q.ejecutar(
      "INSERT INTO campanias (agencia_id, id, vehiculo_id, clave, objetivo, presupuesto_diario, dias, estado, id_externo, simulado, autorizado_por, creado_en) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
      [ag, cid, vehiculoId, clave, pedido.objetivo, Number(pedido.presupuestoDiario), Number(pedido.dias), r.estado, r.idExterno, r.simulado, ambito.usuarioId, Date.now()],
    );
    await registrar(q, ag, ambito.usuarioId, vehiculoId, "campania", `Campaña SIMULADA (${pedido.objetivo}) ${pedido.presupuestoDiario}/día por ${pedido.dias} días. Total ${veredicto.total}. Sin gasto real.`);
    return { campania: { id: cid, vehiculoId, objetivo: pedido.objetivo as ObjetivoCampania, presupuestoDiario: Number(pedido.presupuestoDiario), dias: Number(pedido.dias), estado: r.estado, idExterno: r.idExterno, simulado: r.simulado, creadoEn: Date.now() }, repetida: false };
  });
}

export async function pausarCampania(campaniaId: string): Promise<void> {
  await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    const f = await q.filas<{ id_externo: string; vehiculo_id: string }>("SELECT id_externo, vehiculo_id FROM campanias WHERE agencia_id = $1 AND id = $2", [ag, campaniaId]);
    if (!f.length) throw new ErrorPublicacion("Esa campaña no existe");
    await conectores().meta.pausar(f[0].id_externo).catch(() => undefined);
    await q.ejecutar("UPDATE campanias SET estado = 'pausada' WHERE agencia_id = $1 AND id = $2", [ag, campaniaId]);
    await registrar(q, ag, ambito.usuarioId, f[0].vehiculo_id, "pausa", "Campaña pausada");
  });
}

export async function cerrarPublicacion(publicacionId: string): Promise<void> {
  await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    const f = await q.filas<{ id_externo: string; vehiculo_id: string }>("SELECT id_externo, vehiculo_id FROM publicaciones WHERE agencia_id = $1 AND id = $2", [ag, publicacionId]);
    if (!f.length) throw new ErrorPublicacion("Esa publicación no existe");
    await conectores().ml.cambiarEstado(f[0].id_externo, "cerrada").catch(() => undefined);
    await q.ejecutar("UPDATE publicaciones SET estado = 'cerrada' WHERE agencia_id = $1 AND id = $2", [ag, publicacionId]);
    await registrar(q, ag, ambito.usuarioId, f[0].vehiculo_id, "cierre", "Publicación cerrada");
  });
}

export { ErrorPermiso };
