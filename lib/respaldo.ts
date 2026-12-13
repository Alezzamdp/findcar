import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { exigir, puede } from "./agencia-actual";
import { type Alcance, conexionBd, enAgencia } from "./bd";
import { versionesAplicadas } from "./migraciones";

// Exportar, importar y restaurar los datos de UNA agencia.
//
//  · El respaldo es un JSON con una sección por tabla, las referencias a archivos (fotos y logos) con su SHA-256 y un
//    SHA-256 de todo el contenido. Se genera y se restaura SIEMPRE dentro de la agencia del ámbito en curso: no hay
//    forma de exportar ni de importar «otra» agencia, y la importación escribe con el rol y los permisos de quien la hace.
//  · Los costos y los gastos son privados: solo van en el respaldo si quien lo hace tiene «ver_costos»/«ver_gastos», y
//    solo se importan si quien importa tiene «editar_costos»/«editar_gastos». El respaldo dice si los incluye
//    («incluidos» u «omitidos»): un respaldo sin costos no es un respaldo de una agencia sin costos.
//  · Los usuarios no viajan (las cuentas no son de la agencia): `creado_por` y `actualizado_por` se quitan.
//  · La importación es de todo o nada (una transacción) y solo entra en una agencia VACÍA.
//  · NUNCA toca la carpeta `datos/` ni se conecta a nada que no sea la base ya abierta por la capa de datos.

export const FORMATO_RESPALDO = "agenciapp-respaldo/1";

interface Tabla {
  nombre: string;
  /** Cómo se ordena el respaldo (determinista: el mismo contenido da el mismo hash). */
  orden: string;
  /** Columnas que nunca viajan: identidades de la base, usuarios y columnas privadas que viven en otra tabla. */
  excluidas: string[];
  /** Permiso necesario para incluirla en el respaldo (además de «configurar») y para importarla (versión «editar_»). */
  privada?: "costos" | "gastos";
}

// Orden de importación: primero los padres.
const TABLAS: Tabla[] = [
  { nombre: "leads", orden: "id", excluidas: [] },
  { nombre: "mensajes", orden: "orden", excluidas: ["orden"] },
  { nombre: "visitas", orden: "hueco_id", excluidas: [] },
  { nombre: "notas", orden: "id", excluidas: [] },
  { nombre: "tareas", orden: "id", excluidas: [] },
  { nombre: "actividad", orden: "id", excluidas: [] },
  { nombre: "proyectos", orden: "id", excluidas: [] },
  { nombre: "mensajes_procesados", orden: "wamid", excluidas: [] },
  { nombre: "vehiculos", orden: "id", excluidas: ["costo"] },
  { nombre: "vehiculo_eventos", orden: "id", excluidas: ["monto"] },
  { nombre: "vehiculo_fotos", orden: "id", excluidas: [] },
  { nombre: "vehiculo_costos", orden: "vehiculo_id", excluidas: ["actualizado_por"], privada: "costos" },
  { nombre: "vehiculo_gastos", orden: "id", excluidas: ["creado_por"], privada: "gastos" },
  { nombre: "ajustes", orden: "agencia_id", excluidas: ["id"] },
];

/** Qué columna de qué tabla apunta a qué clave de otra: se comprueba ANTES de escribir nada. */
const REFERENCIAS: { tabla: string; columna: string; destino: string; clave: string; opcional?: boolean }[] = [
  { tabla: "mensajes", columna: "lead_id", destino: "leads", clave: "id" },
  { tabla: "visitas", columna: "lead_id", destino: "leads", clave: "id" },
  { tabla: "notas", columna: "lead_id", destino: "leads", clave: "id" },
  { tabla: "tareas", columna: "lead_id", destino: "leads", clave: "id" },
  { tabla: "actividad", columna: "lead_id", destino: "leads", clave: "id" },
  { tabla: "proyectos", columna: "lead_id", destino: "leads", clave: "id", opcional: true },
  { tabla: "vehiculo_eventos", columna: "vehiculo_id", destino: "vehiculos", clave: "id" },
  { tabla: "vehiculo_fotos", columna: "vehiculo_id", destino: "vehiculos", clave: "id" },
  { tabla: "vehiculo_costos", columna: "vehiculo_id", destino: "vehiculos", clave: "id" },
  { tabla: "vehiculo_gastos", columna: "vehiculo_id", destino: "vehiculos", clave: "id" },
  { tabla: "vehiculo_gastos", columna: "evento_id", destino: "vehiculo_eventos", clave: "id", opcional: true },
];

