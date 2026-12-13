import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Conexion, type Consultas, conectar } from "./conexion";
import { conContexto, type Contexto, firmarContexto } from "./contexto";
import { migrar } from "./migraciones";

// GRUPO 2: la base de datos con el rol app_crm y RLS activo. Aquí no se confía en ningún filtro de la
// aplicación: muchas consultas van A PROPÓSITO sin filtro por agencia, y es la base la que tiene que frenarlas.
// Motor: PGlite en memoria. NO comprueba el pooler, los roles ni el JWT de Supabase (ver docs/multiagencia/spikes-supabase.md).

const CLAVE = `${randomUUID()}-${randomUUID()}`;
let bd: Conexion;
const como = <T>(c: Contexto, fn: (q: Consultas) => Promise<T>) => conContexto(bd, c, fn, CLAVE);

const ids: Record<string, string> = {};
const A = () => ids.agenciaA;
const B = () => ids.agenciaB;
const usuario = (quien: string, agencia: string): Contexto => ({ via: "usuario", usuarioId: ids[quien], agenciaId: agencia });
const sistema = (agencia: string): Contexto => ({ via: "sistema", agenciaId: agencia });

async function lead(q: Consultas, agencia: string, id: string, nombre: string) {
  await q.ejecutar(
    `INSERT INTO leads (agencia_id, id, telefono, perfil_id, perfil_nombre, nombre, origen, estado, datos, huecos_ofrecidos, creado_en, actualizado_en, cambio_estado_en)
     VALUES ($1, $2, '549111', 'autos', 'Autos', $3, 'whatsapp', 'nuevo', '{}', '[]', 1, 1, 1)`,
    [agencia, id, nombre],
  );
}

beforeAll(async () => {
  bd = await conectar();
  await migrar(bd);
  await bd.filas("SELECT private.fijar_clave_ctx($1)", [CLAVE]);
  for (const [clave, email] of Object.entries({
    plat: "plataforma@x.test", adminA: "admin-a@x.test", vendA: "vend-a@x.test", vendB: "vend-b@x.test", nadie: "nadie@x.test", invitado: "invitado@x.test",
  })) {
    ids[clave] = (await bd.filas<{ id: string }>("INSERT INTO usuarios (email) VALUES ($1) RETURNING id", [email]))[0].id;
  }
  await bd.ejecutar("INSERT INTO plataforma_admins (usuario_id) VALUES ($1)", [ids.plat]);
  const plat: Contexto = { via: "plataforma", usuarioId: ids.plat };
  ids.agenciaA = (await como(plat, (q) => q.filas<{ crear_agencia: string }>("SELECT private.crear_agencia('agencia-a', 'Agencia A', 'owner-a@x.test')")))[0].crear_agencia;
  ids.agenciaB = (await como(plat, (q) => q.filas<{ crear_agencia: string }>("SELECT private.crear_agencia('agencia-b', 'Agencia B', 'owner-b@x.test')")))[0].crear_agencia;
  for (const [k, email] of [["ownerA", "owner-a@x.test"], ["ownerB", "owner-b@x.test"]]) {
    ids[k] = (await bd.filas<{ id: string }>("SELECT id FROM usuarios WHERE email = $1", [email]))[0].id;
  }
  // Los miembros los da de alta el propietario, con RLS (no con el superusuario).
  await como(usuario("ownerA", A()), async (q) => {
    await q.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'administrador')", [A(), ids.adminA]);
    await q.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'vendedor')", [A(), ids.vendA]);
  });
  await como(usuario("ownerB", B()), (q) => q.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'vendedor')", [B(), ids.vendB]));
  // Los MISMOS identificadores en las dos agencias: teléfono, lead, hueco de visita, código y id de vehículo.
  for (const [ag, dueño, nombre, costo] of [[A(), "ownerA", "Ana (A)", 100], [B(), "ownerB", "Beto (B)", 200]] as const) {
    await como(usuario(dueño, ag), async (q) => {
      await lead(q, ag, "549111:autos", nombre);
      await q.ejecutar("INSERT INTO visitas (agencia_id, hueco_id, lead_id, texto, nombre, perfil_nombre, prueba) VALUES ($1, '2026-12-20T10:00', '549111:autos', 't', $2, 'Autos', false)", [ag, nombre]);
      await q.ejecutar("INSERT INTO notas (agencia_id, id, lead_id, texto, ts) VALUES ($1, 'n1', '549111:autos', $2, 1)", [ag, `nota de ${nombre}`]);
      await q.ejecutar("INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, patente, estado, ingreso) VALUES ($1, 'v1', 'A-1', 'Toyota', 'Hilux', 'AB123CD', 'disponible', 1)", [ag]);
      await q.ejecutar("INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, estado, ingreso) VALUES ($1, 'v-reservado', 'A-2', 'VW', 'Amarok', 'reservado', 2)", [ag]);
      await q.ejecutar("INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, costo, actualizado_en) VALUES ($1, 'v1', $2, 1)", [ag, costo]);
      await q.ejecutar("INSERT INTO vehiculo_gastos (agencia_id, id, vehiculo_id, tipo, concepto, monto, fecha, ts) VALUES ($1, 'g1', 'v1', 'reacondicionamiento', 'pintura', $2, '2026-01-01', 1)", [ag, costo / 10]);
      await q.ejecutar("INSERT INTO ajustes (agencia_id, leads_prueba) VALUES ($1, false) ON CONFLICT (agencia_id) DO NOTHING", [ag]);
    });
  }
  await como(usuario("ownerB", B()), (q) => q.ejecutar("INSERT INTO vehiculos (agencia_id, id, codigo, marca, modelo, estado, ingreso) VALUES ($1, 'solo-de-b', 'B-9', 'Fiat', 'Cronos', 'disponible', 3)", [B()]));
}, 120_000);

afterAll(async () => {
  await bd.cerrar();
});

const cuenta = async (q: Consultas, tabla: string) => (await q.filas<{ n: number }>(`SELECT count(*)::int n FROM ${tabla}`))[0].n;

