// Recorre la demo local con Edge (sin descargar nada), saca una captura y el TEXTO visible de cada pantalla
// y los guarda en sitio-datos/pantallas.json. Uso: DEMO_CLAVE=... node scripts/sitio/capturar-pantallas.cjs [http://127.0.0.1:8310]
const { spawn } = require("child_process"), fs = require("fs");
const BASE = process.argv[2] || "http://127.0.0.1:8310", CLAVE = process.env.DEMO_CLAVE;
const IMG = "docs/product-audit/screenshots/", OUT = "sitio-datos/pantallas.json";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function login(email) { const r = await fetch(BASE + "/api/auth/entrar", { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ email, clave: CLAVE }) }); const c = (r.headers.get("set-cookie") || "").split(";")[0].split("="); return { nombre: c[0], valor: c.slice(1).join("=") }; }
(async () => {
  fs.mkdirSync("sitio-datos", { recursive: true });
  const edge = spawn("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", ["--headless=new", "--remote-debugging-port=9334", "--user-data-dir=" + process.env.TEMP + "/edge-sitio", "--window-size=1440,900", "--hide-scrollbars", "about:blank"], { stdio: "ignore" });
  await sleep(4000);
  const tabs = await (await fetch("http://127.0.0.1:9334/json")).json();
  const ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (js) => (await send("Runtime.evaluate", { expression: js, awaitPromise: true, returnByValue: true })).result?.result?.value;
  await send("Page.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const pantallas = [];
  const reg = async (n, titulo, desc) => {
    const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(IMG + n + ".png", Buffer.from(r.result.data, "base64"));
    const texto = (await ev("document.body.innerText")) || "";
    pantallas.push({ id: n, titulo, descripcion: desc, imagen: n + ".png", texto: texto.replace(/\n{3,}/g, "\n\n").trim() }); console.log("pantalla", n, texto.length);
  };
  const ir = async (u) => { await send("Page.navigate", { url: BASE + u }); await sleep(3500); };
  const clic = async (t) => { const ok = await ev(`(()=>{const els=[...document.querySelectorAll('button,a,[role=button],[role=tab]')];const e=els.find(x=>x.innerText&&x.innerText.trim().split('\\n')[0].trim()===${JSON.stringify(t)})||els.find(x=>x.innerText&&x.innerText.includes(${JSON.stringify(t)}));if(e){e.click();return true}return false})()`); await sleep(2000); if (!ok) console.log("no encontré", t); return ok; };
  const saltar = async () => { for (let i = 0; i < 5; i++) { if (!(await ev('document.body.innerText.includes("Lo dejo para luego")'))) break; await clic("Lo dejo para luego"); await sleep(1500); } };
  const sesion = async (email) => { await send("Network.clearBrowserCookies"); const c = await login(email); await send("Network.setCookie", { name: c.nombre, value: c.valor, url: BASE }); };
  await send("Network.clearBrowserCookies"); await ir("/entrar"); await reg("00-acceso", "Acceso", "Pantalla de entrada. En la demo pública se entra directo por /demo.");
  await sesion("dueno@demo.test"); await ir("/panel"); await saltar(); await reg("01-hoy", "Hoy", "Resumen diario: a quién atender, visitas de hoy y mañana, pendientes e indicadores del mes.");
  await clic("Clientes"); await reg("04-clientes", "Clientes (embudo)", "Columnas: Con tu asistente, Con visita, Te toca. Cada tarjeta es una consulta.");
  await clic("Lidia Campos"); await reg("05-cliente-y-whatsapp", "Cliente y conversación", "Conversación de WhatsApp con el asistente y ficha lateral: auto de interés, forma de pago, zona, etiquetas, notas privadas.");
  await ir("/panel"); await saltar(); await clic("Agenda"); await reg("06-agenda-visitas", "Agenda", "Visitas agendadas y huecos disponibles.");
  await ir("/panel"); await saltar(); await clic("Stock"); await reg("02-stock", "Stock", "Lista de vehículos con estado, precio, días en stock y financiación.");
  await clic("Toyota Hilux SRV"); await reg("03-ficha-vehiculo", "Ficha del vehículo", "Datos, estado, costo de compra (solo con permiso), fotos, historial, calculadora de financiación, informes de dominio y multas (de ejemplo).");
  await ir("/panel"); await saltar(); await clic("Ajustes"); await reg("07-configuracion", "Ajustes", "Negocio, logo, color, país, cómo escriben desde la web, mensajes, conexiones.");
  await ir("/cuenta/equipo"); await reg("08-usuarios-y-equipo", "Equipo", "Integrantes, roles, invitaciones.");
  await ir("/cuenta/agencia"); await reg("09-panel-de-agencia", "Datos de la agencia", "Datos comerciales de la agencia.");
  await ir("/cuenta/uso-ia"); await reg("10-uso-de-ia", "Uso de IA", "Consumo y límites del asistente.");
  await sesion("plataforma@demo.test"); await ir("/plataforma"); await reg("11-panel-de-plataforma", "Plataforma", "Administración de todas las agencias: alta, límites de IA, precios. No ve clientes ni conversaciones.");
  await sesion("sur@demo.test"); await ir("/panel"); await saltar(); await clic("Stock"); await reg("12-otra-agencia-stock", "Otra agencia (aislamiento)", "Stock de «Sur Automotores (demo)»: distinto del de Demo Autos.");
  pantallas.sort((a, b) => a.id.localeCompare(b.id));
  fs.writeFileSync(OUT, JSON.stringify(pantallas, null, 1));
  ws.close(); edge.kill();
})().catch((e) => { console.error(e); process.exit(1); });
