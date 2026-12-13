// Acceso a datos de la documentación por auto (migración 0016). La agencia y el usuario salen del ámbito de la sesión.
// El costo se guarda como gasto del auto: solo lo ve quien puede ver gastos y solo lo escribe quien puede editarlos.

import { ErrorPermiso, exigir, puede } from "./agencia-actual";
import { enAgencia } from "./bd";
import { CATALOGO_DOCUMENTOS, esEstadoDoc, esTipoDoc, fechasPorCambio, type DocumentoVehiculo, type EstadoDoc } from "./documentacion";

export class ErrorDocumentacion extends Error {}

interface Fila {
  vehiculo_id: string; tipo: string; estado: EstadoDoc; proveedor: string | null; resultado: string | null; observaciones: string | null;
  responsable_id: string | null; gasto_id: string | null; solicitado_en: string | number | null; resultado_en: string | number | null;
}
const n = (v: string | number | null) => (v === null ? null : Number(v));

/** Toda la documentación de la agencia (o de un auto). El costo viene en null si no hay permiso de gastos. */
export async function leerDocumentos(vehiculoId?: string): Promise<DocumentoVehiculo[]> {
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    const filas = await q.filas<Fila>(
      `SELECT vehiculo_id, tipo, estado, proveedor, resultado, observaciones, responsable_id, gasto_id, solicitado_en, resultado_en
         FROM vehiculo_documentos WHERE agencia_id = $1 ${vehiculoId ? "AND vehiculo_id = $2" : ""} ORDER BY vehiculo_id, tipo`,
      vehiculoId ? [ag, vehiculoId] : [ag],
    );
    const verGastos = puede(ambito, "ver_gastos");
    const montos = new Map<string, number>();
    if (verGastos) {
      for (const g of await q.filas<{ id: string; monto: number }>("SELECT id, monto FROM vehiculo_gastos WHERE agencia_id = $1 AND id LIKE 'doc-%'", [ag])) montos.set(g.id, Number(g.monto));
    }
    return filas.map((f) => ({
      vehiculoId: f.vehiculo_id, tipo: f.tipo, estado: f.estado, proveedor: f.proveedor, resultado: f.resultado, observaciones: f.observaciones,
      responsableId: f.responsable_id, solicitadoEn: n(f.solicitado_en), resultadoEn: n(f.resultado_en),
      costo: verGastos && f.gasto_id ? (montos.get(f.gasto_id) ?? null) : null,
    }));
  });
}

export interface CambioDocumento {
  estado?: EstadoDoc;
  proveedor?: string | null;
  resultado?: string | null;
  observaciones?: string | null;
  responsableId?: string | null;
  /** Costo del trámite. Exige «editar_gastos»; null lo quita. */
  costo?: number | null;
}

const recorta = (v: string | null | undefined, max: number) => (v == null ? null : v.trim().slice(0, max) || null);

export async function guardarDocumento(vehiculoId: string, tipo: string, c: CambioDocumento): Promise<void> {
  if (!esTipoDoc(tipo)) throw new ErrorDocumentacion("Tipo de documento desconocido");
  if (c.estado !== undefined && !esEstadoDoc(c.estado)) throw new ErrorDocumentacion("Estado desconocido");
  if (c.costo != null && (!Number.isInteger(c.costo) || c.costo < 0 || c.costo > 2_000_000_000)) throw new ErrorDocumentacion("El costo tiene que ser un número entero");
  await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    if (c.costo !== undefined && !puede(ambito, "editar_gastos")) throw new ErrorPermiso("editar_gastos");
    const [auto] = await q.filas("SELECT 1 FROM vehiculos WHERE agencia_id = $1 AND id = $2", [ag, vehiculoId]);
    if (!auto) throw new ErrorDocumentacion("Ese vehículo ya no existe");
    if (c.responsableId) {
      const [m] = await q.filas("SELECT 1 FROM private.equipo_basico() WHERE usuario_id = $1", [c.responsableId]);
      if (!m) throw new ErrorDocumentacion("Esa persona no es del equipo de la agencia");
    }
    const [previo] = await q.filas<Fila>("SELECT * FROM vehiculo_documentos WHERE agencia_id = $1 AND vehiculo_id = $2 AND tipo = $3", [ag, vehiculoId, tipo]);
    const ahora = Date.now();
    const estado = c.estado ?? previo?.estado ?? "pendiente";
    const fechas = fechasPorCambio(previo ? { estado: previo.estado, solicitadoEn: n(previo.solicitado_en), resultadoEn: n(previo.resultado_en) } : undefined, estado, ahora);
    const campo = <T,>(nuevo: T | undefined, viejo: T | null | undefined): T | null => (nuevo !== undefined ? nuevo : (viejo ?? null));
    const gastoId = `doc-${vehiculoId}-${tipo}`;
    let gasto: string | null = previo?.gasto_id ?? null;
    if (c.costo !== undefined) {
      if (c.costo === null) {
        await q.ejecutar("DELETE FROM vehiculo_gastos WHERE agencia_id = $1 AND id = $2", [ag, gastoId]);
        gasto = null;
      } else {
        const nombre = CATALOGO_DOCUMENTOS.find((t) => t.id === tipo)?.nombre ?? tipo;
        await q.ejecutar(
          `INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, tipo, concepto, monto, fecha, ts, creado_por) VALUES ($1, $2, $3, 'otro', $4, $5, $6, $7, $8)
           ON CONFLICT (agencia_id, id) DO UPDATE SET monto = EXCLUDED.monto`,
          [ag, gastoId, vehiculoId, `Documentación: ${nombre}`, c.costo, new Date(ahora).toISOString().slice(0, 10), ahora, ambito.usuarioId],
        );
        gasto = gastoId;
      }
    }
    await q.ejecutar(
      `INSERT INTO vehiculo_documentos (agencia_id, vehiculo_id, tipo, estado, proveedor, resultado, observaciones, responsable_id, gasto_id, solicitado_en, resultado_en, actualizado_en, actualizado_por)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       ON CONFLICT (agencia_id, vehiculo_id, tipo) DO UPDATE SET estado = EXCLUDED.estado, proveedor = EXCLUDED.proveedor, resultado = EXCLUDED.resultado,
         observaciones = EXCLUDED.observaciones, responsable_id = EXCLUDED.responsable_id, gasto_id = EXCLUDED.gasto_id, solicitado_en = EXCLUDED.solicitado_en,
         resultado_en = EXCLUDED.resultado_en, actualizado_en = EXCLUDED.actualizado_en, actualizado_por = EXCLUDED.actualizado_por`,
      [
        ag, vehiculoId, tipo, estado,
        campo(c.proveedor === undefined ? undefined : recorta(c.proveedor, 80), previo?.proveedor),
        campo(c.resultado === undefined ? undefined : recorta(c.resultado, 500), previo?.resultado),
        campo(c.observaciones === undefined ? undefined : recorta(c.observaciones, 500), previo?.observaciones),
        campo(c.responsableId, previo?.responsable_id),
        gasto, fechas.solicitadoEn, fechas.resultadoEn, ahora, ambito.usuarioId,
      ],
    );
  });
}