describe("mismos identificadores en dos agencias", () => {
  it("1·2·3 mismo teléfono/lead, mismo horario de visita y mismos ids de vehículo conviven", async () => {
    const a = await como(usuario("ownerA", A()), (q) => q.filas<{ nombre: string }>("SELECT nombre FROM leads WHERE id = '549111:autos'"));
    const b = await como(usuario("ownerB", B()), (q) => q.filas<{ nombre: string }>("SELECT nombre FROM leads WHERE id = '549111:autos'"));
    expect(a).toEqual([{ nombre: "Ana (A)" }]);
    expect(b).toEqual([{ nombre: "Beto (B)" }]);
    expect(await como(usuario("ownerA", A()), (q) => q.filas<{ nombre: string }>("SELECT nombre FROM visitas WHERE hueco_id = '2026-12-20T10:00'"))).toEqual([{ nombre: "Ana (A)" }]);
    expect(await como(usuario("ownerB", B()), (q) => q.filas<{ id: string }>("SELECT id FROM vehiculos WHERE codigo = 'A-1'"))).toEqual([{ id: "v1" }]);
  });

  it("dentro de UNA agencia, el mismo lead sigue siendo único", async () => {
    await expect(como(usuario("ownerA", A()), (q) => lead(q, A(), "549111:autos", "otra vez"))).rejects.toThrow(/duplicate key|unique/i);
  });
});

describe("A no puede leer, modificar ni borrar lo de B (consultas SIN filtro de agencia)", () => {
  const tablas = ["leads", "visitas", "notas", "vehiculos", "vehiculo_costos", "vehiculo_gastos", "ajustes"];
  it("4 · un SELECT sin filtro solo devuelve filas propias, en todas las tablas", async () => {
    for (const t of tablas) {
      const filas = await como(usuario("ownerA", A()), (q) => q.filas<{ agencia_id: string }>(`SELECT agencia_id FROM ${t}`));
      expect(filas.length, t).toBeGreaterThan(0);
      expect(new Set(filas.map((f) => f.agencia_id)), t).toEqual(new Set([A()]));
    }
  });

  it("4 · pedir expresamente la agencia B devuelve 0 filas", async () => {
    for (const t of tablas) expect(await como(usuario("ownerA", A()), (q) => q.filas(`SELECT 1 FROM ${t} WHERE agencia_id = $1`, [B()])), t).toHaveLength(0);
  });

  it("5 · un UPDATE sin WHERE solo toca filas propias", async () => {
    const tocadas = await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE leads SET nombre = 'HACKEADO'"));
    expect(tocadas).toBe(1);
    expect((await bd.filas<{ nombre: string }>("SELECT nombre FROM leads WHERE agencia_id = $1", [B()]))[0].nombre).toBe("Beto (B)");
    await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE leads SET nombre = 'Ana (A)'"));
  });

  it("5 · un UPDATE dirigido a la agencia B no cambia nada", async () => {
    expect(await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE leads SET nombre = 'x' WHERE agencia_id = $1", [B()]))).toBe(0);
    expect(await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE vehiculos SET estado = 'vendido' WHERE agencia_id = $1", [B()]))).toBe(0);
  });

  it("5 · no se puede mover una fila propia a otra agencia (cambiando agencia_id)", async () => {
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE leads SET agencia_id = $1", [B()]))).rejects.toThrow(/row-level security|violates/i);
  });

  it("5 · no se puede insertar una fila con la agencia B", async () => {
    await expect(como(usuario("ownerA", A()), (q) => lead(q, B(), "999:autos", "intruso"))).rejects.toThrow(/row-level security|violates/i);
  });

  it("6 · un DELETE sin WHERE no toca la agencia B (ni siquiera el borrado en cascada)", async () => {
    const antes = await bd.filas<{ n: number }>("SELECT (SELECT count(*) FROM leads WHERE agencia_id = $1)::int + (SELECT count(*) FROM mensajes WHERE agencia_id = $1)::int + (SELECT count(*) FROM visitas WHERE agencia_id = $1)::int + (SELECT count(*) FROM notas WHERE agencia_id = $1)::int n", [B()]);
    await como(sistema(A()), async (q) => {
      await lead(q, A(), "otro:autos", "temporal");
      await q.ejecutar("DELETE FROM leads");
      expect(await cuenta(q, "leads")).toBe(0);
    }).catch(() => undefined);
    const despues = await bd.filas<{ n: number }>("SELECT (SELECT count(*) FROM leads WHERE agencia_id = $1)::int + (SELECT count(*) FROM mensajes WHERE agencia_id = $1)::int + (SELECT count(*) FROM visitas WHERE agencia_id = $1)::int + (SELECT count(*) FROM notas WHERE agencia_id = $1)::int n", [B()]);
    expect(despues).toEqual(antes);
  });

  it("6 · borrar el lead «549111:autos» de A deja intacto el de B y todas sus visitas y notas", async () => {
    await como(usuario("ownerA", A()), async (q) => {
      await q.ejecutar("DELETE FROM leads WHERE id = '549111:autos'");
      expect(await cuenta(q, "visitas")).toBe(0);
      expect(await cuenta(q, "notas")).toBe(0);
    }).then(async () => {
      // Se vuelve a crear para los siguientes tests.
      await como(usuario("ownerA", A()), async (q) => {
        await lead(q, A(), "549111:autos", "Ana (A)");
        await q.ejecutar("INSERT INTO visitas (agencia_id, hueco_id, lead_id, texto, nombre, perfil_nombre, prueba) VALUES ($1, '2026-12-20T10:00', '549111:autos', 't', 'Ana (A)', 'Autos', false)", [A()]);
        await q.ejecutar("INSERT INTO notas (agencia_id, id, lead_id, texto, ts) VALUES ($1, 'n1', '549111:autos', 'nota de Ana (A)', 1)", [A()]);
      });
    });
    expect((await bd.filas<{ n: number }>("SELECT count(*)::int n FROM visitas WHERE agencia_id = $1", [B()]))[0].n).toBe(1);
    expect((await bd.filas<{ n: number }>("SELECT count(*)::int n FROM notas WHERE agencia_id = $1", [B()]))[0].n).toBe(1);
  });
});

describe("fotos, eventos y mensajes no se asocian a padres de otra agencia", () => {
  it("12 · una foto de A no puede colgar de un vehículo que solo existe en B", async () => {
    await expect(
      como(usuario("ownerA", A()), (q) => q.ejecutar("INSERT INTO vehiculo_fotos (agencia_id, id, vehiculo_id, mime, datos, ts) VALUES ($1, 'f1', 'solo-de-b', 'image/png', 'xx', 1)", [A()])),
    ).rejects.toThrow(/foreign key|violates/i);
  });
  it("12 · un evento, un mensaje y una nota tampoco", async () => {
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("INSERT INTO vehiculo_eventos (agencia_id, id, vehiculo_id, tipo, fecha, titulo, ts) VALUES ($1, 'e1', 'solo-de-b', 'otro', '2026-01-01', 't', 1)", [A()]))).rejects.toThrow(/foreign key|violates/i);
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("INSERT INTO mensajes (agencia_id, lead_id, id, de, texto, ts) VALUES ($1, 'lead-de-b', 'm1', 'cliente', 'hola', 1)", [A()]))).rejects.toThrow(/foreign key|violates/i);
  });
  it("12 · con la clave compuesta, ni siquiera sirve declarar la agencia propia con un lead ajeno", async () => {
    await como(usuario("ownerB", B()), (q) => lead(q, B(), "solo-b:autos", "Solo B"));
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("INSERT INTO notas (agencia_id, id, lead_id, texto, ts) VALUES ($1, 'n9', 'solo-b:autos', 'x', 1)", [A()]))).rejects.toThrow(/foreign key|violates/i);
  });
});

