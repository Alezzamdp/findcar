// Guarda las respuestas de la demo en marcha (con DEMO_ABIERTA=1) como datos de la versión estática.
// Uso: node scripts/sitio/estatica/capturar-datos.mjs [http://127.0.0.1:8310]
import { writeFileSync } from "node:fs";
const base = process.argv[2] ?? "http://127.0.0.1:8310";
const r0 = await fetch(base + "/demo", { redirect: "manual" });
const cookie = (r0.headers.get("set-cookie") || "").split(";")[0];
if (!cookie) throw new Error("La demo no está abierta (DEMO_ABIERTA=1)");
const get = async (p) => (await fetch(base + p, { headers: { cookie } })).json();
const f = { capturadoEn: Date.now() };
for (const [k, p] of [["leads", "/api/leads"], ["vehiculos", "/api/vehiculos"], ["estado", "/api/estado"], ["yo", "/api/yo"], ["sistema", "/api/sistema"], ["configuracion", "/api/configuracion"], ["modoPrueba", "/api/modo-prueba"], ["usoIa", "/api/uso-ia"], ["equipo", "/api/equipo"], ["agencia", "/api/agencia"], ["rentabilidad", "/api/rentabilidad"], ["responsables", "/api/responsables"], ["documentacion", "/api/documentacion"]]) f[k] = await get(p);
writeFileSync("scripts/sitio/estatica/fixtures.json", JSON.stringify(f));
console.log("datos guardados:", Object.keys(f).join(", "));