/** Las claves primarias (sin agencia) para detectar duplicados. */
const CLAVES: Record<string, string[]> = {
  leads: ["id"],
  mensajes: ["lead_id", "id"],
  visitas: ["hueco_id"],
  notas: ["id"],
  tareas: ["id"],
  actividad: ["id"],
  proyectos: ["id"],
  mensajes_procesados: ["wamid"],
  vehiculos: ["id"],
  vehiculo_eventos: ["id"],
  vehiculo_fotos: ["id"],
  vehiculo_costos: ["vehiculo_id"],
  vehiculo_gastos: ["id"],
  ajustes: [],
};

type Fila = Record<string, unknown>;

export interface ArchivoReferenciado {
  /** Dónde está: «vehiculo_fotos» + id de la foto, o «ajustes.logos» + id de perfil. */
  origen: "vehiculo_fotos" | "ajustes.logos";
  id: string;
  bytes: number;
  sha256: string;
}

export interface Respaldo {
  formato: typeof FORMATO_RESPALDO;
  /** Última migración aplicada cuando se hizo: no se importa en un esquema anterior. */
  migracion: string;
  creadoEn: number;
  agencia: { slug: string; nombre: string };
  costos: "incluidos" | "omitidos";
  gastos: "incluidos" | "omitidos";
  tablas: Record<string, Fila[]>;
  archivos: ArchivoReferenciado[];
  /** SHA-256 del contenido de `tablas` + `archivos` en forma canónica. */
  sha256: string;
}

export class ErrorRespaldo extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorRespaldo";
  }
}

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");

/** JSON con las claves ordenadas: el mismo contenido da siempre los mismos bytes. */
function canonico(valor: unknown): string {
  if (Array.isArray(valor)) return `[${valor.map(canonico).join(",")}]`;
  if (valor !== null && typeof valor === "object") {
    const o = valor as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(valor);
}

const hashContenido = (tablas: Respaldo["tablas"], archivos: ArchivoReferenciado[]) => sha256(canonico({ tablas, archivos }));

/** El hash que lleva un respaldo en `sha256` (lo usan las pruebas para fabricar respaldos manipulados con hash recalculado). */
export const calcularHashRespaldo = (r: Pick<Respaldo, "tablas" | "archivos">): string => hashContenido(r.tablas, r.archivos);

/** Las columnas de una tabla que el rol actual puede leer, sin las excluidas. Con app_crm no aparecen las privadas. */
async function columnasDe(q: Alcance["q"], t: Tabla): Promise<string[]> {
  const f = await q.filas<{ column_name: string }>(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position",
    [t.nombre],
  );
  return f.map((c) => c.column_name).filter((c) => c !== "agencia_id" && !t.excluidas.includes(c));
}

function archivosDe(tablas: Respaldo["tablas"]): ArchivoReferenciado[] {
  const archivos: ArchivoReferenciado[] = [];
  for (const f of tablas.vehiculo_fotos ?? []) {
    const datos = String(f.datos ?? "");
    archivos.push({ origen: "vehiculo_fotos", id: String(f.id), bytes: Buffer.byteLength(datos), sha256: sha256(datos) });
  }
  const logos = (tablas.ajustes?.[0]?.logos ?? {}) as Record<string, string>;
  for (const [perfil, dataUrl] of Object.entries(logos)) {
    archivos.push({ origen: "ajustes.logos", id: perfil, bytes: Buffer.byteLength(String(dataUrl)), sha256: sha256(String(dataUrl)) });
  }
  return archivos.sort((a, b) => (a.origen + a.id).localeCompare(b.origen + b.id));
}

/** El respaldo completo de la agencia del ámbito en curso. Exige «configurar». */
export async function exportarAgencia(): Promise<Respaldo> {
  const migracion = (await versionesAplicadas(await conexionBd())).at(-1) ?? "0000";
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "configurar");
    const [agencia] = await q.filas<{ slug: string; nombre: string }>("SELECT slug, nombre FROM agencias WHERE id = $1", [ag]);
    const costos = puede(ambito, "ver_costos");
    const gastos = puede(ambito, "ver_gastos");
    const tablas: Respaldo["tablas"] = {};
    for (const t of TABLAS) {
      if ((t.privada === "costos" && !costos) || (t.privada === "gastos" && !gastos)) continue;
      const columnas = await columnasDe(q, t);
      const lista = columnas.map((c) => `"${c}"`).join(", ");
      const filas = await q.filas<{ fila: Fila }>(
        `SELECT to_jsonb(x) AS fila FROM (SELECT ${lista} FROM ${t.nombre} WHERE agencia_id = $1 ORDER BY ${t.orden}) x`,
        [ag],
      );
      tablas[t.nombre] = filas.map((f) => f.fila);
    }
    const archivos = archivosDe(tablas);
    return {
      formato: FORMATO_RESPALDO,
      migracion,
      creadoEn: Date.now(),
      agencia: { slug: agencia.slug, nombre: agencia.nombre },
      costos: costos ? "incluidos" : "omitidos",
      gastos: gastos ? "incluidos" : "omitidos",
      tablas,
      archivos,
      sha256: hashContenido(tablas, archivos),
    } satisfies Respaldo;
  });
}

