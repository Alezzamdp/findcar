import { beforeAll, describe, expect, it } from "vitest";
import { cargarAmbito, conAmbito, ErrorPermiso, type Ambito } from "./agencia-actual";
import { conexionBd, crearVehiculo, leerVehiculos } from "./bd";
import { CLAVE_DEMO, sembrarDemo } from "./demo-saas";
import { ErrorDocumentacion, guardarDocumento, leerDocumentos } from "./documentacion-bd";
import { entrarLocal, misAgencias } from "./saas";

let dueno: Ambito, vendedor: Ambito, sur: Ambito, auto = "";

async function ambito(email: string): Promise<Ambito> {
  const bd = await conexionBd();
  const u = (await entrarLocal(email, CLAVE_DEMO))!;
  const ag = (await misAgencias(u))[0];
  return cargarAmbito(bd, { via: "usuario", usuarioId: u, agenciaId: ag.id });
}
const gastosDe = async (a: Ambito, id: string) => (await conAmbito(a, () => leerVehiculos())).vehiculos.find((v) => v.id === id)?.gastos;

describe("Documentación por auto (BD, permisos y aislamiento)", () => {
  beforeAll(async () => {
    await sembrarDemo(await conexionBd(), { SAAS_DEMO: "1", AUTH_PROVEEDOR: "local" });
    dueno = await ambito("dueno@demo.test");
    vendedor = await ambito("vendedor@demo.test");
    sur = await ambito("sur@demo.test");
    auto = await conAmbito(dueno, () => crearVehiculo({ marca: "T", modelo: "Docs", anio: 2020, km: 1, color: "x", precio: 10_000_000, moneda: "ARS" }));
  }, 60_000);

  it("el vendedor puede gestionar el estado, el proveedor y las observaciones; las fechas se completan solas", async () => {
    await conAmbito(vendedor, () => guardarDocumento(auto, "informe_dominio", { estado: "solicitado", proveedor: "Registro", responsableId: vendedor.usuarioId }));
    let d = (await conAmbito(vendedor, () => leerDocumentos(auto))).find((x) => x.tipo === "informe_dominio")!;
    expect(d).toMatchObject({ estado: "solicitado", proveedor: "Registro", responsableId: vendedor.usuarioId, resultadoEn: null });
    expect(d.solicitadoEn).toBeGreaterThan(0);
    await conAmbito(vendedor, () => guardarDocumento(auto, "informe_dominio", { estado: "recibido", resultado: "Sin prendas ni embargos" }));
    d = (await conAmbito(dueno, () => leerDocumentos(auto))).find((x) => x.tipo === "informe_dominio")!;
    expect(d).toMatchObject({ estado: "recibido", proveedor: "Registro", resultado: "Sin prendas ni embargos" });
    expect(d.resultadoEn).toBeGreaterThan(0);
  });

  it("el costo es un gasto del auto: solo lo carga quien edita gastos y solo lo ve quien puede verlos", async () => {
    await expect(conAmbito(vendedor, () => guardarDocumento(auto, "titulo", { estado: "recibido", costo: 5000 }))).rejects.toBeInstanceOf(ErrorPermiso);
    const antes = (await gastosDe(dueno, auto)) ?? 0;
    await conAmbito(dueno, () => guardarDocumento(auto, "titulo", { estado: "recibido", costo: 12_000 }));
    expect(await gastosDe(dueno, auto)).toBe(antes + 12_000);
    expect((await conAmbito(dueno, () => leerDocumentos(auto))).find((x) => x.tipo === "titulo")?.costo).toBe(12_000);
    expect((await conAmbito(vendedor, () => leerDocumentos(auto))).find((x) => x.tipo === "titulo")?.costo).toBeNull();
    await conAmbito(dueno, () => guardarDocumento(auto, "titulo", { costo: 15_000 }));
    expect(await gastosDe(dueno, auto)).toBe(antes + 15_000);
    await conAmbito(dueno, () => guardarDocumento(auto, "titulo", { costo: null }));
    expect(await gastosDe(dueno, auto)).toBe(antes);
  });

  it("rechaza tipos y estados desconocidos, costos inválidos y responsables de otra agencia", async () => {
    await expect(conAmbito(dueno, () => guardarDocumento(auto, "inventado", { estado: "recibido" }))).rejects.toBeInstanceOf(ErrorDocumentacion);
    await expect(conAmbito(dueno, () => guardarDocumento(auto, "cedula", { estado: "aprobado" as never }))).rejects.toBeInstanceOf(ErrorDocumentacion);
    await expect(conAmbito(dueno, () => guardarDocumento(auto, "cedula", { costo: -5 }))).rejects.toBeInstanceOf(ErrorDocumentacion);
    await expect(conAmbito(dueno, () => guardarDocumento(auto, "cedula", { responsableId: sur.usuarioId }))).rejects.toThrow(/equipo/);
  });

  it("aislamiento: la otra agencia ni ve ni puede tocar la documentación de este auto", async () => {
    expect(await conAmbito(sur, () => leerDocumentos(auto))).toEqual([]);
    await expect(conAmbito(sur, () => guardarDocumento(auto, "cedula", { estado: "recibido" }))).rejects.toBeInstanceOf(ErrorDocumentacion);
    expect((await conAmbito(sur, () => leerDocumentos())).some((d) => d.vehiculoId === auto)).toBe(false);
  });
});
