import { beforeAll, describe, expect, it } from "vitest";
import { cargarAmbito, conAmbito, ErrorPermiso, type Ambito } from "./agencia-actual";
import { conexionBd } from "./bd";
import {
  aceptarInvitacion,
  altaAgencia,
  aplicarReinicioLocal,
  cambiarEstadoAgencia,
  cambiarRol,
  editarAgenciaPlataforma,
  editarMiAgencia,
  entrarLocal,
  ErrorSaas,
  esPlataforma,
  fijarActiva,
  fijarLimitesIa,
  fijarPrecioModeloIa,
  hashDeToken,
  infoInvitacion,
  invitar,
  leerMiAgencia,
  listarAgenciasPlataforma,
  listarEquipo,
  listarInvitaciones,
  listarPreciosIa,
  misAgencias,
  pedirReinicioLocal,
  perfilDe,
  registrarLocalPorInvitacion,
  reenviarInvitacion,
  revocarInvitacion,
} from "./saas";
import { estadoUsoIa, registrarUsoIa, ultimosUsosIa } from "./uso-ia";

// El SaaS de punta a punta sobre PGlite en memoria (la capa de datos real, con RLS y contexto firmado):
// altas desde la plataforma, cuentas locales de prueba, invitaciones, equipo, permisos y límites de IA.
// No prueba Supabase Auth ni el pooler (pendiente de un proyecto de pruebas).

const CLAVE = "una-clave-larga-123";

let plat: string; // usuario de la plataforma
let A: string;
let B: string;
let u: Record<string, string> = {};

const como = async <T>(quien: string, agencia: string, fn: () => Promise<T>): Promise<T> => {
  const bd = await conexionBd();
  const ambito: Ambito = await cargarAmbito(bd, { via: "usuario", usuarioId: u[quien], agenciaId: agencia });
  return conAmbito(ambito, fn);
};

/** Crea una cuenta local dando de alta una invitación y registrándose con ella. */
async function cuentaPorInvitacion(agencia: string, quienInvita: string, email: string, rol: "propietario" | "administrador" | "vendedor", nombre: string) {
  const { token } = await como(quienInvita, agencia, () => invitar(email, rol));
  const id = await registrarLocalPorInvitacion(token, nombre, CLAVE);
  await aceptarInvitacion(id, token);
  return id;
}

beforeAll(async () => {
  const bd = await conexionBd();
  const [p] = await bd.filas<{ id: string }>("INSERT INTO usuarios (email, nombre) VALUES ('plataforma@saas.test', 'Plataforma') RETURNING id");
  plat = p.id;
  await bd.ejecutar("INSERT INTO plataforma_admins (usuario_id) VALUES ($1)", [plat]);

  // Dos agencias dadas de alta como en producción, con sus propietarios activados por el enlace.
  const a = await altaAgencia(plat, { slug: "agencia-a", nombre: "Autos A", propietarioEmail: "owner-a@a.test", cuit: "30-12345678-9", pais: "AR" });
  const b = await altaAgencia(plat, { slug: "agencia-b", nombre: "Autos B", propietarioEmail: "owner-b@b.test" });
  A = a.agenciaId;
  B = b.agenciaId;
  u.ownerA = await registrarLocalPorInvitacion(a.tokenActivacion, "Dueña A", CLAVE);
  await aceptarInvitacion(u.ownerA, a.tokenActivacion);
  u.ownerB = await registrarLocalPorInvitacion(b.tokenActivacion, "Dueño B", CLAVE);
  await aceptarInvitacion(u.ownerB, b.tokenActivacion);
  u.adminA = await cuentaPorInvitacion(A, "ownerA", "admin-a@a.test", "administrador", "Admin A");
  u.vendA = await cuentaPorInvitacion(A, "ownerA", "vend-a@a.test", "vendedor", "Vendedor A");
  u.vendB = await cuentaPorInvitacion(B, "ownerB", "vend-b@b.test", "vendedor", "Vendedor B");
}, 120_000);