describe("costos privados", () => {
  const vendedor = () => usuario("vendA", A());
  it("7 · el vendedor no ve costos ni gastos: ni filas, ni columnas", async () => {
    expect(await como(vendedor(), (q) => q.filas("SELECT * FROM vehiculo_costos"))).toHaveLength(0);
    expect(await como(vendedor(), (q) => q.filas("SELECT * FROM vehiculo_gastos"))).toHaveLength(0);
    // Desde la 0011 las columnas antiguas no existen: ni con nombre ni con * hay nada que filtrar.
    await expect(como(vendedor(), (q) => q.filas("SELECT costo FROM vehiculos"))).rejects.toThrow(/does not exist|permission denied/i);
    await expect(como(vendedor(), (q) => q.filas("SELECT monto FROM vehiculo_eventos"))).rejects.toThrow(/does not exist|permission denied/i);
    const v = await como(vendedor(), (q) => q.filas<Record<string, unknown>>("SELECT * FROM vehiculos"));
    expect(v.length).toBeGreaterThan(0);
    expect(Object.keys(v[0])).not.toContain("costo");
    const e = await como(vendedor(), (q) => q.filas<Record<string, unknown>>("SELECT * FROM vehiculo_eventos"));
    for (const f of e) expect(Object.keys(f)).not.toContain("monto");
  });
  it("7 · el vendedor ve los datos comerciales del vehículo (sin costo)", async () => {
    const f = await como(vendedor(), (q) => q.filas<{ marca: string }>("SELECT marca FROM vehiculos WHERE id = 'v1'"));
    expect(f).toEqual([{ marca: "Toyota" }]);
  });
  it("7 · el vendedor no puede escribir costos, ni pisar los que no ve", async () => {
    await expect(como(vendedor(), (q) => q.ejecutar("INSERT INTO vehiculo_costos (agencia_id, vehiculo_id, costo, actualizado_en) VALUES ($1, 'v-reservado', 1, 1)", [A()]))).rejects.toThrow(/row-level security|violates/i);
    expect(await como(vendedor(), (q) => q.ejecutar("UPDATE vehiculo_costos SET costo = 0"))).toBe(0);
    expect(await como(vendedor(), (q) => q.ejecutar("DELETE FROM vehiculo_costos"))).toBe(0);
    await expect(como(vendedor(), (q) => q.ejecutar("UPDATE vehiculos SET costo = 0"))).rejects.toThrow(/does not exist|permission denied/i);
    expect((await bd.filas<{ costo: number }>("SELECT costo FROM vehiculo_costos WHERE agencia_id = $1 AND vehiculo_id = 'v1'", [A()]))[0].costo).toBe(100);
  });
  it("8 · un administrador autorizado y el propietario sí ven costos y gastos", async () => {
    for (const quien of ["adminA", "ownerA"]) {
      expect(await como(usuario(quien, A()), (q) => q.filas<{ costo: number }>("SELECT costo FROM vehiculo_costos"))).toEqual([{ costo: 100 }]);
      expect(await como(usuario(quien, A()), (q) => q.filas<{ monto: number }>("SELECT monto FROM vehiculo_gastos"))).toEqual([{ monto: 10 }]);
    }
  });
  it("8 · un permiso por usuario puede quitarle los costos a un administrador (y lo da solo el propietario)", async () => {
    await expect(como(usuario("adminA", A()), (q) => q.ejecutar("INSERT INTO membresia_permisos (agencia_id, usuario_id, permiso, concedido) VALUES ($1, $2, 'ver_costos', false)", [A(), ids.adminA]))).rejects.toThrow(/row-level security|violates/i);
    await como(usuario("ownerA", A()), (q) => q.ejecutar("INSERT INTO membresia_permisos (agencia_id, usuario_id, permiso, concedido) VALUES ($1, $2, 'ver_costos', false)", [A(), ids.adminA]));
    expect(await como(usuario("adminA", A()), (q) => q.filas("SELECT * FROM vehiculo_costos"))).toHaveLength(0);
    await como(usuario("ownerA", A()), (q) => q.ejecutar("DELETE FROM membresia_permisos"));
    expect(await como(usuario("adminA", A()), (q) => q.filas("SELECT * FROM vehiculo_costos"))).toHaveLength(1);
  });
  it("el contexto «sistema» (asistente y webhook) nunca ve costos, pero sí opera", async () => {
    expect(await como(sistema(A()), (q) => q.filas("SELECT * FROM vehiculo_costos"))).toHaveLength(0);
    expect(await como(sistema(A()), (q) => cuenta(q, "leads"))).toBeGreaterThan(0);
  });
  it("A no ve los costos de B ni con permiso de costos", async () => {
    expect(await como(usuario("ownerA", A()), (q) => q.filas("SELECT 1 FROM vehiculo_costos WHERE agencia_id = $1", [B()]))).toHaveLength(0);
  });
});

