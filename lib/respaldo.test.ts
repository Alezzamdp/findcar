import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { type Ambito, cargarAmbito, conAmbito, ErrorPermiso } from "./agencia-actual";
import {
  agregarEventoVehiculo,
  agregarFotoVehiculo,
  agregarGastoVehiculo,
  conexionBd,
  configurarCapaDeDatos,
  editarVehiculo,
  guardarCopiaInstrucciones,
  guardarLogo,
  guardarMutaciones,
  leerBd,
  leerVehiculos,
  modificarConfiguracionGuardada,
  reiniciarBd,
} from "./bd";
import type { ConfiguracionGuardada } from "./configuracion";
import { crearLead, textoHueco } from "./negocio";
import { calcularHashRespaldo, ErrorRespaldo, escribirRespaldo, exportarAgencia, importarAgencia, leerRespaldo, type Respaldo, validarRespaldo } from "./respaldo";

// Exportar, importar y restaurar con la capa de datos real, con RLS activo (rol app_crm), en PGlite en memoria.
// El respaldo de prueba se escribe en .pruebas-tmp/ dentro del proyecto (nunca en datos/ ni en C:).

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const CARPETA = path.join(process.cwd(), ".pruebas-tmp", "respaldo");
const HUECO = "2026-12-21T11:00";

let A = "";
let B = "";
let C = "";
let ambito: Record<string, Ambito> = {};
const como = <T>(quien: string, fn: () => Promise<T>) => conAmbito(ambito[quien], fn);
/** Recalcula el hash como lo haría alguien que manipula el archivo a propósito. */
const reselar = (r: Respaldo) => {
  r.sha256 = calcularHashRespaldo(r);
  return r;
};
const canon = (tablas: Respaldo["tablas"]) => createHash("sha256").update(JSON.stringify(tablas)).digest("hex");

async function agencia(bd: Awaited<ReturnType<typeof conexionBd>>, slug: string) {
  const [f] = await bd.filas<{ id: string }>("INSERT INTO agencias (slug, nombre) VALUES ($1, $2) RETURNING id", [slug, slug.toUpperCase()]);
  await bd.ejecutar("INSERT INTO ajustes (agencia_id, leads_prueba) VALUES ($1, false)", [f.id]);
  await bd.ejecutar("INSERT INTO agencia_conexiones (agencia_id) VALUES ($1)", [f.id]);
  return f.id;
}

async function miembro(bd: Awaited<ReturnType<typeof conexionBd>>, ag: string, clave: string, rol: string) {
  const [u] = await bd.filas<{ id: string }>("INSERT INTO usuarios (email) VALUES ($1) RETURNING id", [`${clave.toLowerCase()}@respaldo.test`]);
  await bd.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, $3)", [ag, u.id, rol]);
  ambito[clave] = await cargarAmbito(bd, { via: "usuario", usuarioId: u.id, agenciaId: ag });
  return u.id;
}