describe("alta de agencias desde la plataforma", () => {
  it("crea todo junto: agencia, ajustes, conexiones, límites, propietario con membresía, invitación de activación y auditoría", async () => {
    const bd = await conexionBd();
    const f = async (sql: string) => String((await bd.filas<{ n: string | number }>(sql, [A]))[0].n);
    expect(await f("SELECT count(*) n FROM ajustes WHERE agencia_id = $1")).toBe("1");
    expect(await f("SELECT count(*) n FROM agencia_conexiones WHERE agencia_id = $1")).toBe("1");
    expect(await f("SELECT count(*) n FROM agencia_limites_ia WHERE agencia_id = $1")).toBe("1");
    expect(await f("SELECT count(*) n FROM membresias WHERE agencia_id = $1 AND rol = 'propietario' AND activa")).toBe("1");
    expect(await f("SELECT count(*) n FROM invitaciones WHERE agencia_id = $1 AND tipo = 'activacion' AND usada_en IS NOT NULL")).toBe("1");
    expect(await f("SELECT count(*) n FROM auditoria WHERE agencia_id = $1 AND tabla = 'agencias' AND accion = 'insert' AND via = 'plataforma'")).toBe("1");
    const [ag] = await bd.filas<{ propietario_principal: string }>("SELECT propietario_principal FROM agencias WHERE id = $1", [A]);
    expect(ag.propietario_principal).toBe(u.ownerA);
  });

  it("solo la plataforma crea agencias: ni el propietario de una agencia ni un usuario sin plataforma", async () => {
    await expect(altaAgencia(u.ownerA, { slug: "intrusa", nombre: "X", propietarioEmail: "x@x.test" })).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(listarAgenciasPlataforma(u.vendA)).rejects.toBeInstanceOf(ErrorPermiso).catch(async () => {
      // Sin ser plataforma la lista llega vacía: tampoco filtra nada.
      expect(await listarAgenciasPlataforma(u.vendA)).toEqual([]);
    });
    expect(await esPlataforma(plat)).toBe(true);
    expect(await esPlataforma(u.ownerA)).toBe(false);
  });

  it("no hay agencias huérfanas: si falla algo, no queda nada a medias", async () => {
    const bd = await conexionBd();
    const antes = (await bd.filas<{ n: string }>("SELECT count(*) n FROM agencias"))[0].n;
    await expect(altaAgencia(plat, { slug: "agencia-a", nombre: "Repetida", propietarioEmail: "otro@x.test" })).rejects.toBeInstanceOf(ErrorSaas);
    await expect(altaAgencia(plat, { slug: "mala-cuit", nombre: "X", propietarioEmail: "o@x.test", cuit: "123" })).rejects.toBeInstanceOf(ErrorSaas);
    await expect(altaAgencia(plat, { slug: "Mal Slug", nombre: "X", propietarioEmail: "o@x.test" })).rejects.toBeInstanceOf(ErrorSaas);
    await expect(altaAgencia(plat, { slug: "sin-dueno", nombre: "X", propietarioEmail: "no-es-correo" })).rejects.toBeInstanceOf(ErrorSaas);
    expect(Number((await bd.filas<{ n: string }>("SELECT count(*) n FROM agencias"))[0].n)).toBe(Number(antes));
    expect(Number((await bd.filas<{ n: string }>("SELECT count(*) n FROM usuarios WHERE email IN ('otro@x.test', 'o@x.test')"))[0].n)).toBe(0);
  });

  it("la plataforma edita y suspende; una agencia suspendida deja a su gente fuera hasta que se reactiva", async () => {
    await editarAgenciaPlataforma(plat, B, { direccion: "Calle 1", plan: "pro" });
    const lista = await listarAgenciasPlataforma(plat);
    expect(lista.find((x) => x.id === B)?.plan).toBe("pro");
    await cambiarEstadoAgencia(plat, B, "suspendida");
    expect((await misAgencias(u.ownerB))[0].disponible).toBe(false);
    await expect(como("ownerB", B, () => listarEquipo())).rejects.toBeInstanceOf(ErrorPermiso);
    await cambiarEstadoAgencia(plat, B, "activa");
    expect((await misAgencias(u.ownerB))[0].disponible).toBe(true);
    expect((await como("ownerB", B, () => listarEquipo())).length).toBeGreaterThan(0);
  });

  it("el listado de la plataforma muestra cuentas y totales, nunca datos de clientes ni costos", async () => {
    const [primera] = await listarAgenciasPlataforma(plat);
    const claves = Object.keys(primera).join(",");
    expect(claves).not.toMatch(/lead|cliente|mensaje|telefono|costo|precio/i);
    expect(primera.usuariosActivos).toBeGreaterThan(0);
  });
});

