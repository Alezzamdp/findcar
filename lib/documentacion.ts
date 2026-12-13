// Documentación por auto: qué papeles tiene cada unidad, en qué estado están y quién los gestiona. Reglas puras.
//
// IMPORTANTE: separa tres cosas que no son lo mismo.
//  · «legal»: papeles que se piden para transferir el vehículo. El detalle exacto (VTV, libre deuda, verificación) puede variar
//    por jurisdicción y cambiar con el tiempo: este catálogo es una lista de trabajo, NO una guía legal. Esta sesión solo
//    verificó con fuente oficial el informe de dominio (argentina.gob.ar); el resto hay que confirmarlo con un gestor o el registro.
//  · «opcional»: servicios que la agencia decide pedir (informes históricos, peritaje).
//  · «comercial»: lo que se ofrece al cliente (garantía, certificados propios).

export type CategoriaDoc = "legal" | "opcional" | "comercial";
export type EstadoDoc = "pendiente" | "solicitado" | "recibido" | "observado" | "no_aplica";

export interface TipoDocumento {
  id: string;
  nombre: string;
  categoria: CategoriaDoc;
  /** true solo si una fuente oficial consultada lo respalda como requisito/servicio. */
  verificado: boolean;
  nota: string;
}

export const CATALOGO_DOCUMENTOS: TipoDocumento[] = [
  { id: "titulo", nombre: "Título del automotor", categoria: "legal", verificado: false, nota: "Confirmar con un gestor." },
  { id: "cedula", nombre: "Cédula de identificación", categoria: "legal", verificado: false, nota: "Confirmar con un gestor." },
  { id: "informe_dominio", nombre: "Informe de dominio", categoria: "legal", verificado: true, nota: "Informe oficial del registro: titularidad, prendas, embargos, inhibiciones (argentina.gob.ar). Lo puede pedir cualquiera; el certificado con efecto de reserva, solo el titular o la justicia." },
  { id: "verificacion_policial", nombre: "Verificación policial", categoria: "legal", verificado: false, nota: "Para la transferencia; confirmar vigencia y lugar con un gestor." },
  { id: "libre_deuda", nombre: "Libre deuda de patentes e infracciones", categoria: "legal", verificado: false, nota: "Depende de la jurisdicción." },
  { id: "vtv", nombre: "VTV", categoria: "legal", verificado: false, nota: "Depende de la jurisdicción y de la antigüedad del auto." },
  { id: "formulario_08", nombre: "Formulario 08 y firmas", categoria: "legal", verificado: false, nota: "Confirmar con un gestor." },
  { id: "historial", nombre: "Informe de historial (privado)", categoria: "opcional", verificado: false, nota: "Servicio de un proveedor privado, opcional." },
  { id: "peritaje", nombre: "Peritaje mecánico", categoria: "opcional", verificado: false, nota: "Servicio opcional." },
  { id: "garantia", nombre: "Garantía propia de la agencia", categoria: "comercial", verificado: false, nota: "Condición comercial de la agencia, no un requisito legal." },
];

export const ESTADOS_DOC: { id: EstadoDoc; nombre: string }[] = [
  { id: "pendiente", nombre: "Pendiente" },
  { id: "solicitado", nombre: "Solicitado" },
  { id: "recibido", nombre: "Recibido" },
  { id: "observado", nombre: "Con observaciones" },
  { id: "no_aplica", nombre: "No aplica" },
];

export const esEstadoDoc = (v: unknown): v is EstadoDoc => ESTADOS_DOC.some((e) => e.id === v);
export const esTipoDoc = (v: unknown): v is string => CATALOGO_DOCUMENTOS.some((t) => t.id === v);

export interface DocumentoVehiculo {
  vehiculoId: string;
  tipo: string;
  estado: EstadoDoc;
  proveedor: string | null;
  resultado: string | null;
  observaciones: string | null;
  responsableId: string | null;
  solicitadoEn: number | null;
  resultadoEn: number | null;
  /** Null si el usuario no puede ver costos de gasto o no se cargó. */
  costo: number | null;
}

export interface ResumenDocumentacion {
  /** Documentos legales todavía sin recibir (ni «no aplica»). */
  legalesPendientes: string[];
  legalesObservados: string[];
  /** «completa»: todos los legales recibidos o no aplican; «sin iniciar»: ninguno tocado; si no, «incompleta». */
  estado: "completa" | "incompleta" | "sin_iniciar";
}

/** Dónde está la documentación legal de una unidad. Lo opcional y lo comercial no la bloquean. */
export function resumirDocumentacion(docs: Pick<DocumentoVehiculo, "tipo" | "estado">[]): ResumenDocumentacion {
  const legales = CATALOGO_DOCUMENTOS.filter((t) => t.categoria === "legal");
  const estadoDe = (id: string): EstadoDoc => docs.find((d) => d.tipo === id)?.estado ?? "pendiente";
  const legalesPendientes = legales.filter((t) => ["pendiente", "solicitado"].includes(estadoDe(t.id))).map((t) => t.id);
  const legalesObservados = legales.filter((t) => estadoDe(t.id) === "observado").map((t) => t.id);
  const tocados = legales.some((t) => estadoDe(t.id) !== "pendiente");
  const estado = legalesPendientes.length === 0 && legalesObservados.length === 0 ? "completa" : tocados ? "incompleta" : "sin_iniciar";
  return { legalesPendientes, legalesObservados, estado };
}

/** Fechas que se completan solas al cambiar de estado: se guarda cuándo se pidió y cuándo llegó. */
export function fechasPorCambio(previo: Pick<DocumentoVehiculo, "estado" | "solicitadoEn" | "resultadoEn"> | undefined, nuevo: EstadoDoc, ahora: number): { solicitadoEn: number | null; resultadoEn: number | null } {
  let solicitadoEn = previo?.solicitadoEn ?? null;
  let resultadoEn = previo?.resultadoEn ?? null;
  if (nuevo === "solicitado") solicitadoEn ??= ahora;
  if (nuevo === "recibido" || nuevo === "observado") {
    solicitadoEn ??= ahora;
    resultadoEn = ahora;
  }
  if (nuevo === "pendiente") {
    solicitadoEn = null;
    resultadoEn = null;
  }
  return { solicitadoEn, resultadoEn };
}
