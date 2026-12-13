// Responsable de cada oportunidad (migración 0015). La agencia sale del ámbito de la sesión; el responsable tiene que ser
// integrante ACTIVO de esa misma agencia (se comprueba contra private.equipo_basico(), que solo ve su agencia).

import { exigir } from "./agencia-actual";
import { enAgencia } from "./bd";

export interface IntegranteBasico { usuarioId: string; nombre: string; rol: string }
export class ErrorResponsable extends Error {}

export async function leerEquipoBasico(): Promise<IntegranteBasico[]> {
  return enAgencia(async ({ q, ambito }) => {
    exigir(ambito, "operar");
    const f = await q.filas<{ usuario_id: string; nombre: string; rol: string }>("SELECT usuario_id, nombre, rol FROM private.equipo_basico()");
    return f.map((x) => ({ usuarioId: x.usuario_id, nombre: x.nombre, rol: x.rol }));
  });
}

/** leadId → usuarioId de quien lo lleva. */
export async function leerResponsables(): Promise<Record<string, string>> {
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    const f = await q.filas<{ lead_id: string; usuario_id: string }>("SELECT lead_id, usuario_id FROM lead_responsables WHERE agencia_id = $1", [ag]);
    return Object.fromEntries(f.map((x) => [x.lead_id, x.usuario_id]));
  });
}

/** `usuarioId = null` quita al responsable. */
export async function asignarResponsable(leadId: string, usuarioId: string | null): Promise<void> {
  await enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "operar");
    const [lead] = await q.filas("SELECT 1 FROM leads WHERE agencia_id = $1 AND id = $2", [ag, leadId]);
    if (!lead) throw new ErrorResponsable("Ese cliente ya no existe");
    if (usuarioId === null) {
      await q.ejecutar("DELETE FROM lead_responsables WHERE agencia_id = $1 AND lead_id = $2", [ag, leadId]);
      return;
    }
    const [miembro] = await q.filas("SELECT 1 FROM private.equipo_basico() WHERE usuario_id = $1", [usuarioId]);
    if (!miembro) throw new ErrorResponsable("Esa persona no es del equipo de la agencia");
    await q.ejecutar(
      `INSERT INTO lead_responsables (agencia_id, lead_id, usuario_id, puesto_por, ts) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (agencia_id, lead_id) DO UPDATE SET usuario_id = EXCLUDED.usuario_id, puesto_por = EXCLUDED.puesto_por, ts = EXCLUDED.ts`,
      [ag, leadId, usuarioId, ambito.usuarioId, Date.now()],
    );
  });
}
