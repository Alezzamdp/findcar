import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Conexion, conectar } from "./conexion";
import { leerMigraciones, migrar, versionesAplicadas } from "./migraciones";

const abiertas: Conexion[] = [];
async function nueva(): Promise<Conexion> {
  const bd = await conectar();
  abiertas.push(bd);
  return bd;
}
afterEach(async () => {
  while (abiertas.length) await abiertas.pop()!.cerrar();
});

describe("migraciones versionadas", () => {
  it("las migraciones del repositorio tienen versiones únicas y ordenadas", () => {
    const m = leerMigraciones();
    expect(m.length).toBeGreaterThan(3);
    expect(m.map((x) => x.version)).toEqual([...m.map((x) => x.version)].sort());
    expect(new Set(m.map((x) => x.version)).size).toBe(m.length);
  });

  it("desde cero: aplica todo y una segunda vez no repite nada", async () => {
    const bd = await nueva();
    const a = await migrar(bd);
    expect(a.aplicadas.length).toBe(leerMigraciones().length);
    expect(a.yaAplicadas).toEqual([]);
    const b = await migrar(bd);
    expect(b.aplicadas).toEqual([]);
    expect(b.yaAplicadas).toEqual(a.aplicadas);
    expect(await versionesAplicadas(bd)).toEqual(a.aplicadas);
  });

  it("una base vacía no crea ninguna agencia", async () => {
    const bd = await nueva();
    await migrar(bd);
    expect(await bd.filas("SELECT 1 FROM agencias")).toHaveLength(0);
  });

  it("los datos de una base de agencia única pasan a la agencia principal sin perder filas", async () => {
    const bd = await nueva();
    await migrar(bd, { hasta: "0001" });
    await bd.ejecutar(
      `INSERT INTO leads (id, telefono, perfil_id, perfil_nombre, nombre, origen, estado, datos, huecos_ofrecidos, creado_en, actualizado_en, cambio_estado_en)
       VALUES ('549111:autos', '549111', 'autos', 'Autos', 'Ana', 'whatsapp', 'nuevo', '{}', '[]', 1, 1, 1)`,
    );
    await bd.ejecutar(`INSERT INTO mensajes (lead_id, id, de, texto, ts) VALUES ('549111:autos', 'm1', 'cliente', 'hola', 1)`);
    await bd.ejecutar(`INSERT INTO visitas (hueco_id, lead_id, texto, nombre, perfil_nombre, prueba) VALUES ('2026-12-14T10:00', '549111:autos', 't', 'Ana', 'Autos', false)`);
    await bd.ejecutar(`INSERT INTO ajustes (id, leads_prueba) VALUES (1, false)`);
    await bd.ejecutar(
      `INSERT INTO vehiculos (id, codigo, marca, modelo, ingreso, costo) VALUES ('v1', 'A-1', 'Toyota', 'Hilux', 1, 100)`,
    );
    await bd.ejecutar(`INSERT INTO vehiculo_eventos (id, vehiculo_id, tipo, fecha, titulo, ts) VALUES ('e1', 'v1', 'service', '2026-01-01', 'Service', 1)`);
    await migrar(bd);
    const agencias = await bd.filas<{ id: string; slug: string }>("SELECT id, slug FROM agencias");
    expect(agencias).toHaveLength(1);
    for (const t of ["leads", "mensajes", "visitas", "ajustes", "vehiculos", "vehiculo_eventos"]) {
      const f = await bd.filas<{ n: number; sin: number }>(
        `SELECT count(*)::int n, count(*) FILTER (WHERE agencia_id <> $1)::int sin FROM ${t}`,
        [agencias[0].id],
      );
      expect(f[0], t).toEqual({ n: 1, sin: 0 });
    }
  });

  it("se niega a seguir si una migración ya aplicada cambió en disco", async () => {
    const carpeta = mkdtempSync(path.join(os.tmpdir(), "mig-"));
    try {
      writeFileSync(path.join(carpeta, "0001_a.sql"), "CREATE TABLE t1 (id int)\n");
      const bd = await nueva();
      await migrar(bd, { carpeta });
      writeFileSync(path.join(carpeta, "0001_a.sql"), "CREATE TABLE t1 (id int, x int)\n");
      await expect(migrar(bd, { carpeta })).rejects.toThrow(/ya estaba aplicada/);
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
  });

  it("si una sentencia falla, la migración entera se deshace", async () => {
    const carpeta = mkdtempSync(path.join(os.tmpdir(), "mig-"));
    try {
      writeFileSync(path.join(carpeta, "0001_rota.sql"), "CREATE TABLE ok1 (id int)\n-- @@\nCREATE TABLE ok1 (id int)\n");
      const bd = await nueva();
      await expect(migrar(bd, { carpeta })).rejects.toThrow();
      expect(await bd.filas("SELECT to_regclass('public.ok1') AS r")).toEqual([{ r: null }]);
      expect(await versionesAplicadas(bd)).toEqual([]);
    } finally {
      rmSync(carpeta, { recursive: true, force: true });
    }
  });
});