describe("sin membresía, desactivada, agencia suspendida", () => {
  it("9 · un usuario sin membresía no ve ni escribe nada, aunque nombre la agencia", async () => {
    const c = usuario("nadie", A());
    expect(await como(c, (q) => cuenta(q, "leads"))).toBe(0);
    await expect(como(c, (q) => lead(q, A(), "x:autos", "x"))).rejects.toThrow(/row-level security|violates/i);
    expect(await como({ via: "identidad", usuarioId: ids.nadie }, (q) => q.filas("SELECT * FROM agencias"))).toHaveLength(0);
  });
  it("9 · una membresía desactivada pierde el acceso de inmediato, con el mismo contexto firmado", async () => {
    expect(await como(usuario("vendA", A()), (q) => cuenta(q, "leads"))).toBeGreaterThan(0);
    await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE membresias SET activa = false WHERE usuario_id = $1", [ids.vendA]));
    expect(await como(usuario("vendA", A()), (q) => cuenta(q, "leads"))).toBe(0);
    await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE membresias SET activa = true WHERE usuario_id = $1", [ids.vendA]));
    expect(await como(usuario("vendA", A()), (q) => cuenta(q, "leads"))).toBeGreaterThan(0);
  });
  it("9 · un usuario desactivado pierde el acceso en todas sus agencias", async () => {
    await bd.ejecutar("UPDATE usuarios SET activo = false WHERE id = $1", [ids.vendA]);
    expect(await como(usuario("vendA", A()), (q) => cuenta(q, "leads"))).toBe(0);
    await bd.ejecutar("UPDATE usuarios SET activo = true WHERE id = $1", [ids.vendA]);
  });
  it("una agencia suspendida no tiene acceso (ni el sistema) y la otra sigue igual; al reactivarla vuelve todo", async () => {
    const plat: Contexto = { via: "plataforma", usuarioId: ids.plat };
    await como(plat, (q) => q.filas("SELECT private.cambiar_estado_agencia($1, 'suspendida')", [A()]));
    expect(await como(usuario("ownerA", A()), (q) => cuenta(q, "leads"))).toBe(0);
    expect(await como(sistema(A()), (q) => cuenta(q, "leads"))).toBe(0);
    expect(await como(usuario("ownerB", B()), (q) => cuenta(q, "leads"))).toBeGreaterThan(0);
    await como(plat, (q) => q.filas("SELECT private.cambiar_estado_agencia($1, 'activa')", [A()]));
    expect(await como(usuario("ownerA", A()), (q) => cuenta(q, "leads"))).toBeGreaterThan(0);
  });
  it("solo la plataforma cambia el estado de una agencia", async () => {
    await expect(como(usuario("ownerA", A()), (q) => q.filas("SELECT private.cambiar_estado_agencia($1, 'baja')", [A()]))).rejects.toThrow(/plataforma/i);
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE agencias SET estado = 'baja'"))).rejects.toThrow(/permission denied/i);
  });
  it("la baja es lógica: una agencia no se puede borrar", async () => {
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("DELETE FROM agencias"))).rejects.toThrow(/permission denied/i);
    await expect(bd.ejecutar("DELETE FROM agencias WHERE id = $1", [A()])).rejects.toThrow(/foreign key|violates/i);
  });
  it("el usuario ve sus agencias antes de elegir una (vía identidad), y solo las suyas", async () => {
    const f = await como({ via: "identidad", usuarioId: ids.ownerA }, (q) => q.filas<{ slug: string }>("SELECT slug FROM agencias"));
    expect(f).toEqual([{ slug: "agencia-a" }]);
    expect(await como({ via: "identidad", usuarioId: ids.ownerA }, (q) => cuenta(q, "leads"))).toBe(0);
  });
});

describe("el contexto no se puede falsificar", () => {
  const fijar = (valor: string) => async (q: Consultas) => {
    await q.filas("SELECT set_config('app.ctx', $1, true)", [valor]);
    return cuenta(q, "leads");
  };
  const crudo = <T>(fn: (q: Consultas) => Promise<T>) => bd.transaccion(async (q) => { await q.ejecutar("SET LOCAL ROLE app_crm"); return fn(q); });

  it("10 · sin contexto: cero filas", async () => {
    expect(await crudo((q) => cuenta(q, "leads"))).toBe(0);
  });
  it("10 · contexto sin firma, con basura o con la firma de otro cuerpo: cero filas", async () => {
    const valido = firmarContexto(usuario("vendA", A()), CLAVE);
    const [cuerpo, firma] = valido.split("|");
    expect(await crudo(fijar(`{"v":"usuario","u":"${ids.ownerB}","a":"${B()}","exp":${Date.now() + 60000}}`))).toBe(0);
    expect(await crudo(fijar("basura"))).toBe(0);
    expect(await crudo(fijar(`${cuerpo}|${"0".repeat(64)}`))).toBe(0);
    // La firma de A pegada a un cuerpo que apunta a B.
    const manipulado = cuerpo.replace(A(), B()).replace(ids.vendA, ids.vendB);
    expect(manipulado).not.toBe(cuerpo);
    expect(await crudo(fijar(`${manipulado}|${firma}`))).toBe(0);
    expect(await crudo(fijar(valido))).toBeGreaterThan(0);
  });
  it("10 · firmado con otra clave, o caducado: cero filas", async () => {
    expect(await crudo(fijar(firmarContexto(usuario("ownerA", A()), `${randomUUID()}-${randomUUID()}`)))).toBe(0);
    expect(await crudo(fijar(firmarContexto(usuario("ownerA", A()), CLAVE, { ahora: Date.now() - 120_000, ttlMs: 1000 })))).toBe(0);
  });
  it("10 · tras rotar la clave, la antigua deja de valer cuando se retira", async () => {
    const nueva = `${randomUUID()}-${randomUUID()}`;
    await bd.filas("SELECT private.fijar_clave_ctx($1, false)", [nueva]);
    expect(await crudo(fijar(firmarContexto(usuario("ownerA", A()), nueva)))).toBeGreaterThan(0);
    expect(await crudo(fijar(firmarContexto(usuario("ownerA", A()), CLAVE)))).toBeGreaterThan(0);
    await bd.filas("SELECT private.fijar_clave_ctx($1, true)", [`${nueva}`]);
    expect(await crudo(fijar(firmarContexto(usuario("ownerA", A()), CLAVE)))).toBe(0);
    expect(await crudo(fijar(firmarContexto(usuario("ownerA", A()), nueva)))).toBeGreaterThan(0);
    // Se restablece la clave de los demás tests.
    await bd.filas("SELECT private.fijar_clave_ctx($1, true)", [CLAVE]);
  });
  it("app_crm no puede leer las claves, ni cambiarlas, ni crear objetos, ni tocar la auditoría", async () => {
    await expect(crudo((q) => q.filas("SELECT * FROM private.ctx_claves"))).rejects.toThrow(/permission denied/i);
    await expect(crudo((q) => q.filas("SELECT private.fijar_clave_ctx($1)", ["x".repeat(40)]))).rejects.toThrow(/permission denied|does not exist|function/i);
    await expect(crudo((q) => q.ejecutar("CREATE TABLE public.trampa (id int)"))).rejects.toThrow(/permission denied/i);
    await expect(crudo((q) => q.ejecutar("INSERT INTO auditoria (tabla, accion) VALUES ('x', 'insert')"))).rejects.toThrow(/permission denied/i);
    await expect(crudo((q) => q.ejecutar("INSERT INTO rol_permisos (rol, permiso) VALUES ('vendedor', 'ver_costos')"))).rejects.toThrow(/permission denied/i);
    await expect(crudo((q) => q.ejecutar("INSERT INTO plataforma_admins (usuario_id) VALUES ($1)", [ids.vendA]))).rejects.toThrow(/permission denied/i);
  });
  it("app_crm es un rol sin BYPASSRLS, sin superusuario y no es dueño de ninguna tabla", async () => {
    const [r] = await bd.filas<{ rolbypassrls: boolean; rolsuper: boolean; rolcreaterole: boolean }>("SELECT rolbypassrls, rolsuper, rolcreaterole FROM pg_roles WHERE rolname = 'app_crm'");
    expect(r).toEqual({ rolbypassrls: false, rolsuper: false, rolcreaterole: false });
    const duenos = await bd.filas("SELECT 1 FROM pg_tables WHERE tableowner = 'app_crm'");
    expect(duenos).toHaveLength(0);
  });
  it("LIMITACIÓN DOCUMENTADA: con SET ROLE sobre una conexión privilegiada, RESET ROLE escapa; en producción app_crm debe ser el rol de LOGIN", async () => {
    const quien = await crudo(async (q) => {
      await q.ejecutar("RESET ROLE");
      return (await q.filas<{ current_user: string }>("SELECT current_user"))[0].current_user;
    });
    expect(quien).not.toBe("app_crm");
  });
});