describe("identidad: cuentas locales de prueba", () => {
  it("login válido, contraseña mala, correo inexistente y datos hostiles", async () => {
    expect(await entrarLocal("OWNER-A@a.test", CLAVE)).toBe(u.ownerA);
    expect(await entrarLocal("owner-a@a.test", "otra-clave-larga-1")).toBeNull();
    expect(await entrarLocal("nadie@a.test", CLAVE)).toBeNull();
    expect(await entrarLocal("' OR '1'='1' --", CLAVE)).toBeNull();
    expect(await entrarLocal("owner-a@a.test'; DROP TABLE usuarios; --", CLAVE)).toBeNull();
    expect((await (await conexionBd()).filas("SELECT 1 FROM usuarios LIMIT 1")).length).toBe(1);
  });

  it("una contraseña corta no sirve para registrarse", async () => {
    const { token } = await como("ownerA", A, () => invitar("corta@a.test", "vendedor"));
    await expect(registrarLocalPorInvitacion(token, "X", "corta")).rejects.toBeInstanceOf(ErrorSaas);
  });

  it("recuperar la contraseña: el enlace sirve una vez, vence y no revela si el correo existe", async () => {
    expect(await pedirReinicioLocal("no-existe@a.test")).toBeNull();
    const t = await pedirReinicioLocal("vend-a@a.test");
    expect(t).toBeTruthy();
    await expect(aplicarReinicioLocal(t!, "corta")).rejects.toBeInstanceOf(ErrorSaas);
    await aplicarReinicioLocal(t!, "nueva-clave-larga-9");
    expect(await entrarLocal("vend-a@a.test", CLAVE)).toBeNull();
    expect(await entrarLocal("vend-a@a.test", "nueva-clave-larga-9")).toBe(u.vendA);
    await expect(aplicarReinicioLocal(t!, "otra-clave-larga-9")).rejects.toThrow(/no es válido|venci/i);
    // Vencido
    const t2 = (await pedirReinicioLocal("vend-a@a.test"))!;
    await (await conexionBd()).ejecutar("UPDATE private.reinicios_clave SET expira_en = $1 WHERE token_hash = $2", [Date.now() - 1000, hashDeToken(t2)]);
    await expect(aplicarReinicioLocal(t2, "otra-clave-larga-9")).rejects.toThrow(/no es válido|venci/i);
    // Se deja la contraseña como estaba para el resto de pruebas.
    const t3 = (await pedirReinicioLocal("vend-a@a.test"))!;
    await aplicarReinicioLocal(t3, CLAVE);
  });

  it("las credenciales no se leen ni se escriben desde el rol de la aplicación", async () => {
    const bd = await conexionBd();
    const [r] = await bd.filas<{ s: boolean; i: boolean }>(
      "SELECT has_table_privilege('app_crm', 'private.credenciales', 'SELECT') s, has_table_privilege('app_crm', 'private.credenciales', 'INSERT') i",
    );
    expect(r).toEqual({ s: false, i: false });
  });

  it("el perfil dice quién es y si es de la plataforma", async () => {
    expect(await perfilDe(plat)).toMatchObject({ email: "plataforma@saas.test", esPlataforma: true });
    expect(await perfilDe(u.ownerA)).toMatchObject({ esPlataforma: false });
  });
});

