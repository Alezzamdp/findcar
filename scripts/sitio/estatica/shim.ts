// «Servidor» en memoria para la versión estática del CRM (GitHub Pages): intercepta fetch("/api/...") y responde con
// los datos de la demo (fixtures.json). Los cambios se aplican en memoria y se pierden al recargar. No hay red,
// ni WhatsApp, ni IA, ni base de datos: es la misma interfaz del CRM sobre datos de ejemplo.

import fixtures from "./fixtures.json";
import { proveedorActual } from "@/lib/informes";
import { fechasPorCambio } from "@/lib/documentacion";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Obj = Record<string, any>;
const F = fixtures as Obj;
const estado: Obj = structuredClone({ leads: F.leads, vehiculos: F.vehiculos, docs: F.documentacion?.documentos ?? [], responsables: F.responsables?.responsables ?? {} });
const desfase = Date.now() - (F.capturadoEn as number);
const ahora = () => Date.now() - desfase;
const rnd = () => Math.random().toString(36).slice(2, 10);

const json = (datos: unknown, status = 200) => new Response(JSON.stringify(datos), { status, headers: { "Content-Type": "application/json" } });
const lead = (id: unknown): Obj | undefined => estado.leads.leads[String(id)];

function cambiarEstadoLead(l: Obj, e: string) { l.estado = e; l.cambioEstadoEn = ahora(); l.actualizadoEn = ahora(); }

function post(ruta: string, c: Obj): Response {
  const l = lead(c.leadId);
  switch (ruta) {
    case "/api/responsables":
      if (c.usuarioId) estado.responsables[String(c.leadId)] = c.usuarioId; else delete estado.responsables[String(c.leadId)];
      return json({ ok: true });
    case "/api/documentacion": {
      const previo = estado.docs.find((d: Obj) => d.vehiculoId === c.vehiculoId && d.tipo === c.tipo);
      const d: Obj = previo ?? { vehiculoId: c.vehiculoId, tipo: c.tipo, estado: "pendiente", proveedor: null, resultado: null, observaciones: null, responsableId: null, solicitadoEn: null, resultadoEn: null, costo: null };
      if (!previo) estado.docs.push(d);
      const nuevo = c.estado ?? d.estado;
      Object.assign(d, fechasPorCambio(d as never, nuevo, ahora()), { estado: nuevo });
      for (const k of ["proveedor", "resultado", "observaciones", "responsableId"]) if (k in c) d[k] = c[k] === "" ? null : c[k];
      if ("costo" in c) d.costo = c.costo === null || c.costo === "" ? null : Number(String(c.costo).replace(/[.\s]/g, ""));
      return json({ ok: true });
    }
    case "/api/etapa":
      if (!l) break;
      cambiarEstadoLead(l, c.a === "persona" ? "persona" : c.a === "spam" ? "spam" : "conversacion");
      return json({ ok: true });
    case "/api/pasar-a-persona":
      if (!l) break;
      cambiarEstadoLead(l, "persona");
      return json({ ok: true });
    case "/api/permitir-mensajes":
      if (l) delete l.silenciadoEn;
      return json({ ok: true });
    case "/api/notas":
      if (!l) break;
      (l.notas ??= []).push({ id: "n" + rnd(), texto: String(c.texto ?? ""), ts: ahora() });
      return json({ ok: true });
    case "/api/tareas":
      if (!l) break;
      l.tareas ??= [];
      if (c.accion === "cambiar") { const t = l.tareas.find((x: Obj) => x.id === c.tareaId); if (t) t.hecha = !!c.hecha; }
      else if (c.accion === "borrar") l.tareas = l.tareas.filter((x: Obj) => x.id !== c.tareaId);
      else l.tareas.push({ id: "t" + rnd(), texto: String(c.texto ?? ""), ...(c.vence ? { vence: c.vence } : {}), hecha: false });
      return json({ ok: true });
    case "/api/editar-lead":
      if (!l) break;
      for (const [k, v] of Object.entries((c.cambios ?? {}) as Obj)) {
        if (["nombre", "zona", "email", "presupuesto", "cobrado", "etiquetas"].includes(k)) l[k] = v;
        else (l.datos ??= {})[k] = String(v);
      }
      return json({ ok: true });
    case "/api/cerrar":
      if (!l) break;
      if (c.accion === "si") { l.cierre = "si"; l.presupuesto = c.importe; if (c.cobrado != null) l.cobrado = c.cobrado; l.cierreEn = ahora(); }
      else if (c.accion === "no") { l.cierre = "no"; l.motivoCierre = c.motivo; l.cierreEn = ahora(); }
      else if (c.accion === "reabrir") { delete l.cierre; delete l.cierreEn; delete l.motivoCierre; }
      else l.vueltaVistaEn = ahora();
      return json({ ok: true });
    case "/api/responder":
      if (!l) break;
      l.mensajes.push({ id: "m" + rnd(), de: "agente", texto: String(c.texto ?? ""), ts: ahora(), manual: true, entrega: "enviado" });
      l.actualizadoEn = ahora();
      return json({ ok: true });
    case "/api/borrar-cliente":
      delete estado.leads.leads[String(c.leadId)];
      return json({ ok: true });
    case "/api/cliente": {
      const tel = String(c.telefono ?? "").replace(/\D/g, "") || "5490000" + rnd();
      const id = `${tel}:demo-autos`;
      estado.leads.leads[id] = { id, telefono: tel, perfilId: "demo-autos", perfilNombre: "Demo Autos", nombre: String(c.nombre ?? "Cliente"), origen: "manual", estado: "persona", datos: c.quiere ? { quiere: String(c.quiere) } : {}, mensajes: [], creadoEn: ahora(), actualizadoEn: ahora(), cambioEstadoEn: ahora(), huecosOfrecidos: [] };
      return json({ ok: true, leadId: id, enviado: false });
    }
    case "/api/vehiculos": {
      const lista: Obj[] = estado.vehiculos.vehiculos;
      const v = lista.find((x) => x.id === c.id);
      switch (c.accion) {
        case "crear": { const id = crypto.randomUUID(); lista.unshift({ id, codigo: "V-" + id.slice(0, 8).toUpperCase(), marca: c.marca, modelo: c.modelo, version: c.version ?? null, anio: c.anio ?? null, km: c.km ?? null, color: c.color ?? null, patente: c.patente ?? null, chasis: null, motor: null, precio: c.precio ?? null, moneda: c.moneda ?? "ARS", estado: "disponible", ingreso: ahora(), notas: null, costo: null, gastos: 0, fotos: [] }); return json({ ok: true, id }); }
        case "editar": if (v) for (const [k, x] of Object.entries(c)) if (!["accion", "id"].includes(k)) v[k] = x; return json({ ok: !!v }, v ? 200 : 404);
        case "estado": if (v) v.estado = c.estado; return json({ ok: !!v }, v ? 200 : 404);
        case "borrar": estado.vehiculos.vehiculos = lista.filter((x) => x.id !== c.id); return json({ ok: true });
        case "evento": estado.vehiculos.eventos.unshift({ id: "e" + rnd(), vehiculoId: c.id, tipo: c.tipo, fecha: c.fecha, km: c.km ?? null, titulo: c.titulo, detalle: c.detalle ?? null, gravedad: c.gravedad ?? null, monto: c.monto ?? null, ts: ahora() }); return json({ ok: true, id: "e" + rnd() });
        default: return json({ ok: true });
      }
    }
  }
  return json({ ok: true });
}

