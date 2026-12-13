import { beforeAll, describe, expect, it } from "vitest";
import { conexionBd } from "./bd";
import { CLAVE_DEMO, sembrarDemo } from "./demo-saas";
import { entrarLocal, esPlataforma, misAgencias } from "./saas";

// La cuenta propia de la demo viene del entorno local (nunca del código): aquí se usan valores inventados.
const ENTORNO = { SAAS_DEMO: "1", AUTH_PROVEEDOR: "local", DEMO_ADMIN_EMAIL: "Admin.Propio@Demo.TEST", DEMO_ADMIN_CLAVE: "clave-propia-de-prueba-1" };

describe("datos de la demo", () => {
  beforeAll(async () => {
    expect(await sembrarDemo(await conexionBd(), ENTORNO)).toBe(true);
  }, 60_000);

  it("no se vuelve a sembrar ni duplica la cuenta propia", async () => {
    expect(await sembrarDemo(await conexionBd(), ENTORNO)).toBe(false);
    const f = await (await conexionBd()).filas("SELECT 1 FROM usuarios WHERE email = 'admin.propio@demo.test'");
    expect(f).toHaveLength(1);
  });

  it("no siembra con Supabase, sin el interruptor o con otro proveedor", async () => {
    const bd = await conexionBd();
    expect(await sembrarDemo(bd, { ...ENTORNO, SUPABASE_DB_URL: "postgres://x" })).toBe(false);
    expect(await sembrarDemo(bd, { ...ENTORNO, SAAS_DEMO: "0" })).toBe(false);
    expect(await sembrarDemo(bd, { ...ENTORNO, AUTH_PROVEEDOR: "supabase" })).toBe(false);
  });

  it("la cuenta propia entra con su clave (guardada con hash), es de plataforma y propietaria; con otra clave no", async () => {
    const id = await entrarLocal("admin.propio@demo.test", ENTORNO.DEMO_ADMIN_CLAVE);
    expect(id).toBeTruthy();
    expect(await entrarLocal("admin.propio@demo.test", "otra-clave-cualquiera-1")).toBeNull();
    const [h] = await (await conexionBd()).filas<{ hash: string }>("SELECT c.hash FROM private.credenciales c JOIN usuarios u ON u.id = c.usuario_id WHERE u.email = 'admin.propio@demo.test'");
    expect(h.hash).not.toContain(ENTORNO.DEMO_ADMIN_CLAVE);
    expect(await esPlataforma(id!)).toBe(true);
    const roles = (await misAgencias(id!)).map((a) => a.rol);
    expect(roles).toHaveLength(1); // una cuenta, una agencia
    expect(new Set(roles)).toEqual(new Set(["propietario"]));
  });

  it("los roles no se mezclan: el vendedor no es de plataforma y la dueña de una agencia tampoco", async () => {
    const vendedor = await entrarLocal("vendedor@demo.test", CLAVE_DEMO);
    const dueno = await entrarLocal("dueno@demo.test", CLAVE_DEMO);
    expect(await esPlataforma(vendedor!)).toBe(false);
    expect(await esPlataforma(dueno!)).toBe(false);
    expect((await misAgencias(vendedor!))[0].rol).toBe("vendedor");
  });
});