/**
 * Todo lo que se puede comprobar de un respaldo SIN tocar la base de datos: formato, hashes, columnas, claves
 * duplicadas y referencias. Lanza ErrorRespaldo con el primer problema.
 */
export function validarRespaldo(r: unknown, columnasPermitidas?: Record<string, string[]>): asserts r is Respaldo {
  if (r === null || typeof r !== "object") throw new ErrorRespaldo("El respaldo no es un objeto");
  const x = r as Partial<Respaldo>;
  if (x.formato !== FORMATO_RESPALDO) throw new ErrorRespaldo(`Formato de respaldo desconocido: ${String(x.formato)}`);
  if (typeof x.tablas !== "object" || x.tablas === null || !Array.isArray(x.archivos)) throw new ErrorRespaldo("Al respaldo le faltan las tablas o los archivos");
  const conocidas = new Set(TABLAS.map((t) => t.nombre));
  for (const nombre of Object.keys(x.tablas)) if (!conocidas.has(nombre)) throw new ErrorRespaldo(`Tabla desconocida en el respaldo: ${nombre}`);
  for (const t of TABLAS) {
    const filas = x.tablas[t.nombre];
    if (filas === undefined) {
      if (t.privada) continue; // omitida por falta de permiso al exportar
      throw new ErrorRespaldo(`Falta la tabla ${t.nombre}`);
    }
    if (!Array.isArray(filas)) throw new ErrorRespaldo(`La tabla ${t.nombre} no es una lista`);
    const vistas = new Set<string>();
    for (const fila of filas) {
      if (fila === null || typeof fila !== "object" || Array.isArray(fila)) throw new ErrorRespaldo(`Una fila de ${t.nombre} no es un objeto`);
      for (const columna of Object.keys(fila)) {
        if (t.excluidas.includes(columna) || columna === "agencia_id") throw new ErrorRespaldo(`${t.nombre}.${columna} no puede venir en un respaldo`);
        if (columnasPermitidas && !columnasPermitidas[t.nombre]?.includes(columna)) throw new ErrorRespaldo(`${t.nombre}.${columna} no es una columna conocida`);
      }
      const clave = CLAVES[t.nombre].map((c) => String(fila[c])).join("\u0000");
      if (CLAVES[t.nombre].length && vistas.has(clave)) throw new ErrorRespaldo(`Clave repetida en ${t.nombre}: ${clave.replace("\u0000", " / ")}`);
      vistas.add(clave);
    }
  }
  if ((x.tablas.ajustes?.length ?? 0) > 1) throw new ErrorRespaldo("Solo puede haber una fila de ajustes");
  // Referencias entre tablas: nada apunta a algo que no está en el respaldo.
  for (const ref of REFERENCIAS) {
    const origen = x.tablas[ref.tabla];
    if (!origen) continue;
    const destino = x.tablas[ref.destino];
    if (!destino) throw new ErrorRespaldo(`${ref.tabla} apunta a ${ref.destino}, que no está en el respaldo`);
    const existentes = new Set(destino.map((f) => String(f[ref.clave])));
    for (const fila of origen) {
      const valor = fila[ref.columna];
      if (valor === null || valor === undefined) {
        if (ref.opcional) continue;
        throw new ErrorRespaldo(`${ref.tabla}.${ref.columna} vacío`);
      }
      if (!existentes.has(String(valor))) throw new ErrorRespaldo(`${ref.tabla}.${ref.columna} apunta a «${String(valor)}», que no existe en ${ref.destino}`);
    }
  }
  // Archivos: lo que el respaldo dice que contiene es lo que contiene.
  const esperados = archivosDe(x.tablas);
  if (canonico(esperados) !== canonico(x.archivos)) throw new ErrorRespaldo("Los archivos del respaldo no coinciden con su lista de hashes (¿una foto o un logo modificado?)");
  if (hashContenido(x.tablas, x.archivos as ArchivoReferenciado[]) !== x.sha256) throw new ErrorRespaldo("El hash del respaldo no coincide: el archivo está alterado o incompleto");
}

/** Cuántas filas tiene la agencia de las tablas que se restauran (menos los ajustes, que siempre existen). */
async function filasDelDestino(q: Alcance["q"], ag: string): Promise<number> {
  let total = 0;
  for (const t of TABLAS) {
    if (t.nombre === "ajustes") continue;
    const [f] = await q.filas<{ n: number }>(`SELECT count(*)::int AS n FROM ${t.nombre} WHERE agencia_id = $1`, [ag]);
    total += f.n;
  }
  return total;
}