beforeAll(async () => {
  rmSync(CARPETA, { recursive: true, force: true });
  mkdirSync(CARPETA, { recursive: true });
  configurarCapaDeDatos({ usarRolApp: true });
  const bd = await conexionBd();
  A = await agencia(bd, "resp-a");
  B = await agencia(bd, "resp-b");
  C = await agencia(bd, "resp-c");
  await miembro(bd, A, "ownerA", "propietario");
  await miembro(bd, A, "adminA", "administrador");
  await miembro(bd, A, "vendA", "vendedor");
  await miembro(bd, B, "ownerB", "propietario");
  await miembro(bd, C, "ownerC", "propietario");
  // Un administrador al que el propietario le quitó el permiso de ver costos: puede exportar, pero sin costos.
  const uSinCostos = await miembro(bd, A, "adminSinCostos", "administrador");
  await bd.ejecutar("INSERT INTO membresia_permisos (agencia_id, usuario_id, permiso, concedido) VALUES ($1, $2, 'ver_costos', false), ($1, $2, 'ver_gastos', false)", [A, uSinCostos]);
  ambito.adminSinCostos = await cargarAmbito(bd, { via: "usuario", usuarioId: uSinCostos, agenciaId: A });

  // Datos ricos en A; algo parecido (mismos ids) en B para comprobar que no se cuela nada.
  for (const quien of ["ownerA", "ownerB"]) {
    await como(quien, async () => {
      const l1 = crearLead({ telefono: "5491122223333", perfilId: "autos", perfilNombre: "Autos", nombre: `Lead de ${quien}`, origen: "whatsapp", creadoEn: 1, mensajes: [{ id: "m1", de: "cliente", texto: "hola", ts: 2 }, { id: "m2", de: "agente", texto: "buenas", ts: 3 }, { id: "m0", de: "cliente", texto: "primero en el reloj", ts: 1 }] });
      await guardarMutaciones([
        { t: "lead", lead: l1 },
        { t: "reserva", ts: 4, hueco: { id: HUECO, texto: textoHueco(HUECO) }, reserva: { huecoId: HUECO, texto: textoHueco(HUECO), leadId: l1.id, nombre: "X", perfilNombre: "Autos" } },
        { t: "nota", leadId: l1.id, nota: { id: "n1", texto: `nota de ${quien}`, ts: 5 } },
        { t: "tarea", leadId: l1.id, tarea: { id: "t1", texto: "llamar", hecha: false, ts: 5 } },
      ]);
      await guardarLogo("autos", `${PNG}#${quien}`);
      await modificarConfiguracionGuardada((): ConfiguracionGuardada => ({ version: 1, rev: 1, perfiles: { autos: { negocio: { nombre: `Negocio ${quien}` } } }, sistema: {} }));
      await guardarCopiaInstrucciones("autos", { texto: `instrucciones ${quien}`, hash: "h", origen: "x", guardadaEn: 1 });
    });
  }
  await bd.ejecutar("INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, patente, estado, ingreso, precio) VALUES ($1, 'v1', 'V-1', 'Toyota', 'Hilux', 'AB123CD', 'disponible', 1, 1000), ($1, 'v2', 'V-2', 'VW', 'Gol', NULL, 'vendido', 2, 500)", [A]);
  await bd.ejecutar("INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, estado, ingreso) VALUES ($1, 'v1', 'V-1', 'Otro', 'De B', 'disponible', 1)", [B]);
  await como("ownerA", async () => {
    await agregarFotoVehiculo("v1", PNG);
    await agregarFotoVehiculo("v1", `${PNG.replace("AAAA", "BBBB")}`);
    await editarVehiculo("v1", { costo: 700, precioVentaReal: 950 });
    await agregarEventoVehiculo("v1", { tipo: "service", fecha: "2026-03-01", km: 10, titulo: "Service", detalle: "aceite", gravedad: null, monto: 45 });
    await agregarGastoVehiculo("v1", { tipo: "reacondicionamiento", concepto: "pintura", monto: 70, fecha: "2026-03-02" });
  });
  await como("ownerB", () => agregarFotoVehiculo("v1", PNG));
}, 120_000);

describe("exportar", () => {
  it("incluye todas las tablas, los hashes de las fotos y el de todo el contenido", async () => {
    const r = await como("ownerA", () => exportarAgencia());
    expect(r.costos).toBe("incluidos");
    expect(r.gastos).toBe("incluidos");
    for (const t of ["leads", "mensajes", "visitas", "notas", "tareas", "actividad", "vehiculos", "vehiculo_eventos", "vehiculo_fotos", "vehiculo_costos", "vehiculo_gastos", "ajustes"]) {
      expect(r.tablas[t], t).toBeDefined();
    }
    expect(r.tablas.leads).toHaveLength(1);
    expect(r.tablas.mensajes.map((m) => m.id)).toEqual(["m1", "m2", "m0"]); // en el orden en que se guardaron
    expect(r.tablas.vehiculo_fotos).toHaveLength(2);
    expect(r.archivos.filter((a) => a.origen === "vehiculo_fotos")).toHaveLength(2);
    expect(r.archivos.find((a) => a.origen === "ajustes.logos")?.id).toBe("autos");
    expect(r.archivos.every((a) => /^[0-9a-f]{64}$/.test(a.sha256))).toBe(true);
    expect(() => validarRespaldo(r)).not.toThrow();
  });

  it("solo trae lo de la agencia del ámbito: nada de B", async () => {
    const texto = JSON.stringify(await como("ownerA", () => exportarAgencia()));
    expect(texto).not.toMatch(/ownerB|Otro|De B|resp-b/);
  });

  it("los datos privados del vehículo no viajan en `vehiculos`: costo y monto van en sus tablas con permiso", async () => {
    const r = await como("ownerA", () => exportarAgencia());
    expect(Object.keys(r.tablas.vehiculos[0])).not.toContain("costo");
    expect(Object.keys(r.tablas.vehiculo_eventos[0])).not.toContain("monto");
    expect(r.tablas.vehiculo_costos[0]).toMatchObject({ vehiculo_id: "v1", costo: 700, precio_venta_real: 950 });
    expect(Object.keys(r.tablas.vehiculo_costos[0])).not.toContain("actualizado_por");
    expect(r.tablas.vehiculo_gastos.map((g) => g.monto).sort()).toEqual([45, 70]);
  });

  it("sin permiso de ver costos, el respaldo dice que los OMITIÓ (no que no hay)", async () => {
    const r = await como("adminSinCostos", () => exportarAgencia());
    expect(r.costos).toBe("omitidos");
    expect(r.gastos).toBe("omitidos");
    expect(r.tablas.vehiculo_costos).toBeUndefined();
    expect(r.tablas.vehiculo_gastos).toBeUndefined();
    expect(JSON.stringify(r)).not.toMatch(/\b700\b|pintura/);
  });

  it("el vendedor no puede exportar", async () => {
    await expect(como("vendA", () => exportarAgencia())).rejects.toThrow(ErrorPermiso);
  });
});

