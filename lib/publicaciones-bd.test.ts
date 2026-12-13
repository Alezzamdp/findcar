import { beforeAll, describe, expect, it } from "vitest";
import { cargarAmbito, conAmbito, ErrorPermiso, type Ambito } from "./agencia-actual";
import { conexionBd, crearVehiculo } from "./bd";
import { CLAVE_DEMO, sembrarDemo } from "./demo-saas";
import { cerrarPublicacion, crearCampaniaMeta, guardarReglas, leerPanel, leerReglas, pausarCampania, publicarEnMercadoLibre, vistaPrevia } from "./publicaciones-bd";
import { entrarLocal, misAgencias } from "./saas";

let demoAutosDueno: Ambito, demoAutosVendedor: Ambito, surDueno: Ambito;
let vehiculoDemoAutos = "";
let vehiculoSur = "";

async function ambito(email: string): Promise<Ambito> {
  const bd = await conexionBd();
  const u = (await entrarLocal(email, CLAVE_DEMO))!;
  const ag = (await misAgencias(u))[0];
  return cargarAmbito(bd, { via: "usuario", usuarioId: u, agenciaId: ag.id });
}

/** Un vehículo disponible y completo de la agencia (le agrega una foto mínima si no la tiene). */
async function vehiculoListo(a: Ambito): Promise<string> {
  const bd = await conexionBd();
  const id = await conAmbito(a, () => crearVehiculo({ marca: "Toyota", modelo: "Hilux", version: "SRX", anio: 2021, km: 54000, color: "Blanco", precio: 38000000, moneda: "ARS" }));
  await bd.ejecutar("INSERT INTO vehiculo_fotos (agencia_id, id, vehiculo_id, mime, datos, ts) VALUES ($1, $2, $3, 'image/png', 'AAAA', 1)", [a.agenciaId, crypto.randomUUID(), id]);
  return id;
}