export interface ResultadoImportacion {
  filas: Record<string, number>;
  costosImportados: boolean;
  gastosImportados: boolean;
}

/**
 * Restaura un respaldo en la agencia del ámbito en curso. Exige «reiniciar_datos» (es lo más cercano a pisar toda la
 * agencia) y que la agencia esté vacía. Todo o nada. El respaldo se valida entero antes de escribir una sola fila.
 */
export async function importarAgencia(respaldo: unknown): Promise<ResultadoImportacion> {
  const bd = await conexionBd();
  const aplicadas = await versionesAplicadas(bd);
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "reiniciar_datos");
    const columnas: Record<string, string[]> = {};
    for (const t of TABLAS) columnas[t.nombre] = await columnasDe(q, t);
    validarRespaldo(respaldo, columnas);
    const r = respaldo as Respaldo;
    if (r.migracion > (aplicadas.at(-1) ?? "0000")) throw new ErrorRespaldo(`El respaldo es de una versión más nueva (${r.migracion}) que este esquema`);
    if (r.costos === "incluidos" && !puede(ambito, "editar_costos")) throw new ErrorRespaldo("El respaldo trae costos y quien lo importa no tiene permiso para editarlos: no se importa a medias");
    if (r.gastos === "incluidos" && !puede(ambito, "editar_gastos")) throw new ErrorRespaldo("El respaldo trae gastos y quien lo importa no tiene permiso para editarlos: no se importa a medias");
    if ((await filasDelDestino(q, ag)) > 0) throw new ErrorRespaldo("La agencia de destino ya tiene datos: la importación solo entra en una agencia vacía");

    const filas: Record<string, number> = {};
    for (const t of TABLAS) {
      const lista = r.tablas[t.nombre];
      if (!lista) continue;
      filas[t.nombre] = lista.length;
      if (lista.length === 0 && t.nombre !== "ajustes") continue;
      if (t.nombre === "ajustes") {
        if (lista.length === 0) continue;
        const cols = Object.keys(lista[0]);
        const asigna = cols.map((c) => `"${c}" = EXCLUDED."${c}"`).join(", ");
        await q.ejecutar(
          `INSERT INTO ajustes (agencia_id, ${cols.map((c) => `"${c}"`).join(", ")})
           SELECT $2::uuid, ${cols.map((c) => `x."${c}"`).join(", ")} FROM jsonb_populate_record(NULL::public.ajustes, $1::text::jsonb) x
           ON CONFLICT (agencia_id) DO UPDATE SET ${asigna}`,
          [JSON.stringify(lista[0]), ag],
        );
        continue;
      }
      // Todas las filas con las mismas columnas: las de la tabla en la base, menos las excluidas.
      const cols = columnas[t.nombre];
      await q.ejecutar(
        `INSERT INTO ${t.nombre} (agencia_id, ${cols.map((c) => `"${c}"`).join(", ")})
         SELECT $2::uuid, ${cols.map((c) => `x."${c}"`).join(", ")}
         FROM jsonb_array_elements($1::text::jsonb) WITH ORDINALITY AS e(v, n), LATERAL jsonb_populate_record(NULL::public.${t.nombre}, e.v) x
         ORDER BY e.n`,
        [JSON.stringify(lista), ag],
      );
    }
    return { filas, costosImportados: r.costos === "incluidos", gastosImportados: r.gastos === "incluidos" };
  });
}

/** Escribe el respaldo en `ruta` (por una copia temporal) y deja `ruta.sha256` con el hash del archivo entero. */
export function escribirRespaldo(ruta: string, r: Respaldo): string {
  const texto = JSON.stringify(r);
  const temporal = `${ruta}.tmp`;
  writeFileSync(temporal, texto, { encoding: "utf8", mode: 0o600 });
  renameSync(temporal, ruta);
  const hash = sha256(texto);
  writeFileSync(`${ruta}.sha256`, `${hash}  ${ruta.split(/[\\/]/).at(-1)}\n`, "utf8");
  return hash;
}

/** Lee un respaldo del disco comprobando antes el hash del archivo entero. */
export function leerRespaldo(ruta: string): unknown {
  const texto = readFileSync(ruta, "utf8");
  const [esperado] = readFileSync(`${ruta}.sha256`, "utf8").split(/\s+/);
  if (sha256(texto) !== esperado) throw new ErrorRespaldo("El archivo del respaldo no coincide con su hash: está alterado o incompleto");
  return JSON.parse(texto);
}