describe("validar un respaldo (sin tocar la base de datos)", () => {
  const original = async () => structuredClone(await como("ownerA", () => exportarAgencia()));
  it("una foto cambiada no coincide con su hash", async () => {
    const r = await original();
    r.tablas.vehiculo_fotos[0].datos = "AAAA";
    expect(() => validarRespaldo(r)).toThrow(ErrorRespaldo);
    expect(() => validarRespaldo(r)).toThrow(/hashes|alterado/);
  });

  it("un hash de contenido cambiado se detecta", async () => {
    const r = await original();
    (r.tablas.leads[0] as Record<string, unknown>).nombre = "Otro nombre";
    expect(() => validarRespaldo(r)).toThrow(/hash del respaldo/);
  });

  it("una referencia a un lead que no está se rechaza aunque el hash esté recalculado", async () => {
    const r = await original();
    r.tablas.notas[0].lead_id = "no-existe";
    expect(() => validarRespaldo(reselar(r))).toThrow(/apunta a «no-existe»/);
  });

  it("una fila con agencia_id (la de otra agencia) se rechaza", async () => {
    const r = await original();
    r.tablas.leads[0].agencia_id = B;
    expect(() => validarRespaldo(reselar(r))).toThrow(/agencia_id no puede venir/);
  });

  it("una columna que no existe, una tabla desconocida y una clave repetida se rechazan", async () => {
    const base = await original();
    const permitidas = Object.fromEntries(Object.keys(base.tablas).map((t) => [t, Object.keys(base.tablas[t][0] ?? {})]));
    const r1 = await original();
    r1.tablas.leads[0].columna_inventada = 1;
    expect(() => validarRespaldo(reselar(r1), permitidas)).toThrow(/columna conocida/);
    const r2 = await original();
    r2.tablas.usuarios = [{ id: "x" }];
    expect(() => validarRespaldo(reselar(r2))).toThrow(/Tabla desconocida/);
    const r3 = await original();
    r3.tablas.notas.push({ ...r3.tablas.notas[0] });
    expect(() => validarRespaldo(reselar(r3))).toThrow(/Clave repetida/);
  });

  it("un formato desconocido se rechaza", async () => {
    const r = await original();
    (r as unknown as Record<string, unknown>).formato = "otro/9";
    expect(() => validarRespaldo(r)).toThrow(/Formato/);
  });
});