describe("Publicaciones y campañas (simuladas)", () => {
  beforeAll(async () => {
    await sembrarDemo(await conexionBd(), { SAAS_DEMO: "1", AUTH_PROVEEDOR: "local" });
    demoAutosDueno = await ambito("dueno@demo.test");
    demoAutosVendedor = await ambito("vendedor@demo.test");
    surDueno = await ambito("sur@demo.test");
    vehiculoDemoAutos = await vehiculoListo(demoAutosDueno);
    vehiculoSur = await vehiculoListo(surDueno);
  }, 60_000);

  it("sin límites autorizados no se puede crear ninguna campaña", async () => {
    await expect(conAmbito(demoAutosDueno, () => crearCampaniaMeta(vehiculoDemoAutos, { objetivo: "whatsapp", presupuestoDiario: 1000, dias: 3 }))).rejects.toThrow(/límites de gasto/);
  });

  it("el vendedor no puede fijar límites; el dueño sí, y queda registrado", async () => {
    const r = { presupuestoDiarioMaximo: 10000, gastoTotalMaximo: 70000, diasMaximos: 7, autoActivar: false };
    await expect(conAmbito(demoAutosVendedor, () => guardarReglas(r))).rejects.toBeInstanceOf(ErrorPermiso);
    await conAmbito(demoAutosDueno, () => guardarReglas(r));
    expect(await conAmbito(demoAutosDueno, () => leerReglas())).toEqual(r);
    const panel = await conAmbito(demoAutosDueno, () => leerPanel());
    expect(panel.operaciones.some((o) => o.tipo === "reglas")).toBe(true);
  });

  it("los límites de una agencia no valen para la otra", async () => {
    expect((await conAmbito(surDueno, () => leerReglas())).presupuestoDiarioMaximo).toBe(0);
    await expect(conAmbito(surDueno, () => crearCampaniaMeta(vehiculoSur, { objetivo: "whatsapp", presupuestoDiario: 100, dias: 1 }))).rejects.toThrow(/límites/);
  });

  it("rechaza un presupuesto que excede el máximo y acepta uno dentro del máximo", async () => {
    await expect(conAmbito(demoAutosDueno, () => crearCampaniaMeta(vehiculoDemoAutos, { objetivo: "whatsapp", presupuestoDiario: 50000, dias: 3 }))).rejects.toThrow(/máximo/);
    const r = await conAmbito(demoAutosVendedor, () => crearCampaniaMeta(vehiculoDemoAutos, { objetivo: "whatsapp", presupuestoDiario: 5000, dias: 5 }));
    expect(r.repetida).toBe(false);
    expect(r.campania.simulado).toBe(true);
    expect(r.campania.idExterno.startsWith("SIMULADO")).toBe(true);
  });

  it("repetir el mismo pedido no duplica la campaña ni la publicación", async () => {
    const pedido = { objetivo: "whatsapp", presupuestoDiario: 5000, dias: 5 };
    const dos = await conAmbito(demoAutosDueno, () => crearCampaniaMeta(vehiculoDemoAutos, pedido));
    expect(dos.repetida).toBe(true);
    const p1 = await conAmbito(demoAutosDueno, () => publicarEnMercadoLibre(vehiculoDemoAutos));
    const p2 = await conAmbito(demoAutosDueno, () => publicarEnMercadoLibre(vehiculoDemoAutos));
    expect(p1.repetida).toBe(false);
    expect(p2.repetida).toBe(true);
    expect(p2.publicacion.id).toBe(p1.publicacion.id);
    const panel = await conAmbito(demoAutosDueno, () => leerPanel());
    expect(panel.campanias).toHaveLength(1);
    expect(panel.publicaciones).toHaveLength(1);
  });

  it("la otra agencia no ve ni toca nada de la primera", async () => {
    const panelSur = await conAmbito(surDueno, () => leerPanel());
    expect(panelSur.campanias).toHaveLength(0);
    expect(panelSur.publicaciones).toHaveLength(0);
    expect(panelSur.operaciones.every((o) => o.vehiculoId !== vehiculoDemoAutos)).toBe(true);
    const panel = await conAmbito(demoAutosDueno, () => leerPanel());
    await expect(conAmbito(surDueno, () => pausarCampania(panel.campanias[0].id))).rejects.toThrow(/no existe/);
    await expect(conAmbito(surDueno, () => cerrarPublicacion(panel.publicaciones[0].id))).rejects.toThrow(/no existe/);
    await expect(conAmbito(surDueno, () => vistaPrevia(vehiculoDemoAutos))).rejects.toThrow(/no existe/);
    await expect(conAmbito(surDueno, () => publicarEnMercadoLibre(vehiculoDemoAutos))).rejects.toThrow(/no existe/);
  });

  it("pausar y cerrar cambian el estado y quedan en el historial", async () => {
    const panel = await conAmbito(demoAutosDueno, () => leerPanel());
    await conAmbito(demoAutosDueno, () => pausarCampania(panel.campanias[0].id));
    await conAmbito(demoAutosDueno, () => cerrarPublicacion(panel.publicaciones[0].id));
    const despues = await conAmbito(demoAutosDueno, () => leerPanel());
    expect(despues.campanias[0].estado).toBe("pausada");
    expect(despues.publicaciones[0].estado).toBe("cerrada");
    expect(despues.operaciones.map((o) => o.tipo)).toEqual(expect.arrayContaining(["campania", "publicacion", "pausa", "cierre", "reglas"]));
    expect(despues.operaciones.every((o) => o.simulado)).toBe(true);
  });

  it("un vehículo vendido no se puede publicar", async () => {
    const bd = await conexionBd();
    await bd.ejecutar("UPDATE vehiculos SET estado = 'vendido' WHERE agencia_id = $1 AND id = $2", [surDueno.agenciaId, vehiculoSur]);
    await expect(conAmbito(surDueno, () => vistaPrevia(vehiculoSur))).rejects.toThrow(/disponible/);
  });
});