describe("el catálogo de la base garantiza el aislamiento", () => {
  it("toda tabla con agencia_id tiene RLS forzada y al menos una política", async () => {
    const tablas = await bd.filas<{ tabla: string; rls: boolean; forzada: boolean; politicas: number }>(
      `SELECT c.relname tabla, c.relrowsecurity rls, c.relforcerowsecurity forzada,
              (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) politicas
       FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r'
         AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'agencia_id' AND NOT a.attisdropped)`,
    );
    expect(tablas.length).toBeGreaterThanOrEqual(17);
    for (const t of tablas) expect(t, t.tabla).toMatchObject({ rls: true, forzada: true });
    for (const t of tablas.filter((x) => !["agencia_conexiones", "agencias"].includes(x.tabla))) expect(t.politicas, t.tabla).toBeGreaterThanOrEqual(1);
  });
  it("las columnas antiguas costo (vehiculos) y monto (vehiculo_eventos) ya no existen, y su copia no es legible por app_crm", async () => {
    const c = await bd.filas("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'vehiculos' AND column_name = 'costo') OR (table_name = 'vehiculo_eventos' AND column_name = 'monto'))");
    expect(c).toHaveLength(0);
    const [r] = await bd.filas<{ s: boolean }>("SELECT has_table_privilege('app_crm', 'private.respaldo_costos_0011', 'SELECT') s");
    expect(r.s).toBe(false);
  });
  it("las funciones SECURITY DEFINER fijan search_path vacío y no se pueden ejecutar desde PUBLIC", async () => {
    const f = await bd.filas<{ nombre: string; config: string[] | null; publico: boolean }>(
      `SELECT p.proname nombre, p.proconfig config, has_function_privilege('public', p.oid, 'EXECUTE') publico
       FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname IN ('private', 'publico') AND p.prosecdef`,
    );
    expect(f.length).toBeGreaterThan(10);
    for (const x of f) {
      expect(x.config ?? [], x.nombre).toContain("search_path=\"\"");
      expect(x.publico, x.nombre).toBe(false);
    }
  });
});

describe("transacciones concurrentes no mezclan contextos", () => {
  it("11 · 40 transacciones entrelazadas de A y B ven siempre lo suyo, y nada se filtra a la conexión", async () => {
    const trabajos = Array.from({ length: 40 }, (_, i) => {
      const esA = i % 2 === 0;
      return como(usuario(esA ? "ownerA" : "ownerB", esA ? A() : B()), async (q) => {
        await new Promise((r) => setTimeout(r, Math.random() * 5));
        const f = await q.filas<{ agencia_id: string }>("SELECT DISTINCT agencia_id FROM leads");
        return { esA, agencias: f.map((x) => x.agencia_id) };
      });
    });
    for (const r of await Promise.all(trabajos)) expect(r.agencias).toEqual([r.esA ? A() : B()]);
    const resto = await bd.filas<{ ctx: string | null; usuario: string }>("SELECT current_setting('app.ctx', true) ctx, current_user usuario");
    expect(resto[0].usuario).not.toBe("app_crm");
    expect(resto[0].ctx ?? "").toBe("");
  });
  it("11 · una transacción que falla no deja contexto ni rol pegados", async () => {
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("INSERT INTO nada_existe VALUES (1)"))).rejects.toThrow();
    const [r] = await bd.filas<{ ctx: string | null; usuario: string }>("SELECT current_setting('app.ctx', true) ctx, current_user usuario");
    expect(r.usuario).not.toBe("app_crm");
    expect(r.ctx ?? "").toBe("");
  });
});