describe("una persona en varias agencias", () => {
  it("lista las suyas, no las ajenas, y no entra en una donde no es miembro", async () => {
    expect((await misAgencias(u.ownerA)).map((x) => x.id)).toEqual([A]);
    expect(await misAgencias(plat)).toEqual([]);
    const bd = await conexionBd();
    await expect(cargarAmbito(bd, { via: "usuario", usuarioId: u.ownerA, agenciaId: B })).rejects.toBeInstanceOf(ErrorPermiso);
    // Una persona de A es invitada también a B con otro rol.
    const { token } = await como("ownerB", B, () => invitar("owner-a@a.test", "administrador"));
    await aceptarInvitacion(u.ownerA, token);
    const mias = await misAgencias(u.ownerA);
    expect(mias.map((x) => x.id).sort()).toEqual([A, B].sort());
    expect(mias.find((x) => x.id === A)?.rol).toBe("propietario");
    expect(mias.find((x) => x.id === B)?.rol).toBe("administrador");
    // Cada agencia ve solo su equipo.
    const equipoB = await como("ownerA", B, () => listarEquipo());
    expect(equipoB.map((x) => x.email)).toContain("vend-b@b.test");
    expect(equipoB.map((x) => x.email)).not.toContain("vend-a@a.test");
  });

  it("una membresía revocada corta el acceso en la siguiente petición", async () => {
    const { token } = await como("ownerA", A, () => invitar("temporal@a.test", "vendedor"));
    const id = await registrarLocalPorInvitacion(token, "Temporal", CLAVE);
    await aceptarInvitacion(id, token);
    u.temporal = id;
    expect((await como("temporal", A, () => leerMiAgencia())).id).toBe(A);
    await como("ownerA", A, () => fijarActiva(id, false));
    await expect(como("temporal", A, () => leerMiAgencia())).rejects.toBeInstanceOf(ErrorPermiso);
    // Suspendida en la agencia: para la base ya no es miembro, y la agencia ni aparece en su lista.
    expect(await misAgencias(id)).toEqual([]);
    await como("ownerA", A, () => fijarActiva(id, true));
    expect((await como("temporal", A, () => leerMiAgencia())).id).toBe(A);
  });

  it("un usuario desactivado no entra a ninguna agencia", async () => {
    const bd = await conexionBd();
    await bd.ejecutar("UPDATE usuarios SET activo = false WHERE id = $1", [u.temporal]);
    await expect(cargarAmbito(bd, { via: "usuario", usuarioId: u.temporal, agenciaId: A })).rejects.toBeInstanceOf(ErrorPermiso);
    expect(await entrarLocal("temporal@a.test", CLAVE)).toBeNull();
    await bd.ejecutar("UPDATE usuarios SET activo = true WHERE id = $1", [u.temporal]);
  });
});

