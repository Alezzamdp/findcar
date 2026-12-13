import { beforeAll, describe, expect, it } from "vitest";
import { conexionBd } from "./bd";
import { CLAVE_DEMO, sembrarDemo } from "./demo-saas";
import { aplicarReinicioLocal, entrarLocal, misAgencias, pedirReinicioLocal } from "./saas";
import { firmarSesionSaas, leerSesionSaas, revocarSesiones, sesionRevocada } from "./sesion-saas";

const ENTORNO = { SAAS_DEMO: "1", AUTH_PROVEEDOR: "local" };
const SECRETO = { SESION_SECRETO: "s".repeat(40) };

describe("sesiones que el servidor puede invalidar (migración 0012)", () => {
  beforeAll(async () => {
    await sembrarDemo(await conexionBd(), ENTORNO);
  }, 60_000);

  it("una sesión nueva vale; tras cerrar sesión, las emitidas antes dejan de valer y las nuevas sí", async () => {
    const bd = await conexionBd();
    const u = (await entrarLocal("vendedor@demo.test", CLAVE_DEMO))!;
    const ahora = Date.now();
    const vieja = leerSesionSaas(firmarSesionSaas({ u, a: null }, ahora, SECRETO), ahora, SECRETO)!;
    expect(await sesionRevocada(bd, vieja)).toBe(false);
    await revocarSesiones(bd, u, ahora + 10);
    expect(await sesionRevocada(bd, vieja)).toBe(true);
    const nueva = leerSesionSaas(firmarSesionSaas({ u, a: null }, ahora + 20, SECRETO), ahora + 20, SECRETO)!;
    expect(await sesionRevocada(bd, nueva)).toBe(false);
  });

  it("una cookie sin fecha de emisión (anterior a la 0012) vale hasta que haya un cierre de sesión", async () => {
    const bd = await conexionBd();
    const u = (await entrarLocal("admin@demo.test", CLAVE_DEMO))!;
    expect(await sesionRevocada(bd, { u, a: null, exp: Date.now() + 1000, iat: 0 })).toBe(false);
    await revocarSesiones(bd, u);
    expect(await sesionRevocada(bd, { u, a: null, exp: Date.now() + 1000, iat: 0 })).toBe(true);
  });

  it("un usuario desactivado o que no existe tiene la sesión revocada", async () => {
    const bd = await conexionBd();
    expect(await sesionRevocada(bd, { u: "00000000-0000-4000-8000-000000000000", a: null, exp: Date.now() + 1000, iat: Date.now() })).toBe(true);
  });

  it("revocar la sesión de una persona no toca las de otra", async () => {
    const bd = await conexionBd();
    const a = (await entrarLocal("dueno@demo.test", CLAVE_DEMO))!;
    const b = (await entrarLocal("sur@demo.test", CLAVE_DEMO))!;
    const ahora = Date.now();
    await revocarSesiones(bd, a, ahora + 5);
    expect(await sesionRevocada(bd, { u: a, a: null, exp: ahora + 1e6, iat: ahora })).toBe(true);
    expect(await sesionRevocada(bd, { u: b, a: null, exp: ahora + 1e6, iat: ahora })).toBe(false);
  });

  it("cambiar la contraseña con el enlace de recuperación invalida las sesiones anteriores", async () => {
    const bd = await conexionBd();
    const u = (await entrarLocal("vendedor-sur@demo.test", CLAVE_DEMO))!;
    const ahora = Date.now();
    const antes = { u, a: null, exp: ahora + 1e6, iat: ahora - 1000 };
    expect(await sesionRevocada(bd, antes)).toBe(false);
    const token = await pedirReinicioLocal("vendedor-sur@demo.test");
    expect(token).toBeTruthy();
    await aplicarReinicioLocal(token!, "otra-clave-nueva-123");
    expect(await sesionRevocada(bd, antes)).toBe(true);
  });
});

describe("las dos agencias de la demo no se ven entre sí", () => {
  it("cada cuenta tiene una sola agencia y son distintas", async () => {
    const demoAutos = await misAgencias((await entrarLocal("dueno@demo.test", CLAVE_DEMO))!);
    const sur = await misAgencias((await entrarLocal("sur@demo.test", CLAVE_DEMO))!);
    expect(demoAutos).toHaveLength(1);
    expect(sur).toHaveLength(1);
    expect(demoAutos[0].id).not.toBe(sur[0].id);
    expect(demoAutos[0].slug).toBe("demo-autos");
    expect(sur[0].slug).toBe("sur-automotores");
  });
});
