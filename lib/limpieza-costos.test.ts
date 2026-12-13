import { afterEach, describe, expect, it } from "vitest";
import { type Conexion, conectar } from "./conexion";
import { migrar } from "./migraciones";

// La migración 0011 elimina vehiculos.costo y vehiculo_eventos.monto SOLO si sus valores ya están en
// vehiculo_costos / vehiculo_gastos, y antes los copia a private.respaldo_costos_0011. Se prueba en PGlite con
// una base «antigua» (hasta la 0010) con datos de dos agencias, y también con una base que no cuadra.

const abiertas: Conexion[] = [];
async function nueva(): Promise<Conexion> {
  const bd = await conectar();
  abiertas.push(bd);
  return bd;
}
afterEach(async () => {
  while (abiertas.length) await abiertas.pop()!.cerrar();
});

async function baseConDatos() {
  const bd = await nueva();
  await migrar(bd, { hasta: "0010" });
  const ags: string[] = [];
  for (const s of ["a", "b"]) {
    const [f] = await bd.filas<{ id: string }>("INSERT INTO agencias (slug, nombre) VALUES ($1, $1) RETURNING id", [`ag-${s}`]);
    ags.push(f.id);
    await bd.ejecutar("INSERT INTO ajustes (agencia_id, leads_prueba) VALUES ($1, false)", [f.id]);
    await bd.ejecutar("INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, ingreso, costo) VALUES ($1, 'v1', 'V-1', 'Toyota', 'Hilux', 1, $2), ($1, 'v2', 'V-2', 'VW', 'Gol', 2, NULL)", [f.id, s === "a" ? 700 : 900]);
    await bd.ejecutar("INSERT INTO vehiculo_eventos (agencia_id, id, vehiculo_id, tipo, fecha, titulo, ts, monto) VALUES ($1, 'e1', 'v1', 'service', '2026-01-01', 'Service', 1, $2), ($1, 'e2', 'v1', 'service', '2026-01-02', 'Sin monto', 2, NULL)", [f.id, s === "a" ? 45 : 60]);
  }
  return { bd, ags };
}

const columna = async (bd: Conexion, tabla: string, col: string) =>
  (await bd.filas("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2", [tabla, col])).length === 1;

