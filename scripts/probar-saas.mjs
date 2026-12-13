// Pruebas HTTP del modo SaaS contra la demo local (node scripts/demo-saas.mjs en marcha). Comprueban en el SERVIDOR,
// sin pasar por la interfaz: aislamiento entre agencias, permisos por rol, cierre de sesión y cabeceras de seguridad.
// Uso: node scripts/probar-saas.mjs [http://127.0.0.1:8300]

const base = process.argv[2] ?? "http://127.0.0.1:8300";
const clave = process.env.DEMO_CLAVE;
if (!clave) { console.error("Falta DEMO_CLAVE: arrancá la demo con DEMO_CLAVE=... node scripts/demo-saas.mjs y usá el mismo valor acá."); process.exit(2); }
const J = { "content-type": "application/json", origin: base };
let ok = 0, mal = 0;
const caso = (nombre, cond, extra = "") => { (cond ? ok++ : mal++); console.log(`${cond ? "OK   " : "FALLA"} ${nombre}${cond ? "" : " " + extra}`); };

async function entrar(email) {
  const r = await fetch(`${base}/api/auth/entrar`, { method: "POST", headers: J, body: JSON.stringify({ email, clave }) });
  const c = (r.headers.get("set-cookie") || "").split(";")[0];
  return { status: r.status, cookie: c, h: { ...J, cookie: c } };
}
const get = (s, ruta) => fetch(base + ruta, { headers: { cookie: s.cookie }, redirect: "manual" });
const post = (s, ruta, cuerpo) => fetch(base + ruta, { method: "POST", headers: s.h, body: JSON.stringify(cuerpo) });
const vehiculos = async (s) => { const r = await get(s, "/api/vehiculos"); const d = await r.json().catch(() => null); return { status: r.status, lista: Array.isArray(d) ? d : d?.vehiculos ?? [] }; };

const demoAutos = await entrar("dueno@demo.test");
const sur = await entrar("sur@demo.test");
const vend = await entrar("vendedor@demo.test");
const admin = await entrar("admin@demo.test");
const vsur = await entrar("vendedor-sur@demo.test");
const plat = await entrar("plataforma@demo.test");
caso("entran los usuarios de la demo", [demoAutos, sur, vend, admin, vsur, plat].every((s) => s.status === 200 && s.cookie), JSON.stringify([demoAutos, sur, vend, admin, vsur, plat].map((s) => s.status)));

// 1 · Aislamiento entre agencias
const vA = await vehiculos(demoAutos), vS = await vehiculos(sur);
caso("Demo Autos ve sus 10 vehículos", vA.lista.length === 10, String(vA.lista.length));
caso("Sur Automotores ve sus 4 vehículos", vS.lista.length === 4, String(vS.lista.length));
caso("ninguna lista contiene vehículos de la otra", !vA.lista.some((v) => /^DS/.test(v.patente ?? "")) && !vS.lista.some((v) => /^DM/.test(v.patente ?? "")));
const ajeno = vA.lista[0];
const intentos = [
  ["editar", { accion: "editar", id: ajeno.id, precio: 1 }],
  ["cambiar estado de", { accion: "estado", id: ajeno.id, estado: "vendido" }],
  ["agregar evento a", { accion: "evento", id: ajeno.id, tipo: "otro", titulo: "intruso" }],
  ["borrar", { accion: "borrar", id: ajeno.id }],
];
for (const [nombre, cuerpo] of intentos) {
  const r = await post(sur, "/api/vehiculos", cuerpo);
  const d = await r.json().catch(() => ({}));
  caso(`Sur no puede ${nombre} un vehículo de Demo Autos`, r.status >= 400 || d.ok === false, `${r.status} ${JSON.stringify(d)}`);
}
const despues = (await vehiculos(demoAutos)).lista.find((v) => v.id === ajeno.id);
caso("el vehículo de Demo Autos quedó intacto (existe, mismo precio y estado)", !!despues && despues.precio === ajeno.precio && despues.estado === ajeno.estado);
const fotoId = ajeno.fotos?.[0];
if (fotoId) {
  const r = await get(sur, `/api/vehiculos/foto/${fotoId}`);
  caso("Sur no puede leer una foto de Demo Autos", r.status >= 400, String(r.status));
  const r2 = await get(demoAutos, `/api/vehiculos/foto/${fotoId}`);
  caso("Demo Autos sí lee su foto", r2.status === 200, String(r2.status));
}
const clientes = async (s) => Object.values((await (await get(s, "/api/leads")).json().catch(() => ({}))).leads ?? {});
const cS = await clientes(sur), cA = await clientes(demoAutos);
caso("cada agencia tiene sus propios clientes de ejemplo", cS.length > 0 && cA.length > 0, `sur=${cS.length} demoAutos=${cA.length}`);
caso("los clientes de Sur son todos de Sur y los de Demo Autos todos de Demo Autos", cS.every((l) => l.perfilNombre === "Sur Automotores (demo)") && cA.every((l) => l.perfilNombre === "Demo Autos"), JSON.stringify([...new Set([...cS, ...cA].map((l) => l.perfilNombre))]));
const ajenoLead = cA[0];
// Los clientes de ejemplo comparten ids entre agencias: el mismo id en Sur es OTRO cliente (el suyo). La nota debe caer en el de Sur y nunca en el de Demo Autos.
await post(sur, "/api/notas", { leadId: ajenoLead?.id, texto: "nota-intrusa-de-sur" });
caso("una nota escrita desde Sur nunca aparece en los clientes de Demo Autos", !JSON.stringify(await clientes(demoAutos)).includes("nota-intrusa-de-sur"));

