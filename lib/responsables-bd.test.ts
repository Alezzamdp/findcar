import { beforeAll, describe, expect, it } from "vitest";
import { cargarAmbito, conAmbito, ErrorPermiso, type Ambito } from "./agencia-actual";
import { cambiarEstadoVehiculo, conexionBd, crearVehiculo, editarVehiculo, guardarMutaciones } from "./bd";
import { CLAVE_DEMO, sembrarDemo } from "./demo-saas";
import { crearLead } from "./negocio";
import { leerRentabilidad } from "./rentabilidad-bd";
import { ErrorResponsable, asignarResponsable, leerEquipoBasico, leerResponsables } from "./responsables-bd";
import { entrarLocal, misAgencias } from "./saas";

let dueno: Ambito, vendedor: Ambito, sur: Ambito, leadA = "", leadSur = "";

async function ambito(email: string): Promise<Ambito> {
  const bd = await conexionBd();
  const u = (await entrarLocal(email, CLAVE_DEMO))!;
  const ag = (await misAgencias(u))[0];
  return cargarAmbito(bd, { via: "usuario", usuarioId: u, agenciaId: ag.id });
}
const nuevoLead = async (a: Ambito, tel: string) => {
  const l = crearLead({ telefono: tel, perfilId: "autos", perfilNombre: "Autos", nombre: "Cliente " + tel, origen: "manual", creadoEn: 1 });
  await conAmbito(a, () => guardarMutaciones([{ t: "lead", lead: l }]));
  return l.id;
};

describe("Responsable de oportunidad y vendedor de la venta (BD, permisos y aislamiento)", () => {
  beforeAll(async () => {
    await sembrarDemo(await conexionBd(), { SAAS_DEMO: "1", AUTH_PROVEEDOR: "local" });
    dueno = await ambito("dueno@demo.test");
    vendedor = await ambito("vendedor@demo.test");
    sur = await ambito("sur@demo.test");
    leadA = await nuevoLead(dueno, "5491100000001");
    leadSur = await nuevoLead(sur, "5491100000002");
  }, 60_000);

  it("el vendedor ve el equipo de SU agencia (nombre y rol, sin correos) y nunca el de la otra", async () => {
    const e = await conAmbito(vendedor, () => leerEquipoBasico());
    expect(e.map((x) => x.usuarioId)).toContain(dueno.usuarioId);
    expect(e.map((x) => x.usuarioId)).not.toContain(sur.usuarioId);
    expect(JSON.stringify(e)).not.toContain("@");
  });

  it("se asigna y se reasigna el responsable; quitarlo lo borra", async () => {
    await conAmbito(vendedor, () => asignarResponsable(leadA, vendedor.usuarioId!));
    expect((await conAmbito(dueno, () => leerResponsables()))[leadA]).toBe(vendedor.usuarioId);
    await conAmbito(dueno, () => asignarResponsable(leadA, dueno.usuarioId!));
    expect((await conAmbito(dueno, () => leerResponsables()))[leadA]).toBe(dueno.usuarioId);
    await conAmbito(dueno, () => asignarResponsable(leadA, null));
    expect((await conAmbito(dueno, () => leerResponsables()))[leadA]).toBeUndefined();
  });

  it("no se puede asignar a alguien de otra agencia ni sobre un cliente de otra agencia", async () => {
    await expect(conAmbito(dueno, () => asignarResponsable(leadA, sur.usuarioId!))).rejects.toBeInstanceOf(ErrorResponsable);
    await expect(conAmbito(dueno, () => asignarResponsable(leadSur, dueno.usuarioId!))).rejects.toBeInstanceOf(ErrorResponsable);
    expect(Object.keys(await conAmbito(sur, () => leerResponsables()))).not.toContain(leadA);
  });

  it("el vendedor de una venta tiene que ser del equipo; solo con permiso de costos", async () => {
    const id = await conAmbito(dueno, () => crearVehiculo({ marca: "T", modelo: "Vend", anio: 2020, km: 1, color: "x", precio: 10_000_000, moneda: "ARS" }));
    await expect(conAmbito(vendedor, () => editarVehiculo(id, { vendedorId: vendedor.usuarioId! }))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(conAmbito(dueno, () => editarVehiculo(id, { vendedorId: sur.usuarioId! }))).rejects.toThrow(/equipo/);
    expect(await conAmbito(dueno, () => editarVehiculo(id, { costo: 8_000_000, precioVentaReal: 9_500_000, vendedorId: vendedor.usuarioId!, comisionVendedor: 100_000 }))).toBe(true);
    await conAmbito(dueno, () => cambiarEstadoVehiculo(id, "vendido"));
    const p = await conAmbito(dueno, () => leerRentabilidad());
    const fila = p.porVendedor.find((x) => x.vendedorId === vendedor.usuarioId);
    expect(fila).toMatchObject({ ventas: 1, gananciaAgencia: 1_400_000, totalVendido: 9_500_000, comisiones: 100_000 });
    expect(fila?.nombre).toBeTruthy();
    await expect(conAmbito(vendedor, () => leerRentabilidad())).rejects.toBeInstanceOf(ErrorPermiso);
  });
});