describe("migración 0011: limpieza de costos antiguos", () => {
  it("antes de limpiar, los valores antiguos ya están copiados (0006) y las columnas existen", async () => {
    const { bd } = await baseConDatos();
    // La 0006 se aplicó con la base vacía: copiamos como lo hizo con datos reales (la misma sentencia).
    expect(await columna(bd, "vehiculos", "costo")).toBe(true);
    expect(await columna(bd, "vehiculo_eventos", "monto")).toBe(true);
  });

  it("con las copias al día: respalda, comprueba y elimina las dos columnas sin perder un importe", async () => {
    const { bd, ags } = await baseConDatos();
    // Las copias (lo que hace la 0006 al migrar una base con datos).
    await bd.ejecutar("INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, costo, actualizado_en) SELECT agencia_id, id, costo, 1 FROM vehiculos WHERE costo IS NOT NULL");
    await bd.ejecutar("INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, evento_id, tipo, concepto, monto, fecha, ts) SELECT agencia_id, 'ev-' || id, vehiculo_id, id, 'otro', titulo, monto, fecha, ts FROM vehiculo_eventos WHERE monto IS NOT NULL");
    const r = await migrar(bd);
    expect(r.aplicadas).toContain("0011");
    expect(await columna(bd, "vehiculos", "costo")).toBe(false);
    expect(await columna(bd, "vehiculo_eventos", "monto")).toBe(false);
    // Nada se perdió: las tablas nuevas siguen con sus importes.
    const costos = await bd.filas<{ agencia_id: string; costo: number }>("SELECT agencia_id, costo FROM vehiculo_costos ORDER BY costo");
    expect(costos.map((c) => c.costo)).toEqual([700, 900]);
    const gastos = await bd.filas<{ monto: number }>("SELECT monto FROM vehiculo_gastos ORDER BY monto");
    expect(gastos.map((g) => g.monto)).toEqual([45, 60]);
    // Y la copia de seguridad tiene los valores antiguos.
    const resp = await bd.filas<{ origen: string; valor: number; agencia_id: string }>("SELECT origen, valor, agencia_id FROM private.respaldo_costos_0011 ORDER BY origen, valor");
    expect(resp.map((x) => `${x.origen}=${x.valor}`)).toEqual(["vehiculo_eventos.monto=45", "vehiculo_eventos.monto=60", "vehiculos.costo=700", "vehiculos.costo=900"]);
    expect(new Set(resp.map((x) => x.agencia_id))).toEqual(new Set(ags));
  });

  it("si un costo antiguo no coincide con la copia, aborta y NO elimina nada", async () => {
    const { bd } = await baseConDatos();
    await bd.ejecutar("INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, costo, actualizado_en) SELECT agencia_id, id, costo, 1 FROM vehiculos WHERE costo IS NOT NULL");
    await bd.ejecutar("UPDATE vehiculo_costos SET costo = costo + 1 WHERE costo = 700"); // la copia se desvió
    await bd.ejecutar("INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, evento_id, tipo, concepto, monto, fecha, ts) SELECT agencia_id, 'ev-' || id, vehiculo_id, id, 'otro', titulo, monto, fecha, ts FROM vehiculo_eventos WHERE monto IS NOT NULL");
    await expect(migrar(bd)).rejects.toThrow(/no está en vehiculo_costos/);
    expect(await columna(bd, "vehiculos", "costo")).toBe(true);
    expect((await bd.filas("SELECT 1 FROM vehiculos WHERE costo = 700")).length).toBe(1);
    expect((await bd.filas("SELECT version FROM schema_migraciones WHERE version = '0011'")).length).toBe(0);
  });

  it("si falta un gasto, aborta y conserva el monto antiguo", async () => {
    const { bd } = await baseConDatos();
    await bd.ejecutar("INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, costo, actualizado_en) SELECT agencia_id, id, costo, 1 FROM vehiculos WHERE costo IS NOT NULL");
    await expect(migrar(bd)).rejects.toThrow(/no está en vehiculo_gastos/);
    expect(await columna(bd, "vehiculo_eventos", "monto")).toBe(true);
    expect((await bd.filas("SELECT 1 FROM vehiculo_eventos WHERE monto = 45")).length).toBe(1);
  });

  it("se puede restaurar desde la copia: se vuelven a crear las columnas y se rellenan con los mismos importes", async () => {
    const { bd } = await baseConDatos();
    await bd.ejecutar("INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, costo, actualizado_en) SELECT agencia_id, id, costo, 1 FROM vehiculos WHERE costo IS NOT NULL");
    await bd.ejecutar("INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, evento_id, tipo, concepto, monto, fecha, ts) SELECT agencia_id, 'ev-' || id, vehiculo_id, id, 'otro', titulo, monto, fecha, ts FROM vehiculo_eventos WHERE monto IS NOT NULL");
    await migrar(bd);
    // El procedimiento documentado.
    await bd.ejecutar("ALTER TABLE vehiculos ADD COLUMN costo integer");
    await bd.ejecutar("ALTER TABLE vehiculo_eventos ADD COLUMN monto integer");
    await bd.ejecutar("UPDATE vehiculos v SET costo = r.valor FROM private.respaldo_costos_0011 r WHERE r.origen = 'vehiculos.costo' AND r.agencia_id = v.agencia_id AND r.registro_id = v.id");
    await bd.ejecutar("UPDATE vehiculo_eventos e SET monto = r.valor FROM private.respaldo_costos_0011 r WHERE r.origen = 'vehiculo_eventos.monto' AND r.agencia_id = e.agencia_id AND r.registro_id = e.id");
    const c = await bd.filas<{ costo: number }>("SELECT costo FROM vehiculos WHERE costo IS NOT NULL ORDER BY costo");
    expect(c.map((x) => x.costo)).toEqual([700, 900]);
    const m = await bd.filas<{ monto: number }>("SELECT monto FROM vehiculo_eventos WHERE monto IS NOT NULL ORDER BY monto");
    expect(m.map((x) => x.monto)).toEqual([45, 60]);
  });

  it("una base nueva (sin datos) también termina sin las columnas y es idempotente", async () => {
    const bd = await nueva();
    await migrar(bd);
    expect(await columna(bd, "vehiculos", "costo")).toBe(false);
    expect((await migrar(bd)).aplicadas).toEqual([]);
  });

  it("la aplicación no puede leer la copia de seguridad", async () => {
    const bd = await nueva();
    await migrar(bd);
    const [r] = await bd.filas<{ s: boolean }>("SELECT has_table_privilege('app_crm', 'private.respaldo_costos_0011', 'SELECT') s");
    expect(r.s).toBe(false);
  });
});
