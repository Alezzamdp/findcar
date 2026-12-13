import { beforeAll, describe, expect, it } from "vitest";
import { type Ambito, cargarAmbito, conAmbito, ErrorPermiso } from "./agencia-actual";
import {
  actualizarEntregas,
  agregarEventoVehiculo,
  agregarFotoVehiculo,
  agregarGastoVehiculo,
  borrarFotoVehiculo,
  borrarVehiculo,
  configurarCapaDeDatos,
  conexionBd,
  crearVehiculo,
  editarVehiculo,
  guardarAjustes,
  guardarCopiaInstrucciones,
  guardarLogo,
  guardarMutaciones,
  leerBd,
  leerCatalogoPublico,
  leerConfiguracionGuardada,
  leerCopiasInstrucciones,
  leerFotoPublica,
  leerFotoVehiculo,
  leerGastosVehiculo,
  leerLead,
  leerLogo,
  leerReservas,
  leerStockParaAsistente,
  leerVehiculos,
  modificarConfiguracionGuardada,
  registrarMensaje,
  reiniciarBd,
  resolverAgenciaDeWebhook,
} from "./bd";
import { escucharServidor, type EventoServidor } from "./eventos";
import { crearLead, textoHueco } from "./negocio";
import type { ConfiguracionGuardada } from "./configuracion";

// La capa de datos real (lib/bd.ts) con DOS agencias ficticias, A y B, que comparten a propósito
// teléfono, id de lead, hora de visita e id de vehículo.
//
//  · GRUPO 1 («sin RLS»): la conexión del servidor es superusuario y se salta RLS. Lo que se prueba es que la
//    PROPIA capa de datos filtra por agencia (sus consultas llevan el filtro explícito, no se apoyan en la base).
//  · GRUPO 2 («con RLS»): las mismas pruebas con cada transacción ejecutada como el rol app_crm y RLS activo.
//
// Motor: PGlite en memoria. No comprueba el pooler, los roles ni el JWT de Supabase.

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const TEL = "5491100000000";
const HUECO = "2026-12-20T10:00";

interface Escenario {
  A: string;
  B: string;
  ambito: Record<"ownerA" | "adminA" | "vendA" | "sisA" | "ownerB" | "vendB" | "sisB", Ambito>;
  usuarios: Record<string, string>;
}

async function crearEscenario(sufijo: string): Promise<Escenario> {
  const bd = await conexionBd();
  const agencias: Record<string, string> = {};
  for (const x of ["a", "b"]) {
    const [f] = await bd.filas<{ id: string }>("INSERT INTO agencias (slug, nombre) VALUES ($1, $2) RETURNING id", [`agencia-${x}-${sufijo}`, `Agencia ${x.toUpperCase()}`]);
    agencias[x] = f.id;
    await bd.ejecutar("INSERT INTO ajustes (agencia_id, leads_prueba) VALUES ($1, false)", [f.id]);
    await bd.ejecutar("INSERT INTO agencia_conexiones (agencia_id) VALUES ($1)", [f.id]);
  }
  const usuarios: Record<string, string> = {};
  const roles: [string, string, "propietario" | "administrador" | "vendedor"][] = [
    ["ownerA", "a", "propietario"],
    ["adminA", "a", "administrador"],
    ["vendA", "a", "vendedor"],
    ["ownerB", "b", "propietario"],
    ["vendB", "b", "vendedor"],
  ];
  for (const [clave, x, rol] of roles) {
    const [u] = await bd.filas<{ id: string }>("INSERT INTO usuarios (email) VALUES ($1) RETURNING id", [`${clave.toLowerCase()}-${sufijo}@x.test`]);
    usuarios[clave] = u.id;
    await bd.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, $3)", [agencias[x], u.id, rol]);
  }
  const de = (clave: string, x: string) => cargarAmbito(bd, { via: "usuario", usuarioId: usuarios[clave], agenciaId: agencias[x] });
  const sis = (x: string) => cargarAmbito(bd, { via: "sistema", agenciaId: agencias[x] });
  return {
    A: agencias.a,
    B: agencias.b,
    usuarios,
    ambito: {
      ownerA: await de("ownerA", "a"),
      adminA: await de("adminA", "a"),
      vendA: await de("vendA", "a"),
      sisA: await sis("a"),
      ownerB: await de("ownerB", "b"),
      vendB: await de("vendB", "b"),
      sisB: await sis("b"),
    },
  };
}

