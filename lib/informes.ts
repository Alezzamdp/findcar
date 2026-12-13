// Informes de dominio y multas de un vehículo, para el dueño (nunca para el cliente).
//
// Hoy solo existe el proveedor «demo»: devuelve datos de EJEMPLO y no consulta ninguna fuente real.
// Para conectar uno real (api.ar, Datacar, DNRPA por TAD, etc.) hay que implementar `ProveedorInformes`
// y elegirlo en `proveedorActual()`. No se inventan endpoints: se escriben cuando haya documentación y
// credenciales del proveedor elegido. Mientras sea demo, la interfaz lo dice siempre y no deja guardar
// el resultado en el historial del auto.

export interface ResultadoDominio {
  patente: string;
  titular: string;
  radicacion: string;
  inhibiciones: boolean;
  prendas: boolean;
  embargos: boolean;
  denunciaRobo: boolean;
}

export interface MultaItem { acta: string; fecha: string; jurisdiccion: string; importe: number; estado: string }
export interface ResultadoMultas { patente: string; total: number; multas: MultaItem[]; jurisdiccionesConsultadas: number }

export interface ProveedorInformes {
  nombre: string;
  demo: boolean;
  dominio(patente: string): Promise<ResultadoDominio>;
  multas(patente: string): Promise<ResultadoMultas>;
}

function hash(s: string): number {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

const demo: ProveedorInformes = {
  nombre: "Demo (datos de ejemplo)",
  demo: true,
  async dominio(patente) {
    const h = hash(patente);
    return {
      patente,
      titular: "TITULAR DE EJEMPLO",
      radicacion: ["Mar del Plata", "Buenos Aires", "Córdoba", "Rosario"][h % 4],
      inhibiciones: false,
      prendas: h % 7 === 0,
      embargos: false,
      denunciaRobo: false,
    };
  },
  async multas(patente) {
    const h = hash(patente);
    const multas: MultaItem[] = Array.from({ length: h % 4 }, (_, i) => ({
      acta: `DEMO-${(h % 9000) + i}`,
      fecha: `2026-0${(i % 9) + 1}-1${i}`,
      jurisdiccion: ["Mar del Plata", "CABA", "Córdoba capital"][i % 3],
      importe: 40000 + ((h >> (i + 2)) % 60000),
      estado: i === 0 ? "pago voluntario" : "controlador",
    }));
    return { patente, total: multas.reduce((s, m) => s + m.importe, 0), multas, jurisdiccionesConsultadas: 0 };
  },
};

export function proveedorActual(): ProveedorInformes {
  return demo;
}

export function normalizarPatente(p: string): string {
  return p.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** Formato viejo (ABC123) o Mercosur (AB123CD). */
export function patenteValida(p: string): boolean {
  return /^[A-Z]{3}\d{3}$/.test(p) || /^[A-Z]{2}\d{3}[A-Z]{2}$/.test(p);
}
