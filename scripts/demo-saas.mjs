// Arranca la demostración del modo SaaS con datos de prueba EN MEMORIA (se pierden al parar). No toca datos/ ni Supabase.
//   node scripts/demo-saas.mjs            next dev en http://127.0.0.1:8300
//   node scripts/demo-saas.mjs produccion  next start (hace falta `pnpm exec next build` antes)
// Los usuarios de prueba están en lib/demo-saas.ts; la contraseña se muestra al arrancar.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

// Cuenta propia opcional: .pruebas-tmp/demo-admin.env (ignorado por Git) con DEMO_ADMIN_EMAIL y DEMO_ADMIN_CLAVE.
const propias = {};
const archivoAdmin = ".pruebas-tmp/demo-admin.env";
if (existsSync(archivoAdmin)) {
  for (const l of readFileSync(archivoAdmin, "utf8").split(/\r?\n/)) {
    const m = /^(DEMO_ADMIN_[A-Z]+)=(.*)$/.exec(l);
    if (m) propias[m[1]] = m[2];
  }
}

// Contraseña de las cuentas de demostración: DEMO_CLAVE o una al azar por arranque (se muestra en la consola).
const claveDemo = process.env.DEMO_CLAVE || `demo-${randomBytes(10).toString("hex")}`;
const puerto = process.env.PUERTO_DEMO || "8300";
const modo = process.argv[2] === "produccion" ? "start" : "dev";
const env = {
  ...process.env,
  ...propias,
  BD_LOCAL: "memoria",
  AUTH_MODO: "saas",
  AUTH_PROVEEDOR: "local",
  SAAS_DEMO: "1",
  AUTH_MOSTRAR_ENLACES: "1",
  AUTH_COOKIE_INSEGURA: "1",
  SESION_SECRETO: randomBytes(24).toString("hex"),
  CTX_SECRETO: randomBytes(24).toString("hex"),
  DEMO_CLAVE: claveDemo,
};
delete env.SUPABASE_DB_URL;
console.log(`FINDCAR (demostración SaaS) en http://127.0.0.1:${puerto} (datos en memoria).  Usuarios: dueno@demo.test, vendedor@demo.test (y sur@demo.test, de otra agencia)`);
console.log(`Contraseña de TODAS las cuentas de la demo (solo vale en esta ejecución): ${claveDemo}`);
const hijo = spawn(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["exec", "next", modo, "-p", puerto, "-H", "127.0.0.1"], { env, stdio: "inherit", shell: process.platform === "win32" });
hijo.on("exit", (c) => process.exit(c ?? 0));

