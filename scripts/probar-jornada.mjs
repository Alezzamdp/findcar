// Una jornada de agenciero contra la demo en marcha (HTTP real, sin atajos): alta de auto, gastos, ficha, cliente, seguimiento,
// venta, documentación, informes, permisos del vendedor y aislamiento entre agencias. Imprime lo que pasó de verdad.
// Uso: DEMO_ABIERTA=1 DEMO_CLAVE=<clave> PUERTO_DEMO=8340 node scripts/demo-saas.mjs produccion   y después
//      DEMO_CLAVE=<clave> node scripts/probar-jornada.mjs http://127.0.0.1:8340
// Solo apunta a una demo: antes comprueba que /api/estado diga pruebas: true.
const base = process.argv[2] ?? "http://127.0.0.1:8340";
const clave = process.env.DEMO_CLAVE;
const cab = { "content-type": "application/json", origin: base };
const resultados = [];
const ok = (nombre, cumple, detalle = "") => { resultados.push({ nombre, ok: !!cumple, detalle }); console.log(`${cumple ? "OK   " : "FALLA"} ${nombre}${detalle ? " — " + detalle : ""}`); };

async function sesion(email) {
  if (email === "dueno") {
    const r = await fetch(base + "/demo", { redirect: "manual" });
    return (r.headers.get("set-cookie") || "").split(";")[0];
  }
  const r = await fetch(base + "/api/auth/entrar", { method: "POST", headers: cab, body: JSON.stringify({ email: `${email}@demo.test`, clave }) });
  return (r.headers.get("set-cookie") || "").split(";")[0];
}
const api = (cookie) => async (ruta, cuerpo) => {
  const r = await fetch(base + ruta, cuerpo === undefined ? { headers: { cookie } } : { method: "POST", headers: { ...cab, cookie }, body: JSON.stringify(cuerpo) });
  let j = null; try { j = await r.json(); } catch {}
  return { s: r.status, j };
};

const cookieDueno = await sesion("dueno");
const d = api(cookieDueno);
const estado = (await d("/api/estado")).j ?? {};
if (estado.pruebas !== true) { console.error("No es una demo (pruebas !== true): no se prueba."); process.exit(2); }

ok("Entrar como propietario (demo abierta)", (await d("/api/yo")).s === 200);

// 1. Alta y stock
const alta = await d("/api/vehiculos", { accion: "crear", marca: "Toyota", modelo: "Corolla", version: "XEI 2.0", anio: 2020, km: 48000, color: "Blanco", patente: "AF123BC", precio: 24500000, moneda: "ARS" });
const id = alta.j?.id;
ok("Alta de vehículo", alta.s === 200 && id, `id ${id}`);
const lista = (await d("/api/vehiculos")).j;
const auto = lista.vehiculos.find((v) => v.id === id);
ok("El auto aparece en el stock con código y estado disponible", auto?.estado === "disponible" && /^V-/.test(auto?.codigo ?? ""), auto?.codigo);
ok("Alta rechaza datos inválidos (año 1800)", (await d("/api/vehiculos", { accion: "crear", marca: "X", modelo: "Y", anio: 1800 })).s === 400);

// 2. Costos, gastos, ficha
await d("/api/vehiculos", { accion: "editar", id, costo: 20000000, propiedad: "propio" });
await d("/api/vehiculos", { accion: "evento", id, tipo: "reparacion", titulo: "Cambio de embrague", fecha: new Date().toISOString().slice(0, 10), km: 48100, monto: 350000 });
await d("/api/vehiculos", { accion: "evento", id, tipo: "service", titulo: "Service y filtros", fecha: new Date().toISOString().slice(0, 10), monto: 120000 });
const tras = (await d("/api/vehiculos")).j;
const a2 = tras.vehiculos.find((v) => v.id === id);
ok("Costo y gastos sumados en la ficha", a2?.costo === 20000000 && a2?.gastos === 470000, `costo ${a2?.costo}, gastos ${a2?.gastos}`);
ok("La historia de la ficha tiene los 2 eventos", tras.eventos.filter((e) => e.vehiculoId === id).length >= 2);
const venta0 = await d("/api/vehiculos", { accion: "evento", id, tipo: "venta", titulo: "Venta", fecha: new Date().toISOString().slice(0, 10), monto: 1 });
ok("Un evento de venta NO admite importe (no cuenta como gasto)", venta0.s === 400, `status ${venta0.s}`);

// 3. Documentación e informes
const doc1 = await d("/api/documentacion", { vehiculoId: id, tipo: "informe_dominio", estado: "solicitado", proveedor: "Gestor Demo" });
ok("Documentación: pedir un informe de dominio", doc1.s === 200);
await d("/api/documentacion", { vehiculoId: id, tipo: "informe_dominio", estado: "recibido", resultado: "Sin prendas", costo: 15000 });
const docs = (await d("/api/documentacion?vehiculo=" + id)).j;
const dd = docs.documentos.find((x) => x.tipo === "informe_dominio");
ok("Documentación: queda recibido con costo y fechas", dd?.estado === "recibido" && dd?.costo === 15000 && dd?.solicitadoEn && dd?.resultadoEn);
ok("El costo del trámite se suma como gasto del auto", (await d("/api/vehiculos")).j.vehiculos.find((v) => v.id === id).gastos === 485000);
const inf = await d(`/api/vehiculos/informe?id=${id}&tipo=dominio`);
ok("Informe de dominio responde y se declara DEMO (no consulta ningún registro)", inf.s === 200 && inf.j?.demo === true, `proveedor: ${inf.j?.proveedor}`);