describe("invitaciones", () => {
  it("válida: se acepta una sola vez y solo por la persona invitada", async () => {
    const { token } = await como("adminA", A, () => invitar("nuevo@a.test", "vendedor"));
    expect(await infoInvitacion(token)).toMatchObject({ email: "nuevo@a.test", rol: "vendedor", estado: "pendiente", cuentaExiste: false });
    // Otra persona (otra cuenta) no la puede aceptar con ese token.
    await expect(aceptarInvitacion(u.vendB, token)).rejects.toBeInstanceOf(ErrorPermiso);
    const id = await registrarLocalPorInvitacion(token, "Nuevo", CLAVE);
    await aceptarInvitacion(id, token);
    await expect(aceptarInvitacion(id, token)).rejects.toBeInstanceOf(ErrorPermiso);
    expect((await infoInvitacion(token))?.estado).toBe("usada");
  });

  it("duplicada, de alguien que ya es del equipo, con correo mal escrito o con un rol inventado", async () => {
    await como("ownerA", A, () => invitar("dup@a.test", "vendedor"));
    await expect(como("ownerA", A, () => invitar("DUP@a.test", "vendedor"))).rejects.toMatchObject({ codigo: "conflicto" });
    await expect(como("ownerA", A, () => invitar("vend-a@a.test", "vendedor"))).rejects.toMatchObject({ codigo: "conflicto" });
    await expect(como("ownerA", A, () => invitar("mal-correo", "vendedor"))).rejects.toBeInstanceOf(ErrorSaas);
    await expect(como("ownerA", A, () => invitar("x@a.test", "superadmin" as never))).rejects.toBeInstanceOf(ErrorSaas);
  });

  it("vencida: no se puede usar y se puede volver a invitar a esa persona", async () => {
    const { token, id } = await como("ownerA", A, () => invitar("vieja@a.test", "vendedor"));
    const bd = await conexionBd();
    await bd.ejecutar("UPDATE invitaciones SET expira_en = $1 WHERE id = $2", [Date.now() - 1000, id]);
    expect((await infoInvitacion(token))?.estado).toBe("vencida");
    await expect(registrarLocalPorInvitacion(token, "Vieja", CLAVE)).rejects.toBeInstanceOf(ErrorPermiso);
    const otra = await como("ownerA", A, () => invitar("vieja@a.test", "vendedor"));
    expect(otra.id).not.toBe(id);
  });

  it("revocada: deja de servir; reenviar da un enlace nuevo y anula el anterior", async () => {
    const { token, id } = await como("ownerA", A, () => invitar("rev@a.test", "vendedor"));
    await como("ownerA", A, () => revocarInvitacion(id));
    expect((await infoInvitacion(token))?.estado).toBe("revocada");
    await expect(registrarLocalPorInvitacion(token, "Rev", CLAVE)).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("ownerA", A, () => reenviarInvitacion(id))).rejects.toBeInstanceOf(ErrorPermiso);

    const b = await como("ownerA", A, () => invitar("reenv@a.test", "vendedor"));
    const nuevo = await como("ownerA", A, () => reenviarInvitacion(b.id));
    expect(await infoInvitacion(b.token)).toBeNull();
    expect((await infoInvitacion(nuevo.token))?.estado).toBe("pendiente");
    const lista = await como("ownerA", A, () => listarInvitaciones());
    expect(lista.find((x) => x.id === b.id)?.envios).toBe(2);
    expect(lista.find((x) => x.id === id)?.estado).toBe("revocada");
  });

  it("no hay escalada de privilegios: el administrador no invita propietarios ni el vendedor invita a nadie", async () => {
    await expect(como("adminA", A, () => invitar("jefe@a.test", "propietario"))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("vendA", A, () => invitar("x@a.test", "vendedor"))).rejects.toBeInstanceOf(ErrorPermiso);
    // Una invitación de propietario creada por un propietario tampoco la revoca ni reenvía el administrador.
    const { id } = await como("ownerA", A, () => invitar("copropietario@a.test", "propietario"));
    await expect(como("adminA", A, () => revocarInvitacion(id))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("adminA", A, () => reenviarInvitacion(id))).rejects.toBeInstanceOf(ErrorPermiso);
    // Y no hay forma de invitar con la agencia de otro: la agencia sale del ámbito, no del argumento.
    const mia = await como("ownerA", A, () => listarInvitaciones());
    const deB = await como("ownerB", B, () => listarInvitaciones());
    expect(deB.some((x) => mia.some((m) => m.id === x.id))).toBe(false);
  });

  it("el token nunca se guarda ni se puede leer: la base solo tiene su hash", async () => {
    const { token } = await como("ownerA", A, () => invitar("hash@a.test", "vendedor"));
    const bd = await conexionBd();
    const [f] = await bd.filas<{ token_hash: string }>("SELECT token_hash FROM invitaciones WHERE email = 'hash@a.test'");
    expect(f.token_hash).toBe(hashDeToken(token));
    expect(f.token_hash).not.toContain(token);
    const [p] = await bd.filas<{ s: boolean }>("SELECT has_column_privilege('app_crm', 'public.invitaciones', 'token_hash', 'SELECT') s");
    expect(p.s).toBe(false);
  });
});