describe("importar y restaurar", () => {
  it("exportar A e importarlo en una agencia vacía deja una copia idéntica (mismas tablas, mismo hash)", async () => {
    const r = await como("ownerA", () => exportarAgencia());
    const resultado = await como("ownerC", () => importarAgencia(r));
    expect(resultado.costosImportados).toBe(true);
    expect(resultado.filas.mensajes).toBe(3);
    const copia = await como("ownerC", () => exportarAgencia());
    expect(canon(copia.tablas)).toBe(canon(r.tablas));
    expect(copia.sha256).toBe(r.sha256);
    expect(copia.archivos).toEqual(r.archivos);
    // Y lo importado se ve por la capa de datos normal.
    const bd = await como("ownerC", () => leerBd());
    expect(Object.values(bd.leads)[0].mensajes.map((m) => m.id)).toEqual(["m1", "m2", "m0"]);
    expect((await como("ownerC", () => leerVehiculos())).vehiculos.find((v) => v.id === "v1")).toMatchObject({ costo: 700, gastos: 115, fotos: expect.any(Array) });
  });

  it("A y B no se han movido por exportar ni por importar", async () => {
    expect((await como("ownerB", () => exportarAgencia())).tablas.vehiculos).toHaveLength(1);
    expect((await como("ownerA", () => exportarAgencia())).tablas.vehiculos).toHaveLength(2);
  });

  it("no entra en una agencia que ya tiene datos, y no deja nada a medias", async () => {
    const r = await como("ownerA", () => exportarAgencia());
    await expect(como("ownerC", () => importarAgencia(r))).rejects.toThrow(/ya tiene datos/);
    await expect(como("ownerB", () => importarAgencia(r))).rejects.toThrow(/ya tiene datos/);
    expect((await como("ownerB", () => exportarAgencia())).tablas.vehiculos).toHaveLength(1);
  });

  it("solo quien tiene «reiniciar_datos» (el propietario) puede importar", async () => {
    const r = await como("ownerA", () => exportarAgencia());
    await expect(como("adminA", () => importarAgencia(r))).rejects.toThrow(ErrorPermiso);
    await expect(como("vendA", () => importarAgencia(r))).rejects.toThrow(ErrorPermiso);
  });

  it("un respaldo que la base de datos rechaza en la ÚLTIMA tabla deshace también lo ya insertado", async () => {
    const r = structuredClone(await como("ownerA", () => exportarAgencia()));
    // Pasa la validación (hash recalculado) pero la base rechaza el tipo de gasto: ocurre después de insertar leads, vehículos…
    r.tablas.vehiculo_gastos[0].tipo = "tipo-que-no-existe";
    reselar(r);
    expect(() => validarRespaldo(r)).not.toThrow();
    const bd = await conexionBd();
    const D = await agencia(bd, `resp-d-${Date.now()}`);
    const clave = `ownerD${Date.now()}`;
    await miembro(bd, D, clave, "propietario");
    await expect(como(clave, () => importarAgencia(r))).rejects.toThrow(/check|violates/i);
    const [n] = await bd.filas<{ n: number }>(
      "SELECT (SELECT count(*) FROM leads WHERE agencia_id = $1)::int + (SELECT count(*) FROM mensajes WHERE agencia_id = $1)::int + (SELECT count(*) FROM vehiculos WHERE agencia_id = $1)::int + (SELECT count(*) FROM vehiculo_fotos WHERE agencia_id = $1)::int AS n",
      [D],
    );
    expect(n.n).toBe(0);
  });

  it("un respaldo sin costos (omitidos) se restaura sin costos y sin inventar ninguno", async () => {
    const sin = await como("adminSinCostos", () => exportarAgencia());
    const bd = await conexionBd();
    const E = await agencia(bd, `resp-e-${Date.now()}`);
    const clave = `ownerE${Date.now()}`;
    await miembro(bd, E, clave, "propietario");
    const resultado = await como(clave, () => importarAgencia(sin));
    expect(resultado.costosImportados).toBe(false);
    const filas = await bd.filas<{ n: number }>("SELECT (SELECT count(*) FROM vehiculo_costos WHERE agencia_id = $1)::int + (SELECT count(*) FROM vehiculo_gastos WHERE agencia_id = $1)::int AS n", [E]);
    expect(filas[0].n).toBe(0);
    expect((await como(clave, () => exportarAgencia())).costos).toBe("incluidos"); // el propietario de E sí puede verlos: no hay
    expect((await como(clave, () => exportarAgencia())).tablas.vehiculo_costos).toEqual([]);
  });
});

describe("el respaldo en disco", () => {
  it("se escribe con su hash, se lee de vuelta y detecta que el archivo se tocó", async () => {
    const r = await como("ownerA", () => exportarAgencia());
    const ruta = path.join(CARPETA, "agencia-a.json");
    const hash = escribirRespaldo(ruta, r);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    const leido = leerRespaldo(ruta) as Respaldo;
    expect(() => validarRespaldo(leido)).not.toThrow();
    expect(leido.sha256).toBe(r.sha256);
    writeFileSync(ruta, readFileSync(ruta, "utf8").replace("Lead de ownerA", "Lead de ownerX"), "utf8");
    expect(() => leerRespaldo(ruta)).toThrow(/no coincide con su hash/);
  });
});

describe("restaurar en una base de datos nueva (desde cero)", () => {
  it("una base vacía con las migraciones aplicadas recupera todo el respaldo, hash por hash", async () => {
    const r = await como("ownerA", () => exportarAgencia());
    const ruta = path.join(CARPETA, "completo.json");
    escribirRespaldo(ruta, r);

    const g = globalThis as unknown as { __bd?: Promise<unknown>; __ambitoLocal?: unknown; __ctxClave?: string };
    const antes = { bd: g.__bd, ambito: g.__ambitoLocal, clave: g.__ctxClave };
    try {
      g.__bd = undefined; // una base nueva, en memoria, con el esquema de las migraciones
      g.__ambitoLocal = undefined;
      // La agencia local de la base nueva trae los ejemplos: se vacía como propietario antes de restaurar.
      await reiniciarBd(undefined, { ejemplos: false });
      const resultado = await importarAgencia(leerRespaldo(ruta));
      expect(resultado.filas.vehiculo_fotos).toBe(2);
      const restaurado = await exportarAgencia();
      expect(canon(restaurado.tablas)).toBe(canon(r.tablas));
      expect(restaurado.archivos).toEqual(r.archivos);
      expect(restaurado.sha256).toBe(r.sha256);
    } finally {
      await (await conexionBd()).cerrar();
      g.__bd = antes.bd;
      g.__ambitoLocal = antes.ambito;
      g.__ctxClave = antes.clave;
    }
  });
});