const nombreDe = async (s) => (await (await get(s, "/api/configuracion")).json().catch(() => ({}))).activa?.negocio?.nombre;
caso("cada agencia muestra su propio nombre", (await nombreDe(demoAutos)) === "Demo Autos" && (await nombreDe(sur)) === "Sur Automotores (demo)", JSON.stringify([await nombreDe(demoAutos), await nombreDe(sur)]));

// 2 · Roles
const st = async (s, ruta) => (await get(s, ruta)).status;
caso("el vendedor no puede ver el equipo (403)", (await st(vend, "/api/equipo")) === 403);
caso("el vendedor no entra a la plataforma (403)", (await st(vend, "/api/plataforma")) === 403);
caso("el dueño de agencia no entra a la plataforma (403)", (await st(demoAutos, "/api/plataforma")) === 403);
caso("el administrador de agencia no entra a la plataforma (403)", (await st(admin, "/api/plataforma")) === 403);
caso("la administración de plataforma sí entra (200)", (await st(plat, "/api/plataforma")) === 200);
caso("el dueño sí ve el equipo (200)", (await st(demoAutos, "/api/equipo")) === 200);
const invitar = await post(vend, "/api/equipo", { accion: "invitar", email: "x@demo.test", rol: "vendedor" });
caso("el vendedor no puede invitar usuarios", invitar.status === 403 || invitar.status === 405 || invitar.status === 400, String(invitar.status));
const costoVend = (await vehiculos(vend)).lista[0];
const costoDueno = (await vehiculos(demoAutos)).lista[0];
caso("el costo de compra lo ve el dueño pero no el vendedor", typeof costoDueno.costo === "number" && costoVend.costo == null, JSON.stringify({ vendedor: costoVend.costo, dueno: costoDueno.costo }));
caso("los gastos de preparación no llegan al vendedor", (costoVend.gastos ?? []).length === 0 || costoVend.gastos == null, JSON.stringify(costoVend.gastos)?.slice(0, 80));

// 3 · Sin sesión, CSRF y cierre de sesión
const anonimo = await fetch(`${base}/api/vehiculos`, { redirect: "manual" });
caso("sin sesión la API responde 401", anonimo.status === 401, String(anonimo.status));
const csrf = await fetch(`${base}/api/vehiculos`, { method: "POST", headers: { ...demoAutos.h, origin: "http://evil.test" }, body: JSON.stringify({ accion: "borrar", id: ajeno.id }) });
caso("un POST con Origin ajeno se rechaza", csrf.status === 403, String(csrf.status));
const otra = await entrar("vendedor@demo.test");
caso("la sesión vale antes de cerrar", (await st(otra, "/api/yo")) === 200);
await post(otra, "/api/auth/salir", {});
caso("tras cerrar sesión la cookie vieja ya no sirve (401)", (await st(otra, "/api/yo")) === 401);
caso("y se puede volver a entrar", (await entrar("vendedor@demo.test")).status === 200);

// 4 · Cabeceras
const h = (await fetch(`${base}/`)).headers;
caso("cabeceras de seguridad presentes", h.get("x-content-type-options") === "nosniff" && h.get("x-frame-options") === "DENY" && !!h.get("referrer-policy") && !!h.get("content-security-policy"));
caso("no se anuncia X-Powered-By", !h.get("x-powered-by"));

console.log(`\n${ok} correctas, ${mal} con fallo`);
process.exit(mal ? 1 : 0);