function get(ruta: string, url: URL): Response {
  switch (ruta) {
    case "/api/leads": return json(estado.leads);
    case "/api/vehiculos": return json(estado.vehiculos);
    case "/api/estado": return json(F.estado);
    case "/api/yo": return json(F.yo);
    case "/api/sistema": return json(F.sistema);
    case "/api/configuracion": return json(F.configuracion);
    case "/api/modo-prueba": return json(F.modoPrueba);
    case "/api/uso-ia": return json(F.usoIa);
    case "/api/equipo": return json(F.equipo);
    case "/api/agencia": return json(F.agencia);
    case "/api/rentabilidad": return json(F.rentabilidad);
    case "/api/responsables": return json({ ...F.responsables, responsables: estado.responsables });
    case "/api/documentacion": { const v = url.searchParams.get("vehiculo"); return json({ ...F.documentacion, documentos: v ? estado.docs.filter((d: Obj) => d.vehiculoId === v) : estado.docs }); }
    default: return json({ ok: true });
  }
}

async function informe(url: URL): Promise<Response> {
  const p = proveedorActual();
  const patente = (estado.vehiculos.vehiculos.find((x: Obj) => x.id === url.searchParams.get("id"))?.patente ?? "AB123CD") as string;
  const tipo = url.searchParams.get("tipo");
  const resultado = tipo === "multas" ? await p.multas(patente) : await p.dominio(patente);
  return json({ ok: true, tipo, demo: true, proveedor: p.nombre, resultado });
}

export function instalar(): void {
  if (typeof window === "undefined" || (window as Obj).__findcarEstatica) return;
  (window as Obj).__findcarEstatica = true;
  // El reloj del navegador marcha desde el momento en que se tomaron los datos: «hace 2 d» y «mañana» siguen teniendo sentido.
  const Real = Date;
  class Falso extends Real {
    constructor(...a: unknown[]) { if (a.length === 0) super(Real.now() - desfase); else super(...(a as [number])); }
    static now() { return Real.now() - desfase; }
  }
  (window as Obj).Date = Falso;
  // Sin servidor no hay flujo de eventos: el panel se actualiza solo por su sondeo.
  (window as Obj).EventSource = class { close() {} addEventListener() {} onopen = null; onerror = null; readyState = 0; };
  const original = window.fetch.bind(window);
  window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const crudo = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
    const url = new URL(crudo, location.href);
    if (!url.pathname.startsWith("/api/") && url.pathname !== "/lead") return original(entrada, init);
    const metodo = (init?.method ?? "GET").toUpperCase();
    await new Promise((r) => setTimeout(r, 40));
    if (url.pathname === "/api/vehiculos/informe") return informe(url);
    if (metodo === "GET") return get(url.pathname, url);
    let cuerpo: Obj = {};
    try { cuerpo = JSON.parse(String(init?.body ?? "{}")); } catch {}
    return post(url.pathname, cuerpo);
  };
}