describe("equipo y roles", () => {
  it("el propietario ve el equipo; el vendedor no", async () => {
    const equipo = await como("ownerA", A, () => listarEquipo());
    expect(equipo.map((x) => x.rol)).toContain("administrador");
    expect(equipo.find((x) => x.esYo)?.email).toBe("owner-a@a.test");
    await expect(como("vendA", A, () => listarEquipo())).rejects.toBeInstanceOf(ErrorPermiso);
  });

  it("cambiar roles: nadie se cambia a sí mismo, el vendedor no cambia a nadie y el administrador no toca a un propietario", async () => {
    await expect(como("adminA", A, () => cambiarRol(u.adminA, "propietario"))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("ownerA", A, () => cambiarRol(u.ownerA, "vendedor"))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("vendA", A, () => cambiarRol(u.vendA, "administrador"))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("adminA", A, () => cambiarRol(u.ownerA, "vendedor"))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("adminA", A, () => cambiarRol(u.vendA, "propietario"))).rejects.toBeInstanceOf(ErrorPermiso);
    await como("adminA", A, () => cambiarRol(u.vendA, "administrador"));
    expect((await como("ownerA", A, () => listarEquipo())).find((x) => x.usuarioId === u.vendA)?.rol).toBe("administrador");
    await como("ownerA", A, () => cambiarRol(u.vendA, "vendedor"));
  });

  it("no se puede dejar la agencia sin propietario, ni cambiando el rol ni suspendiendo", async () => {
    // Un segundo propietario (ownerB en A) puede bajar al primero... y entonces el último ya no se toca.
    const { token } = await como("ownerA", A, () => invitar("owner-b@b.test", "propietario"));
    await aceptarInvitacion(u.ownerB, token);
    await como("ownerB", A, () => cambiarRol(u.ownerA, "administrador"));
    // ownerA (ahora administrador) no puede degradar al último propietario.
    await expect(como("ownerA", A, () => cambiarRol(u.ownerB, "vendedor"))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("ownerA", A, () => fijarActiva(u.ownerB, false))).rejects.toBeInstanceOf(ErrorPermiso);
    // Ni siquiera el propietario puede quitarse a sí mismo.
    await expect(como("ownerB", A, () => fijarActiva(u.ownerB, false))).rejects.toBeInstanceOf(ErrorPermiso);
    // Y por la base, con la conexión privilegiada, el último propietario tampoco se va.
    const bd = await conexionBd();
    await expect(bd.ejecutar("UPDATE membresias SET activa = false WHERE agencia_id = $1 AND usuario_id = $2", [A, u.ownerB])).rejects.toThrow(/propietario activo/);
    // Se devuelve la propiedad a ownerA.
    await como("ownerB", A, () => cambiarRol(u.ownerA, "propietario"));
  });

  it("suspender a alguien lo deja fuera de esa agencia pero no de las demás", async () => {
    await como("ownerA", A, () => fijarActiva(u.ownerB, false));
    await expect(como("ownerB", A, () => listarEquipo())).rejects.toBeInstanceOf(ErrorPermiso);
    expect((await como("ownerB", B, () => listarEquipo())).length).toBeGreaterThan(0);
    await como("ownerA", A, () => fijarActiva(u.ownerB, true));
  });
});

describe("datos de la agencia", () => {
  it("el propietario edita los datos de su agencia; el vendedor no; el CUIT mal escrito se rechaza", async () => {
    await como("ownerA", A, () => editarMiAgencia({ nombreLegal: "Autos A SRL", direccion: "Av. Colón 1", telefono: "+54 223 000", emailContacto: "hola@a.test" }));
    const a = await como("ownerA", A, () => leerMiAgencia());
    expect(a).toMatchObject({ nombreLegal: "Autos A SRL", cuit: "30-12345678-9", direccion: "Av. Colón 1" });
    await expect(como("vendA", A, () => editarMiAgencia({ nombre: "Hackeada" }))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("ownerA", A, () => editarMiAgencia({ cuit: "abc" }))).rejects.toBeInstanceOf(ErrorSaas);
    await expect(como("ownerA", A, () => editarMiAgencia({ zonaHoraria: "Marte/Olimpo" }))).rejects.toBeInstanceOf(ErrorSaas);
    expect((await como("ownerB", B, () => leerMiAgencia())).nombre).toBe("Autos B");
  });

  it("estado, plan y propietario principal no los cambia la agencia (solo la plataforma)", async () => {
    const bd = await conexionBd();
    const p = await bd.filas<{ c: string; ok: boolean }>(
      `SELECT c, has_column_privilege('app_crm', 'public.agencias', c, 'UPDATE') ok FROM unnest(ARRAY['estado', 'plan', 'propietario_principal', 'slug']) c`,
    );
    expect(p.every((x) => x.ok === false)).toBe(true);
  });
});