// Cuando el servidor responde, la agencia de la demo se configura como agencia de autos (negocios/agencia-autos.json,
// con su nombre) usando la propia API y la sesión de su propietario de demostración: nada se escribe en la base a mano.
async function configurarAgenciaDemo() {
  const base = `http://127.0.0.1:${puerto}`;
  for (let i = 0; i < 90; i++) {
    try { if ((await fetch(`${base}/entrar`)).ok) break; } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  const clave = claveDemo;
  const cabeceras = { "content-type": "application/json", origin: base };
  const entrada = await fetch(`${base}/api/auth/entrar`, { method: "POST", headers: cabeceras, body: JSON.stringify({ email: "dueno@demo.test", clave }) });
  const cookie = (entrada.headers.get("set-cookie") || "").split(";")[0];
  if (!entrada.ok || !cookie) return console.log("Demo: no se pudo configurar la agencia (login)");
  const archivo = JSON.parse(readFileSync("negocios/agencia-autos.json", "utf8"));
  const nuevo = { nombre: "Demo Autos", base: archivo.base, sustituir: true, configuracion: archivo.configuracion, instrucciones: archivo.instrucciones };
  const r = await fetch(`${base}/api/configuracion/sector`, { method: "POST", headers: { ...cabeceras, cookie }, body: JSON.stringify({ destino: { nuevo }, ejemplos: "sustituir" }) });
  console.log(r.ok ? "Demo: agencia Demo Autos configurada como agencia de autos" : `Demo: la configuración falló (${r.status})`);
  await cargarVehiculosDemo(base, { ...cabeceras, cookie });
  await asignarDemo(base, { ...cabeceras, cookie });
  // Segunda agencia de la demo: otro equipo y otros datos, para ver que una agencia no ve la otra.
  const entradaSur = await fetch(`${base}/api/auth/entrar`, { method: "POST", headers: cabeceras, body: JSON.stringify({ email: "sur@demo.test", clave }) });
  const cookieSur = (entradaSur.headers.get("set-cookie") || "").split(";")[0];
  if (entradaSur.ok && cookieSur) {
    const h = { ...cabeceras, cookie: cookieSur };
    // El nombre de la agencia se guarda en SU configuración (por la API, igual que desde Ajustes). Sin esto, el panel
    // mostraría el nombre del perfil global del asistente (agente.md), que hoy es de toda la instalación: ver AUDITORIA-ESTADO.
    const conf = await (await fetch(`${base}/api/configuracion`, { headers: h })).json().catch(() => null);
    const perfilId = conf?.activa?.perfil?.id;
    if (perfilId) await fetch(`${base}/api/configuracion`, { method: "POST", headers: h, body: JSON.stringify({ perfilId, cambios: { negocio: { nombre: "Sur Automotores (demo)" } } }) });
    await cargarVehiculosDemo(base, h, VEHICULOS_DEMO_SUR, "DS");
  }
}

const VEHICULOS_DEMO_SUR = [
  ["Honda", "HR-V", "EX 1.8", 2020, 48000, "Gris", 27800000, "disponible"],
  ["Nissan", "Frontier", "LE 4x4", 2019, 91000, "Blanco", 30500000, "disponible"],
  ["Suzuki", "Vitara", "GLX 1.4T", 2022, 22000, "Rojo", 26900000, "reservado"],
  ["Jeep", "Renegade", "Sport 1.8", 2018, 83000, "Negro", 19400000, "vendido"],
];

// Vehículos FICTICIOS (patentes inventadas, sin fotos): marcados como demostración en las notas.
const VEHICULOS_DEMO = [
  ["Toyota", "Hilux", "SRV 4x4 2.8 TDI", 2021, 62000, "Blanco", 38500000, "disponible"],
  ["Volkswagen", "Amarok", "V6 Highline", 2019, 98000, "Gris", 36900000, "disponible"],
  ["Ford", "Ranger", "XLT 3.2 4x4", 2020, 74000, "Negro", 34200000, "reservado"],
  ["Peugeot", "208", "Allure 1.6", 2022, 31000, "Rojo", 19800000, "disponible"],
  ["Fiat", "Cronos", "Drive 1.3", 2023, 18000, "Gris", 17600000, "disponible"],
  ["Chevrolet", "Cruze", "LTZ 1.4 Turbo", 2018, 87000, "Azul", 18900000, "vendido"],
  ["Renault", "Kangoo", "Confort 1.6", 2017, 112000, "Blanco", 12400000, "disponible"],
  ["Volkswagen", "Polo", "Highline 1.6", 2021, 45000, "Plata", 21500000, "reservado"],
  ["Toyota", "Corolla", "XEi 2.0", 2020, 52000, "Negro", 24800000, "disponible"],
  ["Citroën", "C3", "Feel 1.2", 2022, 27000, "Blanco", 16300000, "vendido"],
];

const FOTOS_DEMO = ["hilux", "amarok", "ranger", "208", "cronos", "cruze", "kangoo", "polo", "corolla", "c3"];

const dia = (atras) => new Date(Date.now() - atras * 86_400_000).toISOString().slice(0, 10);
const post = (base, cabeceras, cuerpo) => fetch(`${base}/api/vehiculos`, { method: "POST", headers: cabeceras, body: JSON.stringify(cuerpo) });

// Casos de demo por posición en VEHICULOS_DEMO (los demás: propio, costo 82 % de la lista).
//  3 Peugeot 208: recibido en permuta · 4 Fiat Cronos: con inversor (40 %) · 6 Renault Kangoo: en consignación (6 %, costo 0: es del dueño)
//  5 Cruze: vendido propio con ganancia (cobrado 95 % de la lista) · 9 C3: vendido con PÉRDIDA (costo 90 %, cobrado 84 %).
const ORIGENES_DEMO = {
  3: { propiedad: "permuta", costo: 0.78 },
  4: { propiedad: "inversor", inversorPct: 40 },
  5: { vendidoA: 0.95, comision: 150000 },
  6: { propiedad: "consignacion", consignacionPct: 6, costo: 0 },
  9: { costo: 0.9, vendidoA: 0.84, comision: 100000 },
};

// Ingreso, costo de compra, gastos de preparación, documentación y, si se vendió, la venta: lo que se ve en la ficha y en las cuentas.
async function historiaDemo(base, cabeceras, { id, i, km, precio, estado, conOrigenes }) {
  const ingreso = 25 + i * 8;
  // Origen económico y venta real: dan casos distintos para mostrar la rentabilidad (la lista NO es lo que se cobró).
  const origen = (conOrigenes && ORIGENES_DEMO[i]) || {};
  const costo = Math.round(precio * (origen.costo ?? 0.82));
  const venta = estado === "vendido" && origen.vendidoA ? { precioVentaReal: Math.round(precio * origen.vendidoA), comisionVendedor: origen.comision ?? 0 } : {};
  await post(base, cabeceras, { accion: "editar", id, costo, ingreso: dia(ingreso), propiedad: origen.propiedad ?? "propio", ...(origen.inversorPct ? { participacionInversorPct: origen.inversorPct } : {}), ...(origen.consignacionPct ? { comisionConsignacionPct: origen.consignacionPct } : {}), ...venta });
  await post(base, cabeceras, { accion: "evento", id, tipo: "ingreso", titulo: "Ingreso al stock (permuta)", fecha: dia(ingreso), km });
  await post(base, cabeceras, i % 2 === 0
    ? { accion: "evento", id, tipo: "service", titulo: "Service completo y cambio de aceite", fecha: dia(ingreso - 3), km, monto: 185000 + i * 12000 }
    : { accion: "evento", id, tipo: "reparacion", titulo: "Cambio de pastillas y discos de freno", fecha: dia(ingreso - 4), km, monto: 260000 + i * 9000 });
  await post(base, cabeceras, { accion: "evento", id, tipo: "documentacion", titulo: "Informe de dominio y verificación policial al día", fecha: dia(ingreso - 5) });
  if (estado === "vendido") await post(base, cabeceras, { accion: "evento", id, tipo: "venta", titulo: "Venta concretada", fecha: dia(Math.max(2, ingreso - 20)) });
}

async function cargarVehiculosDemo(base, cabeceras, lista = VEHICULOS_DEMO, prefijo = "DM") {
  let n = 0;
  for (const [i, [marca, modelo, version, anio, km, color, precio, estado]] of lista.entries()) {
    const c = await fetch(`${base}/api/vehiculos`, { method: "POST", headers: cabeceras, body: JSON.stringify({
      accion: "crear", marca, modelo, version, anio, km, color, precio, moneda: "ARS", patente: `${prefijo}${String(i + 1).padStart(3, "0")}AA`,
      notas: "VEHÍCULO DE DEMOSTRACIÓN (datos ficticios)",
    }) });
    const d = await c.json().catch(() => ({}));
    if (!c.ok || !d.id) continue;
    n++;
    // Foto de demostración (Wikimedia Commons, licencia libre) si está en public/demo-fotos/.
    const archivoFoto = prefijo === "DM" ? `public/demo-fotos/${FOTOS_DEMO[i]}.jpg` : "";
    if (archivoFoto && existsSync(archivoFoto)) {
      const dataUrl = `data:image/jpeg;base64,${readFileSync(archivoFoto).toString("base64")}`;
      await fetch(`${base}/api/vehiculos`, { method: "POST", headers: cabeceras, body: JSON.stringify({ accion: "foto", id: d.id, dataUrl }) });
    }
    await historiaDemo(base, cabeceras, { id: d.id, i, km, precio, estado, conOrigenes: prefijo === "DM" });
    if (estado !== "disponible") await fetch(`${base}/api/vehiculos`, { method: "POST", headers: cabeceras, body: JSON.stringify({ accion: "estado", id: d.id, estado }) });
  }
  console.log(`Demo: ${n} vehículos de demostración cargados`);
}
configurarAgenciaDemo().catch((e) => console.log("Demo: configuración omitida:", e.message));

// Quién vende y quién lleva a cada cliente: la rentabilidad por vendedor y «Lo lleva» necesitan al menos dos personas.
async function asignarDemo(base, h) {
  try {
    const eq = (await (await fetch(base + "/api/responsables", { headers: h })).json()).equipo ?? [];
    const dueno = eq.find((e) => e.rol === "propietario"), vend = eq.find((e) => e.rol === "vendedor");
    if (!dueno || !vend) return;
    const vs = (await (await fetch(base + "/api/vehiculos", { headers: h })).json()).vehiculos ?? [];
    const vendidos = vs.filter((v) => v.estado === "vendido");
    for (const [i, v] of vendidos.entries()) await post(base, h, { accion: "editar", id: v.id, vendedorId: (i % 2 === 0 ? vend : dueno).usuarioId });
    const leads = Object.values((await (await fetch(base + "/api/leads", { headers: h })).json()).leads ?? {}).slice(0, 4);
    for (const [i, l] of leads.entries()) await fetch(base + "/api/responsables", { method: "POST", headers: h, body: JSON.stringify({ leadId: l.id, usuarioId: (i % 2 === 0 ? vend : dueno).usuarioId }) });
    // Documentación: uno completo, uno con trámites pedidos, uno con observaciones y el resto sin iniciar (ver lib/documentacion.ts).
    const disp = vs.filter((v) => v.estado !== "vendido");
    const legales = ["titulo", "cedula", "informe_dominio", "verificacion_policial", "libre_deuda", "vtv", "formulario_08"];
    const doc = (v, tipo, c) => fetch(base + "/api/documentacion", { method: "POST", headers: h, body: JSON.stringify({ vehiculoId: v.id, tipo, ...c }) });
    if (disp[0]) for (const t of legales) await doc(disp[0], t, { estado: t === "vtv" ? "no_aplica" : "recibido", responsableId: dueno.usuarioId, ...(t === "informe_dominio" ? { proveedor: "Registro oficial", resultado: "Sin prendas ni embargos", costo: 12000 } : {}) });
    if (disp[1]) { await doc(disp[1], "informe_dominio", { estado: "solicitado", proveedor: "Gestor", responsableId: vend.usuarioId }); await doc(disp[1], "titulo", { estado: "recibido" }); }
    if (disp[2]) await doc(disp[2], "informe_dominio", { estado: "observado", resultado: "Figura una prenda: pedir el levantamiento", responsableId: dueno.usuarioId });
    console.log("Demo: vendedores y responsables cargados");
  } catch (e) { console.log("Demo: asignación omitida:", e.message); }
}