const lead = (nombre: string) => crearLead({ telefono: TEL, perfilId: "autos", perfilNombre: "Autos", nombre, origen: "whatsapp", creadoEn: 1 });

describe.each([
  { nombre: "GRUPO 1 · la capa de datos sin RLS (filtra por sí misma)", usarRolApp: false },
  { nombre: "GRUPO 2 · la capa de datos con RLS (rol app_crm)", usarRolApp: true },
])("$nombre", ({ usarRolApp }) => {
  let e: Escenario;
  const sufijo = usarRolApp ? "g2" : "g1";
  const como = <T>(quien: keyof Escenario["ambito"], fn: () => Promise<T>) => conAmbito(e.ambito[quien], fn);
  const idLead = lead("x").id;

  beforeAll(async () => {
    configurarCapaDeDatos({ usarRolApp });
    e = await crearEscenario(sufijo);
    const bd = await conexionBd();
    // Mismos id de vehículo y mismo código en las dos agencias, más un vehículo que solo existe en B.
    for (const ag of [e.A, e.B]) {
      await bd.ejecutar(
        "INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, patente, chasis, estado, ingreso, precio) VALUES ($1, 'v1', 'V-1', 'Toyota', 'Hilux', 'AB123CD', 'CHASIS1', 'disponible', 1, 1000)",
        [ag],
      );
      await bd.ejecutar("INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, estado, ingreso) VALUES ($1, 'v-vendido', 'V-2', 'VW', 'Amarok', 'vendido', 2)", [ag]);
    }
    await bd.ejecutar("INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, estado, ingreso) VALUES ($1, 'solo-de-b', 'V-9', 'Fiat', 'Cronos', 'disponible', 3)", [e.B]);
    await bd.ejecutar("INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, costo, actualizado_en) VALUES ($1, 'v1', 700, 1), ($2, 'v1', 900, 1)", [e.A, e.B]);
    await bd.ejecutar("INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, tipo, concepto, monto, fecha, ts) VALUES ($1, 'g1', 'v1', 'reacondicionamiento', 'pintura', 70, '2026-01-01', 1), ($2, 'g1', 'v1', 'otro', 'gestoría', 90, '2026-01-01', 1)", [e.A, e.B]);
  }, 120_000);

  describe("mismos identificadores en A y en B", () => {
    it("el mismo teléfono y la misma hora de visita conviven; cada agencia solo ve lo suyo", async () => {
      const a = lead("Ana de A");
      const b = lead("Beto de B");
      expect(a.id).toBe(b.id);
      await como("ownerA", () => guardarMutaciones([{ t: "lead", lead: a }, { t: "reserva", ts: 2, hueco: { id: HUECO, texto: textoHueco(HUECO) }, reserva: { huecoId: HUECO, texto: textoHueco(HUECO), leadId: a.id, nombre: "Ana", perfilNombre: "Autos" } }]));
      await como("ownerB", () => guardarMutaciones([{ t: "lead", lead: b }, { t: "reserva", ts: 2, hueco: { id: HUECO, texto: textoHueco(HUECO) }, reserva: { huecoId: HUECO, texto: textoHueco(HUECO), leadId: b.id, nombre: "Beto", perfilNombre: "Autos" } }]));
      expect((await como("ownerA", () => leerLead(a.id)))?.nombre).toBe("Ana de A");
      expect((await como("ownerB", () => leerLead(b.id)))?.nombre).toBe("Beto de B");
      expect((await como("ownerA", () => leerReservas())).map((r) => r.nombre)).toEqual(["Ana"]);
      expect((await como("ownerB", () => leerReservas())).map((r) => r.nombre)).toEqual(["Beto"]);
      expect(Object.values((await como("ownerA", () => leerBd())).leads).map((l) => l.nombre)).toEqual(["Ana de A"]);
    });

    it("dentro de una agencia el mismo mensaje de Meta solo se registra una vez, pero sí en la otra", async () => {
      expect(await como("sisA", () => registrarMensaje("wamid.IGUAL"))).toBe(true);
      expect(await como("sisA", () => registrarMensaje("wamid.IGUAL"))).toBe(false);
      expect(await como("sisB", () => registrarMensaje("wamid.IGUAL"))).toBe(true);
    });
  });

  describe("operaciones de A que no pueden tocar a B", () => {
    it("notas, tareas y actividad de A no se mezclan con las de B (mismo lead, mismos ids)", async () => {
      await como("ownerA", () => guardarMutaciones([{ t: "nota", leadId: idLead, nota: { id: "n1", texto: "nota de A", ts: 3 } }, { t: "tarea", leadId: idLead, tarea: { id: "t1", texto: "tarea de A", hecha: false, ts: 3 } }]));
      await como("ownerB", () => guardarMutaciones([{ t: "nota", leadId: idLead, nota: { id: "n1", texto: "nota de B", ts: 3 } }, { t: "tarea", leadId: idLead, tarea: { id: "t1", texto: "tarea de B", hecha: false, ts: 3 } }]));
      // Marcar «hecha» la tarea t1 desde A no toca la de B.
      await como("ownerA", () => guardarMutaciones([{ t: "tareaCambio", leadId: idLead, tareaId: "t1", hecha: true }]));
      const delA = await como("ownerA", () => leerLead(idLead));
      const delB = await como("ownerB", () => leerLead(idLead));
      expect(delA?.notas?.map((n) => n.texto)).toEqual(["nota de A"]);
      expect(delB?.notas?.map((n) => n.texto)).toEqual(["nota de B"]);
      expect(delA?.tareas?.[0]).toMatchObject({ texto: "tarea de A", hecha: true });
      expect(delB?.tareas?.[0]).toMatchObject({ texto: "tarea de B", hecha: false });
    });

    it("cancelar la visita, cerrar y cambiar de etapa en A no cambian nada en B", async () => {
      await como("ownerA", () => guardarMutaciones([{ t: "cancelar", leadId: idLead, ts: 5 }]));
      expect((await como("ownerA", () => leerReservas())).length).toBe(0);
      expect((await como("ownerB", () => leerReservas())).length).toBe(1);
      await como("ownerA", () => guardarMutaciones([{ t: "cierre", leadId: idLead, ts: 6, accion: "si", importe: 5000 }, { t: "etapa", leadId: idLead, ts: 7, a: "persona" }]));
      const delB = await como("ownerB", () => leerLead(idLead));
      expect(delB?.cierre).toBeUndefined();
      expect(delB?.estado).not.toBe("persona");
      expect((await como("ownerA", () => leerLead(idLead)))?.estado).toBe("persona");
    });

    it("«devolver al asistente» decide la etapa con las visitas y mensajes de SU agencia, no con los de B", async () => {
      // B sigue teniendo visita; A ya no. Al devolver el lead de A no puede salir «visita».
      await como("ownerA", () => guardarMutaciones([{ t: "etapa", leadId: idLead, ts: 8, a: "asistente" }]));
      expect((await como("ownerA", () => leerLead(idLead)))?.estado).not.toBe("visita");
    });

    it("las confirmaciones de entrega de un mismo wamid en A no cambian el mensaje de B", async () => {
      const mensaje = { id: "wamid.ENTREGA", de: "agente" as const, texto: "hola", ts: 9 };
      await como("ownerA", () => guardarMutaciones([{ t: "mensaje", leadId: idLead, mensaje }]));
      await como("ownerB", () => guardarMutaciones([{ t: "mensaje", leadId: idLead, mensaje }]));
      expect(await como("sisA", () => actualizarEntregas([{ wamid: "wamid.ENTREGA", estado: "leido", ts: 10 }]))).toBe(1);
      const entregaDe = async (q: keyof Escenario["ambito"]) => (await como(q, () => leerLead(idLead)))?.mensajes.find((m) => m.id === "wamid.ENTREGA")?.entrega;
      expect(await entregaDe("ownerA")).toBe("leido");
      expect(await entregaDe("ownerB")).toBeUndefined();
    });

    it("los ajustes de A no cambian los de B, y un vendedor no puede guardarlos", async () => {
      await como("ownerA", () => guardarAjustes({ leadsPrueba: true }));
      expect((await como("ownerA", () => leerBd())).ajustes.leadsPrueba).toBe(true);
      expect((await como("ownerB", () => leerBd())).ajustes.leadsPrueba).toBe(false);
      await expect(como("vendA", () => guardarAjustes({ leadsPrueba: false }))).rejects.toThrow(ErrorPermiso);
      await como("ownerA", () => guardarAjustes({ leadsPrueba: false }));
    });

    it("la configuración, los logos y las copias de instrucciones están aislados por agencia", async () => {
      const cfg: ConfiguracionGuardada = { version: 1, rev: 1, perfiles: { autos: { negocio: { nombre: "Solo A" } } }, sistema: {} };
      await como("ownerA", () => modificarConfiguracionGuardada(() => cfg));
      await como("ownerA", () => guardarLogo("autos", "data:image/png;base64,AAAA"));
      await como("ownerA", () => guardarCopiaInstrucciones("autos", { texto: "instrucciones de A", hash: "h", origen: "x", guardadaEn: 1 }));
      expect(await como("ownerB", () => leerConfiguracionGuardada())).toEqual({});
      expect(await como("ownerB", () => leerLogo("autos"))).toBeNull();
      expect(await como("ownerB", () => leerCopiasInstrucciones())).toEqual({});
      expect(await como("ownerA", () => leerLogo("autos"))).toBe("data:image/png;base64,AAAA");
      await expect(como("vendA", () => modificarConfiguracionGuardada(() => cfg))).rejects.toThrow(ErrorPermiso);
    });

    it("reiniciar los datos de A exige permiso y no toca a B", async () => {
      await expect(como("vendA", () => reiniciarBd())).rejects.toThrow(ErrorPermiso);
      await expect(como("adminA", () => reiniciarBd())).rejects.toThrow(ErrorPermiso);
      await como("ownerA", () => reiniciarBd(undefined, { ejemplos: false }));
      expect(Object.keys((await como("ownerA", () => leerBd())).leads)).toHaveLength(0);
      expect(Object.keys((await como("ownerB", () => leerBd())).leads)).toEqual([idLead]);
      expect((await como("ownerB", () => leerReservas())).length).toBe(1);
      // Y borrar un cliente de A con el mismo id que el de B no borra al de B.
      await como("ownerA", () => guardarMutaciones([{ t: "lead", lead: lead("Ana otra vez") }]));
      await como("ownerA", () => guardarMutaciones([{ t: "borrar", leadId: idLead, ts: 20 }]));
      expect(await como("ownerA", () => leerLead(idLead))).toBeUndefined();
      expect((await como("ownerB", () => leerLead(idLead)))?.notas?.map((n) => n.texto)).toEqual(["nota de B"]);
    });
  });

  describe("vehículos, fotos y costos", () => {
    it("editar, cambiar de estado y borrar un vehículo de A con el mismo id no toca el de B", async () => {
      expect(await como("ownerA", () => editarVehiculo("v1", { precio: 2222 }))).toBe(true);
      expect((await como("ownerB", () => leerVehiculos())).vehiculos.find((v) => v.id === "v1")?.precio).toBe(1000);
      expect(await como("ownerA", () => editarVehiculo("solo-de-b", { precio: 1 }))).toBe(false);
      expect(await como("ownerA", () => borrarVehiculo("solo-de-b"))).toBe(false);
      expect((await como("ownerB", () => leerVehiculos())).vehiculos.some((v) => v.id === "solo-de-b")).toBe(true);
    });

    it("editarVehiculo solo acepta columnas permitidas: id, codigo, agencia_id y estado no se pueden colar", async () => {
      const malicioso = { precio: 3000, agencia_id: e.B, id: "otro", codigo: "HACK", estado: "vendido", "precio = 1; DROP TABLE vehiculos; --": 1 } as never;
      expect(await como("ownerA", () => editarVehiculo("v1", malicioso))).toBe(true);
      const v = (await como("ownerA", () => leerVehiculos())).vehiculos.find((x) => x.id === "v1");
      expect(v).toMatchObject({ id: "v1", codigo: "V-1", estado: "disponible", precio: 3000 });
    });

    it("una foto no se puede asociar a un vehículo de otra agencia ni leerse desde otra agencia", async () => {
      expect(await como("ownerA", () => agregarFotoVehiculo("solo-de-b", PNG))).toEqual({ error: "Ese vehículo ya no existe" });
      const subida = await como("ownerA", () => agregarFotoVehiculo("v1", PNG));
      expect("id" in subida).toBe(true);
      const id = (subida as { id: string }).id;
      expect(await como("ownerA", () => leerFotoVehiculo(id))).not.toBeNull();
      expect(await como("ownerB", () => leerFotoVehiculo(id))).toBeNull();
      expect(await como("ownerB", () => borrarFotoVehiculo(id))).toBe(false);
      expect(await como("ownerA", () => borrarFotoVehiculo(id))).toBe(true);
    });

    it("el vendedor no recibe costos ni gastos; se sabe que están ocultos y no que «faltan»", async () => {
      const vend = await como("vendA", () => leerVehiculos());
      expect(vend.costosVisibles).toBe(false);
      expect(vend.gastosVisibles).toBe(false);
      const v = vend.vehiculos.find((x) => x.id === "v1");
      expect(v?.costo).toBeNull();
      expect(v?.gastos).toBeNull();
      expect(JSON.stringify(vend)).not.toMatch(/700|\b70\b|pintura/);
    });

    it("el administrador y el propietario sí los ven; el administrador de A nunca ve los de B", async () => {
      for (const quien of ["adminA", "ownerA"] as const) {
        const r = await como(quien, () => leerVehiculos());
        expect(r.costosVisibles).toBe(true);
        expect(r.vehiculos.find((x) => x.id === "v1")).toMatchObject({ costo: 700, gastos: 70 });
      }
      expect((await como("ownerB", () => leerVehiculos())).vehiculos.find((x) => x.id === "v1")).toMatchObject({ costo: 900, gastos: 90 });
    });

    it("un vehículo sin costo cargado, visto por quien puede, es null con costosVisibles = true (≠ no autorizado)", async () => {
      const r = await como("ownerA", () => leerVehiculos());
      const v = r.vehiculos.find((x) => x.id === "v-vendido");
      expect(r.costosVisibles).toBe(true);
      expect(v?.costo).toBeNull();
    });

    it("el vendedor no puede escribir costos ni gastos: falla en voz alta", async () => {
      await expect(como("vendA", () => editarVehiculo("v1", { costo: 1 }))).rejects.toThrow(ErrorPermiso);
      await expect(como("vendA", () => editarVehiculo("v1", { precioVentaReal: 1 }))).rejects.toThrow(ErrorPermiso);
      await expect(como("vendA", () => agregarGastoVehiculo("v1", { tipo: "otro", concepto: "x", monto: 5, fecha: "2026-01-02" }))).rejects.toThrow(ErrorPermiso);
      await expect(como("vendA", () => leerGastosVehiculo("v1"))).rejects.toThrow(ErrorPermiso);
      const ev = { tipo: "service" as const, fecha: "2026-02-01", km: 10, titulo: "Service", detalle: null, gravedad: null };
      await expect(como("vendA", () => agregarEventoVehiculo("v1", { ...ev, monto: 50 }))).rejects.toThrow(ErrorPermiso);
      expect(await como("vendA", () => agregarEventoVehiculo("v1", { ...ev, monto: null }))).toBe(true);
    });

    it("el administrador sí puede editar costos y el monto de un evento queda como gasto, visible solo con permiso", async () => {
      expect(await como("adminA", () => editarVehiculo("v1", { costo: 750, precioVentaReal: 2900 }))).toBe(true);
      const ev = { tipo: "service" as const, fecha: "2026-03-01", km: 20, titulo: "Cambio de aceite", detalle: null, gravedad: null, monto: 45 };
      expect(await como("adminA", () => agregarEventoVehiculo("v1", ev))).toBe(true);
      const conPermiso = await como("adminA", () => leerVehiculos());
      expect(conPermiso.eventos.find((x) => x.titulo === "Cambio de aceite")?.monto).toBe(45);
      expect(conPermiso.vehiculos.find((x) => x.id === "v1")).toMatchObject({ costo: 750, gastos: 70 + 45 });
      const sin = await como("vendA", () => leerVehiculos());
      expect(sin.eventos.find((x) => x.titulo === "Cambio de aceite")?.monto).toBeNull();
      // B no se enteró de nada.
      expect((await como("ownerB", () => leerVehiculos())).vehiculos.find((x) => x.id === "v1")).toMatchObject({ costo: 900, gastos: 90 });
    });

    it("el asistente (vía sistema) solo ve los autos disponibles de su agencia y nunca costos ni patente", async () => {
      const stock = await como("sisA", () => leerStockParaAsistente());
      expect(stock.map((s) => JSON.stringify(s)).join("")).not.toMatch(/AB123CD|CHASIS1|\b750\b|costo/i);
      expect(stock.length).toBe(1);
      expect((await como("sisB", () => leerStockParaAsistente())).length).toBe(2);
      const vehiculosSistema = await como("sisA", () => leerVehiculos());
      expect(vehiculosSistema.costosVisibles).toBe(false);
    });
  });

  describe("catálogo público", () => {
    it("solo muestra autos disponibles de esa agencia y ningún dato privado", async () => {
      const a = await leerCatalogoPublico(`agencia-a-${sufijo}`);
      const b = await leerCatalogoPublico(`agencia-b-${sufijo}`);
      expect(a.map((v) => v.id)).toEqual(["v1"]);
      expect(b.map((v) => v.id).sort()).toEqual(["solo-de-b", "v1"]);
      const texto = JSON.stringify([a, b]);
      expect(texto).not.toMatch(/AB123CD|CHASIS1|"costo":\d|"gastos":\d/);
      expect(a[0]).toMatchObject({ patente: null, chasis: null, motor: null, notas: null, costo: null });
      expect(await leerCatalogoPublico("no-existe")).toEqual([]);
    });

    it("la foto pública solo sale de un auto disponible de esa agencia", async () => {
      const subida = (await como("ownerA", () => agregarFotoVehiculo("v1", PNG))) as { id: string };
      const vendida = (await como("ownerA", () => agregarFotoVehiculo("v-vendido", PNG))) as { id: string };
      expect(await leerFotoPublica(subida.id, `agencia-a-${sufijo}`)).not.toBeNull();
      expect(await leerFotoPublica(subida.id, `agencia-b-${sufijo}`)).toBeNull();
      expect(await leerFotoPublica(vendida.id, `agencia-a-${sufijo}`)).toBeNull();
    });
  });

  describe("contexto, concurrencia y avisos", () => {
    it("sin membresía activa no hay ámbito: ni siquiera se llega a la base de datos", async () => {
      const bd = await conexionBd();
      const [u] = await bd.filas<{ id: string }>("INSERT INTO usuarios (email) VALUES ($1) RETURNING id", [`nadie-${sufijo}@x.test`]);
      await expect(cargarAmbito(bd, { via: "usuario", usuarioId: u.id, agenciaId: e.A })).rejects.toThrow(ErrorPermiso);
      // Una membresía de la agencia B no vale para entrar en la A.
      await expect(cargarAmbito(bd, { via: "usuario", usuarioId: e.usuarios.vendB, agenciaId: e.A })).rejects.toThrow(ErrorPermiso);
      // Dar de baja la membresía corta el acceso en el acto.
      await bd.ejecutar("UPDATE membresias SET activa = false WHERE usuario_id = $1", [e.usuarios.vendA]);
      await expect(cargarAmbito(bd, { via: "usuario", usuarioId: e.usuarios.vendA, agenciaId: e.A })).rejects.toThrow(ErrorPermiso);
      await bd.ejecutar("UPDATE membresias SET activa = true WHERE usuario_id = $1", [e.usuarios.vendA]);
    });

    it("40 operaciones de A y de B entrelazadas no mezclan agencias", async () => {
      const trabajo = (quien: "ownerA" | "ownerB", i: number) =>
        como(quien, async () => {
          const id = `c${i}`;
          await guardarMutaciones([{ t: "lead", lead: crearLead({ telefono: `54911${i}`, perfilId: "autos", perfilNombre: "Autos", nombre: `${quien}-${i}`, origen: "manual", creadoEn: i }) }]);
          await new Promise((r) => setTimeout(r, Math.random() * 10));
          const todos = Object.values((await leerBd()).leads).map((l) => l.nombre);
          return { id, quien, todos };
        });
      const r = await Promise.all(Array.from({ length: 40 }, (_, i) => trabajo(i % 2 ? "ownerA" : "ownerB", i)));
      for (const x of r) expect(x.todos.every((n) => n.startsWith(x.quien) || n === "Beto de B"), x.quien).toBe(true);
    });

    it("el aviso de cambio de A no llega al oyente de B", async () => {
      const deA: EventoServidor[] = [];
      const deB: EventoServidor[] = [];
      const quitarA = escucharServidor((x) => deA.push(x), e.A);
      const quitarB = escucharServidor((x) => deB.push(x), e.B);
      await como("ownerA", () => guardarAjustes({ leadsPrueba: false }));
      await new Promise((r) => setTimeout(r, 150));
      quitarA();
      quitarB();
      expect(deA.length).toBeGreaterThan(0);
      expect(deB).toHaveLength(0);
    });

    it("un número de WhatsApp sin verificar no enruta a ninguna agencia", async () => {
      expect(await resolverAgenciaDeWebhook("123456789")).toBeNull(); // hay varias agencias activas: no se adivina
    });
  });
});