describe("límites y uso de IA", () => {
  it("sin precio cargado no se inventa el costo; con precio se calcula en la base", async () => {
    await como("ownerA", A, () => registrarUsoIa({ modelo: "modelo-x", operacion: "responder", tokensEntrada: 1000, tokensSalida: 500, resultado: "ok" }));
    let e = await como("ownerA", A, () => estadoUsoIa());
    expect(e.mesUsd).toBe(0);
    expect(e.sinPrecio).toBe(1);
    await fijarPrecioModeloIa(plat, "modelo-x", 3, 15);
    await como("ownerA", A, () => registrarUsoIa({ modelo: "modelo-x", operacion: "responder", tokensEntrada: 1_000_000, tokensSalida: 100_000, resultado: "ok" }));
    e = await como("ownerA", A, () => estadoUsoIa());
    expect(e.mesUsd).toBeCloseTo(4.5, 5); // 1M × 3 + 0,1M × 15
    expect(e.diaUsd).toBeCloseTo(4.5, 5);
    expect(await listarPreciosIa(plat)).toEqual([{ modelo: "modelo-x", entrada: 3, salida: 15 }]);
    const usos = await como("ownerA", A, () => ultimosUsosIa());
    expect(usos[0]).toMatchObject({ costeConocido: true, operacion: "responder" });
    expect(usos[1].costeConocido).toBe(false);
  });

  it("límite diario y mensual: alerta, bloqueo y el modo «solo avisar»", async () => {
    await fijarLimitesIa(plat, A, { diarioUsd: 10, mensualUsd: 100, bloquear: true, alertaPct: 40 });
    let e = await como("ownerA", A, () => estadoUsoIa());
    expect(e).toMatchObject({ enAlerta: true, superado: false, bloqueado: false });
    await como("ownerA", A, () => registrarUsoIa({ modelo: "modelo-x", operacion: "responder", tokensEntrada: 2_000_000, tokensSalida: 0, resultado: "ok" })); // +6
    e = await como("ownerA", A, () => estadoUsoIa());
    expect(e).toMatchObject({ superado: true, bloqueado: true });
    await fijarLimitesIa(plat, A, { diarioUsd: 10, mensualUsd: 100, bloquear: false, alertaPct: 40 });
    e = await como("ownerA", A, () => estadoUsoIa());
    expect(e).toMatchObject({ superado: true, bloqueado: false });
    // Mensual
    await fijarLimitesIa(plat, A, { diarioUsd: null, mensualUsd: 10.5, bloquear: true, alertaPct: 80 });
    expect((await como("ownerA", A, () => estadoUsoIa())).bloqueado).toBe(true);
    await fijarLimitesIa(plat, A, { diarioUsd: null, mensualUsd: null, bloquear: true, alertaPct: 80 });
    expect(await como("ownerA", A, () => estadoUsoIa())).toMatchObject({ bloqueado: false, superado: false });
  });

  it("una agencia no ve ni cuenta el consumo de otra", async () => {
    expect((await como("ownerB", B, () => estadoUsoIa())).mesUsd).toBe(0);
    expect(await como("ownerB", B, () => ultimosUsosIa())).toEqual([]);
    await como("ownerB", B, () => registrarUsoIa({ modelo: "modelo-x", operacion: "responder", tokensEntrada: 1_000_000, tokensSalida: 0, resultado: "ok" }));
    expect((await como("ownerB", B, () => estadoUsoIa())).mesUsd).toBeCloseTo(3, 5);
    expect((await como("ownerA", A, () => estadoUsoIa())).mesUsd).toBeCloseTo(10.5, 5);
  });

  it("solo quien tiene «ver uso de IA» lo ve; el vendedor puede registrar pero no leer ni cambiar límites ni precios", async () => {
    await expect(como("vendA", A, () => estadoUsoIa())).rejects.toBeInstanceOf(ErrorPermiso);
    expect(await como("vendA", A, () => ultimosUsosIa())).toEqual([]);
    await como("vendA", A, () => registrarUsoIa({ modelo: "modelo-x", operacion: "consulta", tokensEntrada: 1, tokensSalida: 1, resultado: "ok" }));
    await expect(fijarLimitesIa(u.ownerA, A, { diarioUsd: 1, mensualUsd: 1, bloquear: true, alertaPct: 80 })).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(fijarPrecioModeloIa(u.ownerA, "modelo-x", 0, 0)).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(fijarLimitesIa(plat, A, { diarioUsd: -1, mensualUsd: null, bloquear: true, alertaPct: 80 })).rejects.toBeInstanceOf(ErrorSaas);
  });

  it("el costo no se puede falsificar: la aplicación no tiene INSERT en uso_ia", async () => {
    const bd = await conexionBd();
    const [r] = await bd.filas<{ i: boolean }>("SELECT has_table_privilege('app_crm', 'public.uso_ia', 'INSERT') i");
    expect(r.i).toBe(false);
  });

  it("los errores del proveedor quedan anotados y la plataforma los cuenta", async () => {
    await como("ownerA", A, () => registrarUsoIa({ modelo: "modelo-x", operacion: "responder", tokensEntrada: 10, tokensSalida: 0, resultado: "error" }));
    const a = (await listarAgenciasPlataforma(plat)).find((x) => x.id === A)!;
    expect(a.erroresIaMes).toBe(1);
    expect(a.usosMes).toBeGreaterThanOrEqual(4);
  });
});

