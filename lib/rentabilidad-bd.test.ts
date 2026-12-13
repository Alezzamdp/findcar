import { beforeAll, describe, expect, it } from "vitest";
import { cargarAmbito, conAmbito, ErrorPermiso, type Ambito } from "./agencia-actual";
import { cambiarEstadoVehiculo, conexionBd, crearVehiculo, editarVehiculo } from "./bd";
import { CLAVE_DEMO, sembrarDemo } from "./demo-saas";
import { leerRentabilidad } from "./rentabilidad-bd";
import { entrarLocal, misAgencias } from "./saas";

let dueno: Ambito, vendedor: Ambito, sur: Ambito;

async function ambito(email: string): Promise<Ambito> {
  const bd = await conexionBd();
  const u = (await entrarLocal(email, CLAVE_DEMO))!;
  const ag = (await misAgencias(u))[0];
  return cargarAmbito(bd, { via: "usuario", usuarioId: u, agenciaId: ag.id });
}
const nuevo = (a: Ambito, modelo: string) => conAmbito(a, () => crearVehiculo({ marca: "Test", modelo, anio: 2020, km: 1, color: "Gris", precio: 13_000_000, moneda: "ARS" }));

describe("Rentabilidad (BD, multiagencia y permisos)", () => {
  beforeAll(async () => {
    await sembrarDemo(await conexionBd(), { SAAS_DEMO: "1", AUTH_PROVEEDOR: "local" });
    dueno = await ambito("dueno@demo.test");
    vendedor = await ambito("vendedor@demo.test");
    sur = await ambito("sur@demo.test");
  }, 60_000);

  it("el vendedor (sin ver_costos) no recibe ninguna cifra: falla, no devuelve ceros", async () => {
    await expect(conAmbito(vendedor, () => leerRentabilidad())).rejects.toBeInstanceOf(ErrorPermiso);
  });

  it("el vendedor no puede cambiar el origen ni los porcentajes", async () => {
    const id = await nuevo(dueno, "Permisos");
    await expect(conAmbito(vendedor, () => editarVehiculo(id, { propiedad: "inversor" }))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(conAmbito(vendedor, () => editarVehiculo(id, { comisionVendedor: 1 }))).rejects.toBeInstanceOf(ErrorPermiso);
  });

  it("propio vendido: la ganancia sale del precio REAL, no del de lista", async () => {
    const id = await nuevo(dueno, "Propio");
    await conAmbito(dueno, () => editarVehiculo(id, { costo: 10_000_000, precioVentaReal: 12_400_000, comisionVendedor: 200_000 }));
    await conAmbito(dueno, () => cambiarEstadoVehiculo(id, "vendido"));
    const fila = (await conAmbito(dueno, () => leerRentabilidad())).filas.find((f) => f.vehiculoId === id)!;
    expect(fila.gananciaRealizada).toMatchObject({ bruta: 2_200_000, agencia: 2_200_000 });
    expect(fila.margenPotencial).toBeNull();
    expect(fila.faltaPrecioReal).toBe(false);
  });

  it("vendido SIN precio real: se avisa y no se inventa la ganancia con el precio de lista", async () => {
    const id = await nuevo(dueno, "SinReal");
    await conAmbito(dueno, () => editarVehiculo(id, { costo: 10_000_000 }));
    await conAmbito(dueno, () => cambiarEstadoVehiculo(id, "vendido"));
    const p = await conAmbito(dueno, () => leerRentabilidad());
    const fila = p.filas.find((f) => f.vehiculoId === id)!;
    expect(fila.faltaPrecioReal).toBe(true);
    expect(fila.gananciaRealizada).toBeNull();
  });

  it("en stock: margen potencial y capital inmovilizado, sin ganancia realizada", async () => {
    const id = await nuevo(dueno, "Stock");
    await conAmbito(dueno, () => editarVehiculo(id, { costo: 10_000_000 }));
    const fila = (await conAmbito(dueno, () => leerRentabilidad())).filas.find((f) => f.vehiculoId === id)!;
    expect(fila).toMatchObject({ margenPotencial: 3_000_000, capitalInmovilizado: 10_000_000, gananciaRealizada: null });
  });

  it("inversor: reparte la ganancia según el porcentaje guardado", async () => {
    const id = await nuevo(dueno, "Inversor");
    await conAmbito(dueno, () => editarVehiculo(id, { costo: 10_000_000, propiedad: "inversor", participacionInversorPct: 40, precioVentaReal: 12_000_000 }));
    await conAmbito(dueno, () => cambiarEstadoVehiculo(id, "vendido"));
    const fila = (await conAmbito(dueno, () => leerRentabilidad())).filas.find((f) => f.vehiculoId === id)!;
    expect(fila.gananciaRealizada).toMatchObject({ bruta: 2_000_000, inversor: 800_000, agencia: 1_200_000 });
  });

  it("valida el origen y los porcentajes", async () => {
    const id = await nuevo(dueno, "Valida");
    await expect(conAmbito(dueno, () => editarVehiculo(id, { propiedad: "robado" as never }))).rejects.toThrow(/Origen/);
    await expect(conAmbito(dueno, () => editarVehiculo(id, { participacionInversorPct: 150 }))).rejects.toThrow(/0 a 100/);
  });

  it("aislamiento: la otra agencia no ve estos autos ni sus cifras", async () => {
    const mias = await conAmbito(dueno, () => leerRentabilidad());
    const sus = await conAmbito(sur, () => leerRentabilidad());
    const idsMios = new Set(mias.filas.map((f) => f.vehiculoId));
    expect(sus.filas.some((f) => idsMios.has(f.vehiculoId))).toBe(false);
  });
});
