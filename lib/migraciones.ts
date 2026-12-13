import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Conexion } from "./conexion";

// Migraciones versionadas de la base de datos. Cada archivo de `migraciones/` se llama
// `NNNN_nombre.sql` y se aplica una sola vez, en orden, dentro de una transacción. Los bloques de
// un archivo se separan con una línea `-- @@` (así caben las funciones, que llevan `;` dentro).
// Lo aplicado queda en `schema_migraciones` con su suma de control: si alguien edita una migración
// ya aplicada, el arranque falla en vez de seguir con un esquema que nadie sabe cómo es.

export interface Migracion {
  version: string;
  nombre: string;
  sentencias: string[];
  /** SHA-256 del archivo tal cual está en disco. */
  suma: string;
}

export interface ResultadoMigrar {
  aplicadas: string[];
  yaAplicadas: string[];
}

const SEPARADOR = /^-- @@\s*$/m;
const NOMBRE_ARCHIVO = /^(\d{4})_([a-z0-9_]+)\.sql$/;
/** Cualquier número fijo vale: es la llave para que dos procesos no migren a la vez. */
const LLAVE_MIGRACIONES = 7_301_225;

// Se fija al cargar el módulo: algunas pruebas y scripts cambian de carpeta de trabajo y las migraciones
// siguen estando en la del proyecto.
const CARPETA_MIGRACIONES = path.join(/*turbopackIgnore: true*/ process.cwd(), "migraciones");

export function carpetaDeMigraciones(): string {
  return CARPETA_MIGRACIONES;
}

/** Un bloque que solo tiene comentarios y espacios no es una sentencia. */
function tieneSql(bloque: string): boolean {
  return bloque.split("\n").some((linea) => linea.trim() !== "" && !linea.trim().startsWith("--"));
}

export function leerMigraciones(carpeta = carpetaDeMigraciones()): Migracion[] {
  const archivos = readdirSync(carpeta)
    .filter((a) => a.endsWith(".sql"))
    .sort();
  const vistas = new Set<string>();
  return archivos.map((archivo) => {
    const m = NOMBRE_ARCHIVO.exec(archivo);
    if (!m) throw new Error(`Migración con nombre inválido: ${archivo} (debe ser NNNN_nombre.sql)`);
    if (vistas.has(m[1])) throw new Error(`Versión de migración repetida: ${m[1]}`);
    vistas.add(m[1]);
    const texto = readFileSync(path.join(carpeta, archivo), "utf8").replace(/\r\n/g, "\n");
    const sentencias = texto
      .split(SEPARADOR)
      .map((b) => b.trim())
      .filter(tieneSql);
    return { version: m[1], nombre: m[2], sentencias, suma: createHash("sha256").update(texto).digest("hex") };
  });
}

interface FilaAplicada {
  version: string;
  nombre: string;
  suma: string;
}

/**
 * Aplica las migraciones pendientes. `hasta` (una versión) sirve para probar estados intermedios.
 * No toca nada si todo está aplicado: se puede llamar en cada arranque.
 */
export async function migrar(bd: Conexion, opciones: { carpeta?: string; hasta?: string } = {}): Promise<ResultadoMigrar> {
  const todas = leerMigraciones(opciones.carpeta);
  await bd.ejecutar(`CREATE TABLE IF NOT EXISTS schema_migraciones (
    version text PRIMARY KEY,
    nombre text NOT NULL,
    suma text NOT NULL,
    aplicada_en bigint NOT NULL
  )`);
  const resultado: ResultadoMigrar = { aplicadas: [], yaAplicadas: [] };
  for (const migracion of todas) {
    if (opciones.hasta && migracion.version > opciones.hasta) break;
    await bd.transaccion(async (c) => {
      await c.filas("SELECT pg_advisory_xact_lock($1)", [LLAVE_MIGRACIONES]);
      const [previa] = await c.filas<FilaAplicada>("SELECT version, nombre, suma FROM schema_migraciones WHERE version = $1", [migracion.version]);
      if (previa) {
        if (previa.suma !== migracion.suma) {
          throw new Error(`La migración ${migracion.version}_${migracion.nombre} ya estaba aplicada pero el archivo cambió. No se edita una migración aplicada: crea una nueva.`);
        }
        resultado.yaAplicadas.push(migracion.version);
        return;
      }
      for (const sentencia of migracion.sentencias) await c.ejecutar(sentencia);
      await c.ejecutar("INSERT INTO schema_migraciones (version, nombre, suma, aplicada_en) VALUES ($1, $2, $3, $4)", [
        migracion.version,
        migracion.nombre,
        migracion.suma,
        Date.now(),
      ]);
      resultado.aplicadas.push(migracion.version);
    });
  }
  return resultado;
}

/** Las versiones aplicadas, para diagnóstico (`/api/estado`, el informe). */
export async function versionesAplicadas(bd: Conexion): Promise<string[]> {
  const filas = await bd.filas<{ version: string }>("SELECT version FROM schema_migraciones ORDER BY version").catch(() => []);
  return filas.map((f) => f.version);
}