describe("configuración aislada", () => {
  it("13 · un UPDATE de ajustes sin WHERE solo cambia los de la propia agencia", async () => {
    expect(await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE ajustes SET leads_prueba = true, configuracion = '{\"x\":1}'"))).toBe(1);
    const b = await bd.filas<{ leads_prueba: boolean; configuracion: object }>("SELECT leads_prueba, configuracion FROM ajustes WHERE agencia_id = $1", [B()]);
    expect(b[0]).toEqual({ leads_prueba: false, configuracion: {} });
    await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE ajustes SET leads_prueba = false, configuracion = '{}'"));
  });
});

describe("ajustes: leer es de todos los miembros, escribir exige «configurar» (migración 0009)", () => {
  it("el vendedor puede leer los ajustes de su agencia pero no cambiarlos ni borrarlos", async () => {
    expect(await como(usuario("vendA", A()), (q) => q.filas("SELECT 1 FROM ajustes"))).toHaveLength(1);
    expect(await como(usuario("vendA", A()), (q) => q.ejecutar("UPDATE ajustes SET leads_prueba = true"))).toBe(0);
    expect(await como(usuario("vendA", A()), (q) => q.ejecutar("DELETE FROM ajustes"))).toBe(0);
    await expect(como(usuario("vendA", A()), (q) => q.ejecutar("INSERT INTO ajustes (agencia_id, leads_prueba) VALUES ($1, false)", [A()]))).rejects.toThrow(/row-level security|duplicate key|violates/i);
    expect((await bd.filas<{ leads_prueba: boolean }>("SELECT leads_prueba FROM ajustes WHERE agencia_id = $1", [A()]))[0].leads_prueba).toBe(false);
  });

  it("el asistente (vía sistema) lee los ajustes pero no los escribe", async () => {
    expect(await como(sistema(A()), (q) => q.filas("SELECT 1 FROM ajustes"))).toHaveLength(1);
    expect(await como(sistema(A()), (q) => q.ejecutar("UPDATE ajustes SET leads_prueba = true"))).toBe(0);
  });

  it("el administrador y el propietario sí pueden, y solo en su agencia", async () => {
    expect(await como(usuario("adminA", A()), (q) => q.ejecutar("UPDATE ajustes SET leads_prueba = true"))).toBe(1);
    expect(await como(usuario("adminA", A()), (q) => q.ejecutar("UPDATE ajustes SET leads_prueba = false"))).toBe(1);
    expect(await como(usuario("adminA", A()), (q) => q.ejecutar("UPDATE ajustes SET leads_prueba = true WHERE agencia_id = $1", [B()]))).toBe(0);
  });
});

describe("roles y membresías", () => {
  it("un administrador no puede nombrar propietarios ni elevarse, y un vendedor no gestiona a nadie", async () => {
    const adm = usuario("adminA", A());
    await expect(como(adm, (q) => q.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'propietario')", [A(), ids.nadie]))).rejects.toThrow(/row-level security|violates/i);
    // La fila es visible y editable, pero el rol nuevo no pasa WITH CHECK: la base lo rechaza con error.
    await expect(como(adm, (q) => q.ejecutar("UPDATE membresias SET rol = 'propietario' WHERE usuario_id = $1", [ids.vendA]))).rejects.toThrow(/row-level security/i);
    expect(await como(adm, (q) => q.ejecutar("UPDATE membresias SET rol = 'propietario' WHERE usuario_id = $1", [ids.adminA]))).toBe(0);
    expect(await como(adm, (q) => q.ejecutar("UPDATE membresias SET activa = false WHERE rol = 'propietario'"))).toBe(0);
    await expect(como(usuario("vendA", A()), (q) => q.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'vendedor')", [A(), ids.nadie]))).rejects.toThrow(/row-level security|violates/i);
    expect(await como(usuario("vendA", A()), (q) => q.ejecutar("UPDATE membresias SET rol = 'administrador'"))).toBe(0);
  });
  it("un administrador sí puede dar de alta y de baja vendedores", async () => {
    await como(usuario("adminA", A()), (q) => q.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'vendedor')", [A(), ids.nadie]));
    expect(await como(usuario("adminA", A()), (q) => q.ejecutar("UPDATE membresias SET activa = false WHERE usuario_id = $1", [ids.nadie]))).toBe(1);
    expect(await como(usuario("adminA", A()), (q) => q.ejecutar("DELETE FROM membresias WHERE usuario_id = $1", [ids.nadie]))).toBe(1);
  });
  it("nadie puede dar de alta en la membresía de OTRA agencia", async () => {
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'vendedor')", [B(), ids.nadie]))).rejects.toThrow(/row-level security|violates/i);
    expect(await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE membresias SET activa = false WHERE agencia_id = $1", [B()]))).toBe(0);
  });
  it("nadie puede dejar la agencia sin propietario activo (ni siquiera la base con privilegios)", async () => {
    // Nadie modifica su propia membresía (la política lo excluye: 0 filas).
    expect(await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE membresias SET activa = false WHERE usuario_id = $1", [ids.ownerA]))).toBe(0);
    await expect(bd.ejecutar("UPDATE membresias SET activa = false WHERE usuario_id = $1 AND agencia_id = $2", [ids.ownerA, A()])).rejects.toThrow(/al menos un propietario/);
    await expect(bd.ejecutar("DELETE FROM membresias WHERE usuario_id = $1 AND agencia_id = $2", [ids.ownerA, A()])).rejects.toThrow(/al menos un propietario/);
    await expect(bd.ejecutar("UPDATE membresias SET rol = 'vendedor' WHERE usuario_id = $1 AND agencia_id = $2", [ids.ownerA, A()])).rejects.toThrow(/al menos un propietario/);
  });
  it("con dos propietarios, uno puede salir; el último no", async () => {
    await como(usuario("ownerA", A()), (q) => q.ejecutar("INSERT INTO membresias (agencia_id, usuario_id, rol) VALUES ($1, $2, 'propietario')", [A(), ids.nadie]));
    await bd.ejecutar("UPDATE membresias SET activa = false WHERE usuario_id = $1 AND agencia_id = $2", [ids.ownerA, A()]);
    await expect(bd.ejecutar("UPDATE membresias SET activa = false WHERE usuario_id = $1 AND agencia_id = $2", [ids.nadie, A()])).rejects.toThrow(/al menos un propietario/);
    await bd.ejecutar("UPDATE membresias SET activa = true WHERE usuario_id = $1 AND agencia_id = $2", [ids.ownerA, A()]);
    await bd.ejecutar("DELETE FROM membresias WHERE usuario_id = $1 AND agencia_id = $2", [ids.nadie, A()]);
  });
  it("solo la plataforma crea agencias, y una agencia nueva nace con su propietario", async () => {
    await expect(como(usuario("ownerA", A()), (q) => q.filas("SELECT private.crear_agencia('otra', 'Otra', 'x@x.test')"))).rejects.toThrow(/plataforma/i);
    await expect(como({ via: "identidad", usuarioId: ids.ownerA }, (q) => q.filas("SELECT private.crear_agencia('otra', 'Otra', 'x@x.test')"))).rejects.toThrow(/plataforma/i);
    const prop = await bd.filas("SELECT 1 FROM membresias WHERE agencia_id = $1 AND rol = 'propietario' AND activa", [B()]);
    expect(prop).toHaveLength(1);
  });
});

describe("invitaciones", () => {
  // Las invitaciones se crean con private.invitar (el hash del token no se puede leer ni escribir a mano).
  const fila = async (q: Consultas, token: string, email: string, rol: string) =>
    q.filas("SELECT private.invitar($1, $2, encode(sha256(convert_to($3, 'UTF8')), 'hex'), $4)", [email, rol, token, Date.now() + 86_400_000]);
  it("el administrador invita vendedores, no propietarios; el invitado entra con su token una sola vez", async () => {
    await expect(como(usuario("adminA", A()), (q) => fila(q, "t-prop", "invitado@x.test", "propietario"))).rejects.toThrow(/propietario/i);
    await como(usuario("adminA", A()), (q) => fila(q, "t-1", "invitado@x.test", "vendedor"));
    const ident: Contexto = { via: "identidad", usuarioId: ids.invitado };
    await expect(como({ via: "identidad", usuarioId: ids.nadie }, (q) => q.filas("SELECT private.aceptar_invitacion('t-1')"))).rejects.toThrow(/no válida/i);
    await expect(como(ident, (q) => q.filas("SELECT private.aceptar_invitacion('mal-token')"))).rejects.toThrow(/no válida/i);
    const r = await como(ident, (q) => q.filas<{ aceptar_invitacion: string }>("SELECT private.aceptar_invitacion('t-1')"));
    expect(r[0].aceptar_invitacion).toBe(A());
    expect(await como(usuario("invitado", A()), (q) => cuenta(q, "leads"))).toBeGreaterThan(0);
    await expect(como(ident, (q) => q.filas("SELECT private.aceptar_invitacion('t-1')"))).rejects.toThrow(/no válida/i);
  });
  it("una invitación caducada no sirve", async () => {
    // Ya vencida: se crea con la conexión del dueño (invitar() no emite invitaciones vencidas).
    await bd.ejecutar(
      "INSERT INTO invitaciones (agencia_id, email, rol, token_hash, creada_en, expira_en) VALUES ($1, 'invitado@x.test', 'vendedor', private.sha256_hex('t-vieja'), $2, $3)",
      [A(), Date.now() - 5000, Date.now() - 1000],
    );
    await expect(como({ via: "identidad", usuarioId: ids.invitado }, (q) => q.filas("SELECT private.aceptar_invitacion('t-vieja')"))).rejects.toThrow(/no válida/i);
  });
  it("las invitaciones de A no se ven desde B", async () => {
    expect(await como(usuario("ownerB", B()), (q) => cuenta(q, "invitaciones"))).toBe(0);
  });
});

describe("WhatsApp: cada número pertenece a una sola agencia verificada", () => {
  const resolver = (numero: string) => como({ via: "resolucion" }, async (q) => (await q.filas<{ r: string | null }>("SELECT private.resolver_agencia_por_numero($1) r", [numero]))[0].r);
  it("un número solo enruta cuando la plataforma lo verifica, y ninguna otra agencia puede reclamarlo", async () => {
    await como(usuario("ownerA", A()), (q) => q.filas("SELECT private.vincular_numero_whatsapp('PN-1')"));
    expect(await resolver("PN-1")).toBeNull();
    await expect(como(usuario("ownerB", B()), (q) => q.filas("SELECT private.vincular_numero_whatsapp('PN-1')"))).rejects.toThrow(/No se pudo vincular/);
    await expect(como(usuario("vendA", A()), (q) => q.filas("SELECT private.vincular_numero_whatsapp('PN-2')"))).rejects.toThrow(/Sin permiso/);
    await expect(como(usuario("ownerA", A()), (q) => q.filas("SELECT private.confirmar_numero_whatsapp($1, 'PN-1')", [A()]))).rejects.toThrow(/plataforma/i);
    await como({ via: "plataforma", usuarioId: ids.plat }, (q) => q.filas("SELECT private.confirmar_numero_whatsapp($1, 'PN-1')", [A()]));
    expect(await resolver("PN-1")).toBe(A());
    expect(await resolver("PN-desconocido")).toBeNull();
    // Solo se resuelve con el contexto de resolución.
    expect(await como(sistema(A()), async (q) => (await q.filas<{ r: string | null }>("SELECT private.resolver_agencia_por_numero('PN-1') r"))[0].r)).toBeNull();
  });
  it("un número verificado de una agencia suspendida no enruta", async () => {
    const plat: Contexto = { via: "plataforma", usuarioId: ids.plat };
    await como(plat, (q) => q.filas("SELECT private.cambiar_estado_agencia($1, 'suspendida')", [A()]));
    expect(await resolver("PN-1")).toBeNull();
    await como(plat, (q) => q.filas("SELECT private.cambiar_estado_agencia($1, 'activa')", [A()]));
  });
  it("el mismo wamid puede existir en las dos agencias (el webhook de A no pisa al de B)", async () => {
    await como(sistema(A()), (q) => q.ejecutar("INSERT INTO mensajes_procesados (agencia_id, wamid) VALUES ($1, 'wamid-1')", [A()]));
    await como(sistema(B()), (q) => q.ejecutar("INSERT INTO mensajes_procesados (agencia_id, wamid) VALUES ($1, 'wamid-1')", [B()]));
    await expect(como(sistema(A()), (q) => q.ejecutar("INSERT INTO mensajes_procesados (agencia_id, wamid) VALUES ($1, 'wamid-1')", [A()]))).rejects.toThrow(/duplicate|unique/i);
    await expect(como(sistema(A()), (q) => q.ejecutar("INSERT INTO mensajes_procesados (agencia_id, wamid) VALUES ($1, 'wamid-2')", [B()]))).rejects.toThrow(/row-level security|violates/i);
  });
});

describe("consultas públicas", () => {
  it("15 · el catálogo solo expone autos disponibles y columnas publicables", async () => {
    const f = await como({ via: "resolucion" }, (q) => q.filas<Record<string, unknown>>("SELECT * FROM publico.catalogo('agencia-a')"));
    expect(f.map((x) => x.id)).toEqual(["v1"]);
    const columnas = Object.keys(f[0]);
    for (const privada of ["patente", "chasis", "motor", "costo", "notas", "agencia_id"]) expect(columnas).not.toContain(privada);
  });
  it("15 · se puede llamar sin contexto y no devuelve datos de otra agencia", async () => {
    const f = await bd.transaccion(async (q) => {
      await q.ejecutar("SET LOCAL ROLE app_crm");
      return q.filas<{ id: string }>("SELECT id FROM publico.catalogo('agencia-b')");
    });
    expect(f.map((x) => x.id).sort()).toEqual(["solo-de-b", "v1"]);
  });
  it("15 · sin contexto, las tablas privadas están vacías y las funciones privadas no devuelven nada", async () => {
    const r = await bd.transaccion(async (q) => {
      await q.ejecutar("SET LOCAL ROLE app_crm");
      return { leads: await cuenta(q, "leads"), veh: await cuenta(q, "vehiculos"), ag: await cuenta(q, "agencias") };
    });
    expect(r).toEqual({ leads: 0, veh: 0, ag: 0 });
  });
  it("15 · una agencia suspendida desaparece del catálogo público", async () => {
    const plat: Contexto = { via: "plataforma", usuarioId: ids.plat };
    await como(plat, (q) => q.filas("SELECT private.cambiar_estado_agencia($1, 'suspendida')", [B()]));
    expect(await bd.transaccion(async (q) => { await q.ejecutar("SET LOCAL ROLE app_crm"); return q.filas("SELECT 1 FROM publico.catalogo('agencia-b')"); })).toHaveLength(0);
    await como(plat, (q) => q.filas("SELECT private.cambiar_estado_agencia($1, 'activa')", [B()]));
  });
  it("15 · las fotos públicas solo salen de autos disponibles de esa agencia", async () => {
    await como(usuario("ownerA", A()), async (q) => {
      await q.ejecutar("INSERT INTO vehiculo_fotos (agencia_id, id, vehiculo_id, mime, datos, ts) VALUES ($1, 'foto-v1', 'v1', 'image/png', 'aaa', 1)", [A()]);
      await q.ejecutar("INSERT INTO vehiculo_fotos (agencia_id, id, vehiculo_id, mime, datos, ts) VALUES ($1, 'foto-res', 'v-reservado', 'image/png', 'bbb', 1)", [A()]);
    });
    const pedir = (slug: string, foto: string) => como({ via: "resolucion" }, (q) => q.filas("SELECT * FROM publico.foto($1, $2)", [slug, foto]));
    expect(await pedir("agencia-a", "foto-v1")).toHaveLength(1);
    expect(await pedir("agencia-a", "foto-res")).toHaveLength(0);
    expect(await pedir("agencia-b", "foto-v1")).toHaveLength(0);
  });
});

describe("auditoría", () => {
  it("registra cambios de costos y membresías con lista blanca, visible solo con permiso", async () => {
    await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE vehiculo_costos SET costo = 150 WHERE vehiculo_id = 'v1'"));
    const dueno = await como(usuario("ownerA", A()), (q) => q.filas<{ tabla: string; antes: { costo: number }; despues: { costo: number }; usuario_id: string; via: string }>("SELECT tabla, antes, despues, usuario_id, via FROM auditoria WHERE tabla = 'vehiculo_costos' AND accion = 'update'"));
    expect(dueno).toHaveLength(1);
    expect(dueno[0].antes.costo).toBe(100);
    expect(dueno[0].despues.costo).toBe(150);
    expect(dueno[0].usuario_id).toBe(ids.ownerA);
    expect(dueno[0].via).toBe("usuario");
    await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE vehiculo_costos SET costo = 100 WHERE vehiculo_id = 'v1'"));
    // Un vendedor no ve la auditoría; un administrador la ve pero sin costos.
    expect(await como(usuario("vendA", A()), (q) => cuenta(q, "auditoria"))).toBe(0);
    expect(await como(usuario("adminA", A()), (q) => q.filas("SELECT 1 FROM auditoria WHERE tabla = 'vehiculo_costos'"))).toHaveLength(0);
    expect(await como(usuario("ownerA", A()), (q) => q.filas("SELECT 1 FROM auditoria WHERE agencia_id = $1", [B()]))).toHaveLength(0);
  });
  it("no guarda columnas fuera de la lista blanca (patente, notas, datos de leads, mensajes, fotos)", async () => {
    await como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE vehiculos SET patente = 'ZZ999ZZ', notas = 'secreto', precio = 5 WHERE id = 'v1'"));
    const filas = await bd.filas<{ tabla: string; antes: object | null; despues: object | null }>("SELECT tabla, antes, despues FROM auditoria");
    const texto = JSON.stringify(filas);
    for (const prohibido of ["ZZ999ZZ", "AB123CD", "secreto", "nota de", "Ana (A)", "hola"]) expect(texto).not.toContain(prohibido);
    expect(filas.some((f) => f.tabla === "leads" || f.tabla === "mensajes" || f.tabla === "notas" || f.tabla === "vehiculo_fotos")).toBe(false);
  });
  it("las filas de auditoría no se pueden falsificar, editar ni borrar desde app_crm", async () => {
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("UPDATE auditoria SET accion = 'insert'"))).rejects.toThrow(/permission denied/i);
    await expect(como(usuario("ownerA", A()), (q) => q.ejecutar("DELETE FROM auditoria"))).rejects.toThrow(/permission denied/i);
  });
});

describe("sanidad de la propia suite (mutación)", () => {
  it("si se desactiva la RLS de una tabla, la comprobación de lectura cruzada SÍ lo detecta", async () => {
    const otra = await conectar();
    try {
      await migrar(otra);
      await otra.filas("SELECT private.fijar_clave_ctx($1)", [CLAVE]);
      const dosAgencias = (await otra.filas<{ id: string }>("INSERT INTO agencias (slug, nombre) VALUES ('m-a', 'MA'), ('m-b', 'MB') RETURNING id")).map((f) => f.id);
      for (const ag of dosAgencias) {
        await otra.ejecutar(
          `INSERT INTO leads (agencia_id, id, telefono, perfil_id, perfil_nombre, nombre, origen, estado, datos, huecos_ofrecidos, creado_en, actualizado_en, cambio_estado_en)
           VALUES ($1, 'l', '1', 'p', 'P', 'n', 'whatsapp', 'nuevo', '{}', '[]', 1, 1, 1)`,
          [ag],
        );
      }
      const leerComoSistema = () =>
        conContexto(otra, { via: "sistema", agenciaId: dosAgencias[0] }, (q) => q.filas<{ agencia_id: string }>("SELECT agencia_id FROM leads"), CLAVE);
      expect(await leerComoSistema()).toHaveLength(1);
      await otra.ejecutar("ALTER TABLE leads DISABLE ROW LEVEL SECURITY");
      expect(await leerComoSistema()).toHaveLength(2);
    } finally {
      await otra.cerrar();
    }
  });
});