// 4. Clientes y seguimiento
const tel = "223555" + String(Math.floor(Math.random() * 9000) + 1000);
const cli = await d("/api/cliente", { nombre: "Marcela Giménez", telefono: tel, quiere: "Corolla o similar, hasta 25 millones" });
const leadId = cli.j?.leadId;
ok("Alta de cliente", cli.s === 200 && leadId);
ok("Teléfono repetido devuelve 409 con la ficha existente", (await d("/api/cliente", { nombre: "Otra", telefono: tel })).s === 409);
ok("Nota en el cliente", (await d("/api/notas", { leadId, texto: "Quiere probar el auto el sábado" })).s === 200);
const tarea = await d("/api/tareas", { leadId, accion: "crear", texto: "Llamar para confirmar la visita", vence: new Date(Date.now() + 86400000).toISOString().slice(0, 10) });
ok("Tarea con fecha (recordatorio)", tarea.s === 200, `status ${tarea.s}`);
ok("Editar datos del cliente", (await d("/api/editar-lead", { leadId, cambios: { zona: "Mar del Plata", presupuesto: 25000000 } })).s === 200);
const resp = await d("/api/responsables", { leadId, usuarioId: (await d("/api/responsables")).j.equipo[0].usuarioId });
ok("Asignar responsable del cliente", resp.s === 200);
const lead = (await d("/api/leads")).j.leads[leadId];
ok("El cliente tiene nota, tarea y datos guardados", lead?.notas?.length >= 1 && lead?.tareas?.length >= 1 && lead?.zona === "Mar del Plata");
await d("/api/pasar-a-persona", { leadId });
const msj = await d("/api/responder", { leadId, texto: "Hola Marcela, te espero el sábado" });
ok("Responder por WhatsApp SIN WhatsApp configurado no finge haberlo enviado", msj.s !== 200 || msj.j?.enviado === false || msj.j?.entrega === "error", `status ${msj.s}: ${JSON.stringify(msj.j).slice(0, 120)}`);

// 5. Venta y rentabilidad
await d("/api/vehiculos", { accion: "estado", id, estado: "reservado" });
await d("/api/vehiculos", { accion: "editar", id, precioVentaReal: 24000000, comisionVendedor: 200000 });
await d("/api/vehiculos", { accion: "evento", id, tipo: "venta", titulo: "Venta concretada", fecha: new Date().toISOString().slice(0, 10) });
await d("/api/vehiculos", { accion: "estado", id, estado: "vendido" });
const cierre = await d("/api/cerrar", { leadId, accion: "si", importe: 24000000 });
ok("Cierre de la oportunidad como venta", cierre.s === 200, `status ${cierre.s}`);
const rent = (await d("/api/rentabilidad")).j;
const fila = rent?.filas?.find((f) => f.vehiculoId === id);
ok("Rentabilidad: ganancia realizada = 24.000.000 − costo − gastos − comisión", fila?.gananciaRealizada?.agencia === 24000000 - 20000000 - 485000 - 200000 || fila?.ganancia?.agencia === 24000000 - 20000000 - 485000 - 200000, JSON.stringify(fila?.ganancia ?? fila?.gananciaRealizada ?? null));

// 6. Permisos del vendedor y aislamiento
if (clave) {
  const v = api(await sesion("vendedor"));
  ok("Vendedor: no ve la rentabilidad (403)", (await v("/api/rentabilidad")).s === 403);
  const vs = (await v("/api/vehiculos")).j;
  ok("Vendedor: no ve costos ni gastos de ningún auto", vs.vehiculos.every((x) => x.costo == null) && vs.costosVisibles === false);
  ok("Vendedor: no puede cargar un costo", (await v("/api/vehiculos", { accion: "editar", id, costo: 1 })).s === 403);
  const sur = api(await sesion("sur"));
  ok("Otra agencia no ve este auto", !(await sur("/api/vehiculos")).j.vehiculos.some((x) => x.id === id));
  ok("Otra agencia no ve este cliente", !(await sur("/api/leads")).j.leads?.[leadId]);
  ok("Otra agencia no puede tocar la documentación de este auto", (await sur("/api/documentacion", { vehiculoId: id, tipo: "titulo", estado: "recibido" })).s === 400);
} else ok("Permisos de vendedor y aislamiento (requiere DEMO_CLAVE)", false, "no se probó: falta DEMO_CLAVE");
ok("Sin sesión la API devuelve 401", (await fetch(base + "/api/vehiculos")).status === 401);

// 7. Publicar (Mercado Libre / Meta): simulado
const libre = lista.vehiculos.find((v) => v.id !== id && v.estado === "disponible" && v.fotos.length === 0);
const sinFoto = await d("/api/publicaciones", { accion: "publicar-ml", vehiculoId: libre.id });
ok("Publicar sin foto se rechaza con el motivo", sinFoto.s >= 400 && /foto/.test(JSON.stringify(sinFoto.j)), JSON.stringify(sinFoto.j).slice(0, 120));
const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
await d("/api/vehiculos", { accion: "foto", id: libre.id, dataUrl: png });
const pub = await d("/api/publicaciones", { accion: "publicar-ml", vehiculoId: libre.id });
ok("Publicar en Mercado Libre es SIMULADO y lo dice (no hay conexión real)", pub.j?.ok === true && JSON.stringify(pub.j).includes("SIMULADO"), JSON.stringify(pub.j).slice(0, 160));

const fallas = resultados.filter((r) => !r.ok);
console.log(`\n${resultados.length - fallas.length}/${resultados.length} comprobaciones OK`);
if (fallas.length) console.log("Fallas:\n" + fallas.map((f) => ` - ${f.nombre}: ${f.detalle}`).join("\n"));
process.exit(fallas.length ? 1 : 0);
