// Conectores de Mercado Libre y Meta Ads. Hoy solo existe el modo SIMULADO: no llama a ninguna API,
// no gasta dinero y todo resultado lleva `simulado: true`. Nunca se debe mostrar una publicación o
// campaña simulada como si fuera real.
//
// Para conectar los reales hay que implementar estas interfaces con OAuth por agencia, tokens cifrados
// y la documentación oficial vigente (ver docs/autonomous-development/DECISIONS.md). No se inventan endpoints.

import type { ObjetivoCampania, TextosComerciales } from "./publicaciones";

export interface PublicacionML {
  simulado: boolean;
  idExterno: string;
  enlace: string;
  estado: "activa" | "pausada" | "cerrada";
}

export interface CampaniaMeta {
  simulado: boolean;
  idExterno: string;
  estado: "en_revision" | "activa" | "pausada" | "finalizada";
}

export interface MetricasCampania {
  simulado: boolean;
  gastado: number;
  impresiones: number;
  alcance: number;
  reproducciones: number;
  clics: number;
  conversaciones: number;
}

export interface ConectorMercadoLibre {
  simulado: boolean;
  publicar(entrada: { clave: string; textos: TextosComerciales; vehiculoId: string; precio: number | null }): Promise<PublicacionML>;
  cambiarEstado(idExterno: string, estado: "activa" | "pausada" | "cerrada"): Promise<PublicacionML>;
}

export interface ConectorMeta {
  simulado: boolean;
  crearCampania(entrada: {
    clave: string;
    textos: TextosComerciales;
    objetivo: ObjetivoCampania;
    presupuestoDiario: number;
    dias: number;
  }): Promise<CampaniaMeta>;
  pausar(idExterno: string): Promise<CampaniaMeta>;
  metricas(idExterno: string): Promise<MetricasCampania>;
}

function numero(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

/** Memoria por proceso: la misma clave devuelve el mismo resultado (idempotencia del simulador). */
const publicadas = new Map<string, PublicacionML>();
const campanias = new Map<string, CampaniaMeta & { clave: string }>();

export const mercadoLibreSimulado: ConectorMercadoLibre = {
  simulado: true,
  async publicar({ clave }) {
    const previa = publicadas.get(clave);
    if (previa) return previa;
    const p: PublicacionML = {
      simulado: true,
      idExterno: `SIMULADO-MLA${numero(clave) % 900000000}`,
      enlace: "https://example.invalid/simulado",
      estado: "activa",
    };
    publicadas.set(clave, p);
    return p;
  },
  async cambiarEstado(idExterno, estado) {
    for (const [k, p] of publicadas) if (p.idExterno === idExterno) { const n = { ...p, estado }; publicadas.set(k, n); return n; }
    throw new Error("Publicación inexistente");
  },
};

export const metaSimulado: ConectorMeta = {
  simulado: true,
  async crearCampania({ clave }) {
    const previa = campanias.get(clave);
    if (previa) return previa;
    const c = { simulado: true, idExterno: `SIMULADO-CMP${numero(clave) % 900000000}`, estado: "activa" as const, clave };
    campanias.set(clave, c);
    return c;
  },
  async pausar(idExterno) {
    for (const [k, c] of campanias) if (c.idExterno === idExterno) { const n = { ...c, estado: "pausada" as const }; campanias.set(k, n); return n; }
    throw new Error("Campaña inexistente");
  },
  async metricas(idExterno) {
    const h = numero(idExterno);
    const impresiones = 4000 + (h % 20000);
    const clics = Math.round(impresiones * 0.02);
    return {
      simulado: true,
      gastado: 5000 + (h % 30000),
      impresiones,
      alcance: Math.round(impresiones * 0.7),
      reproducciones: Math.round(impresiones * 0.4),
      clics,
      conversaciones: Math.max(1, Math.round(clics * 0.15)),
    };
  },
};

/** Hasta que haya credenciales y conectores reales, siempre los simulados. */
export function conectores(): { ml: ConectorMercadoLibre; meta: ConectorMeta } {
  return { ml: mercadoLibreSimulado, meta: metaSimulado };
}