describe("seguridad: la agencia no la decide el navegador", () => {
  it("el equipo, las invitaciones y los datos salen siempre de la agencia del ámbito", async () => {
    const eqA = await como("ownerA", A, () => listarEquipo());
    const eqB = await como("ownerB", B, () => listarEquipo());
    expect(eqA.some((x) => x.email === "vend-b@b.test")).toBe(false);
    expect(eqB.some((x) => x.email === "vend-a@a.test")).toBe(false);
  });

  it("cambiar el rol o suspender a alguien de OTRA agencia no hace nada", async () => {
    await expect(como("ownerA", A, () => cambiarRol(u.vendB, "administrador"))).rejects.toBeInstanceOf(ErrorPermiso);
    await expect(como("ownerA", A, () => fijarActiva(u.vendB, false))).rejects.toBeInstanceOf(ErrorPermiso);
    expect((await como("ownerB", B, () => listarEquipo())).find((x) => x.usuarioId === u.vendB)).toMatchObject({ rol: "vendedor", activa: true });
  });

  it("sin contexto firmado válido la base no deja ver nada de ninguna agencia", async () => {
    const bd = await conexionBd();
    await bd.transaccion(async (q) => {
      await q.filas("SELECT set_config('role', 'app_crm', true)");
      expect((await q.filas("SELECT * FROM agencias")).length).toBe(0);
      expect((await q.filas("SELECT * FROM membresias")).length).toBe(0);
      expect((await q.filas("SELECT id FROM usuarios")).length).toBe(0);
      await q.filas("SELECT set_config('app.ctx', $1, true)", [`{"v":"plataforma","u":"${plat}","a":null,"exp":${Date.now() + 60000}}|${"0".repeat(64)}`]);
      expect((await q.filas("SELECT * FROM private.listar_agencias_plataforma()")).length).toBe(0);
    });
  });
});
