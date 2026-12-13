"use client";

import { ArrowLeft, Camera, Car, FileSearch, Plus, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ESTADOS_VEHICULO,
  TIPOS_EVENTO,
  diasEnStock,
  nombreVehiculo,
  precioVehiculo,
  resumirFicha,
  type EstadoVehiculo,
  type EventoVehiculo,
  type TipoEvento,
  type Vehiculo,
} from "@/lib/vehiculos";
import { condicionesPorAnio, enPesos, mensajeFinanciacion, montoMaximo, planFinanciacion, plazosOfrecidos, resumenCondiciones, simular, telefonoWhatsapp } from "@/lib/financiacion";
import type { MultaItem, ResultadoDominio, ResultadoMultas } from "@/lib/informes";
import { confirmar } from "./confirmaciones";
import { avisoDocumentacion, BloqueDocumentacion, useDocumentacionAgencia } from "./documentacion";
import { BloqueRentabilidad, ResumenRentabilidad, useRentabilidad } from "./rentabilidad";

// Stock de vehículos y la ficha histórica de cada uno: cada auto tiene un ID propio (V-XXXXXXXX) y su
// historia —titulares, choques, services, multas, peritajes, ventas— queda registrada en el tiempo.

const CAMPO =
  "h-10 w-full rounded-[8px] border border-linea bg-white px-3 text-[14px] leading-5 outline-none placeholder:text-secundario focus-visible:border-tinta/40 focus-visible:ring-2 focus-visible:ring-tinta/10 max-lg:min-h-11";
const BOTON_PRIMARIO =
  "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] bg-tinta px-3.5 text-[13px] font-medium text-white transition-colors duration-150 ease-out hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta disabled:cursor-default disabled:opacity-60 max-lg:min-h-11";
const BOTON_SECUNDARIO =
  "inline-flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-linea bg-white px-3.5 text-[13px] font-medium transition-colors duration-150 ease-out hover:bg-lienzo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta max-lg:min-h-11";
const TARJETA = "rounded-[12px] border border-linea bg-white";

/** Achica la foto en el navegador (máx. 1280 px, JPEG) para que no pese: son varias por auto. */
async function prepararFoto(archivo: File): Promise<string | null> {
  if (!/^image\/(jpeg|png|webp)$/.test(archivo.type) || typeof createImageBitmap !== "function") return null;
  const img = await createImageBitmap(archivo).catch(() => null);
  if (!img) return null;
  const escala = Math.min(1, 1280 / Math.max(img.width, img.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(img.width * escala));
  lienzo.height = Math.max(1, Math.round(img.height * escala));
  const ctx = lienzo.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  return lienzo.toDataURL("image/jpeg", 0.8);
}

function Miniatura({ v, clase }: { v: Vehiculo; clase: string }) {
  const portada = v.fotos[0];
  return portada ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={`/api/vehiculos/foto-interna/${portada}`} alt="" loading="lazy" className={`${clase} object-cover`} />
  ) : (
    <span aria-hidden className={`${clase} flex items-center justify-center bg-lienzo text-secundario`}>
      <Car className="size-5" strokeWidth={1.5} />
    </span>
  );
}

type Informe =
  | { tipo: "dominio"; demo: boolean; resultado: ResultadoDominio }
  | { tipo: "multas"; demo: boolean; resultado: ResultadoMultas };

const pesos = (n: number) => `$ ${new Intl.NumberFormat("es-AR").format(n)}`;
const si = (b: boolean) => (b ? "Sí" : "No");

/** Informes de dominio y multas: solo para el dueño. Con el proveedor demo son datos de ejemplo. */
export function Informes({ vehiculo }: { vehiculo?: Vehiculo }) {
  const [patente, setPatente] = useState("");
  const [cargando, setCargando] = useState<"dominio" | "multas" | "ambos" | null>(null);
  const [informes, setInformes] = useState<Informe[]>([]);
  const [fallo, setFallo] = useState<string | null>(null);
  const informe = informes[0] ?? null;
  const pedirAmbos = async () => {
    setCargando("ambos");
    setFallo(null);
    const nuevos: Informe[] = [];
    for (const t of ["dominio", "multas"] as const) {
      const r = await consultar(t);
      if (typeof r === "string") { setFallo(r); break; }
      nuevos.push(r);
    }
    setInformes(nuevos);
    setCargando(null);
  };
  const pedir = async (tipo: "dominio" | "multas") => {
    setCargando(tipo);
    setFallo(null);
    const r = await consultar(tipo);
    if (typeof r === "string") setFallo(r);
    else setInformes([r]);
    setCargando(null);
  };
  const consultar = async (tipo: "dominio" | "multas"): Promise<Informe | string> => {
    try {
      const origen = vehiculo ? `id=${encodeURIComponent(vehiculo.id)}` : `patente=${encodeURIComponent(patente)}`;
      const r = await fetch(`/api/vehiculos/informe?${origen}&tipo=${tipo}`, { cache: "no-store" });
      const d = (await r.json().catch(() => null)) as ({ ok: boolean; error?: string; demo?: boolean; resultado?: unknown }) | null;
      if (!r.ok || !d?.ok) return d?.error ?? "No se pudo consultar el informe.";
      return { tipo, demo: d.demo !== false, resultado: d.resultado } as Informe;
    } catch {
      return "No se pudo consultar el informe.";
    }
  };
  return (
    <div className={`${TARJETA} flex flex-col gap-3 p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-[14px] leading-5 font-medium">{vehiculo ? "Informes del dominio" : "Pedir informe de dominio y multas"}</h3>
        {!vehiculo && (
          <input
            value={patente}
            onChange={(e) => setPatente(e.target.value.toUpperCase())}
            placeholder="Patente, por ejemplo AB123CD"
            aria-label="Patente"
            maxLength={9}
            className={`${CAMPO} w-[210px]`}
          />
        )}
        <div className="flex gap-2">
          <button type="button" disabled={cargando !== null} onClick={() => void pedirAmbos()} className={BOTON_SECUNDARIO}>
            <FileSearch aria-hidden className="size-4" strokeWidth={1.75} />
            {cargando === "ambos" ? "Consultando…" : "Pedir los dos"}
          </button>
          <button type="button" disabled={cargando !== null} onClick={() => void pedir("dominio")} className={BOTON_SECUNDARIO}>
            <FileSearch aria-hidden className="size-4" strokeWidth={1.75} />
            {cargando === "dominio" ? "Consultando…" : "Dominio"}
          </button>
          <button type="button" disabled={cargando !== null} onClick={() => void pedir("multas")} className={BOTON_SECUNDARIO}>
            <FileSearch aria-hidden className="size-4" strokeWidth={1.75} />
            {cargando === "multas" ? "Consultando…" : "Multas"}
          </button>
        </div>
      </div>
      {!informe && !fallo && (
        <p className="text-[13px] leading-[18px] text-secundario">{vehiculo ? "Se piden con la patente de la ficha. " : "Escribí la patente del auto que te quieren dar o que vas a comprar. "}Son solo para vos: no salen al catálogo ni al asistente.</p>
      )}
      {fallo && <p className="text-[13px] leading-[18px] text-error-texto">{fallo}</p>}
      {informe?.demo && (
        <p role="note" className="rounded-[8px] border border-atencion/40 px-3 py-2 text-[13px] leading-[18px] text-atencion-texto">
          Datos de EJEMPLO: todavía no hay un proveedor real conectado, así que no sirven para decidir nada.
        </p>
      )}
      {informes.map((informe) => (<div key={informe.tipo} className="flex flex-col gap-3">
      {informe.tipo === "dominio" && (
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {(
            [
              ["Patente", informe.resultado.patente],
              ["Titular", informe.resultado.titular],
              ["Radicación", informe.resultado.radicacion],
              ["Inhibiciones", si(informe.resultado.inhibiciones)],
              ["Prendas", si(informe.resultado.prendas)],
              ["Embargos", si(informe.resultado.embargos)],
              ["Denuncia de robo", si(informe.resultado.denunciaRobo)],
            ] as [string, string][]
          ).map(([k, valor]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[12px] leading-4 text-secundario">{k}</dt>
              <dd className="text-[14px] leading-5 break-words">{valor}</dd>
            </div>
          ))}
        </dl>
      )}
      {informe.tipo === "multas" && (
        <div className="flex flex-col gap-2">
          <p className="text-[14px] leading-5">
            {informe.resultado.multas.length === 0 ? "Sin multas." : `${informe.resultado.multas.length} multa(s) · total ${pesos(informe.resultado.total)}`}
          </p>
          {informe.resultado.multas.length > 0 && (
            <ul className="divide-y divide-linea rounded-[8px] border border-linea">
              {informe.resultado.multas.map((m: MultaItem) => (
                <li key={m.acta} className="flex flex-wrap justify-between gap-x-4 px-3 py-2 text-[13px] leading-[18px]">
                  <span>
                    {m.acta} · {m.jurisdiccion} · {m.fecha}
                  </span>
                  <span className="tabular-nums">
                    {pesos(m.importe)} · {m.estado}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      </div>))}
    </div>
  );
}

/**
 * Comparte un auto por WhatsApp con sus fotos (hasta 4). Con `telefono` abre el chat de ese cliente.
 * Donde el sistema deja compartir archivos van adjuntas; en el resto se copia la portada y se avisa
 * que se pegue en el chat (el enlace de WhatsApp no admite adjuntos). Nunca lleva historial ni datos internos.
 */
async function compartirAuto(v: Vehiculo, texto: string, telefono?: string | null) {
  const enlace = `https://wa.me/${telefono ?? ""}?text=${encodeURIComponent(texto)}`;
  const ids = v.fotos.slice(0, 4);
  if (ids.length === 0) {
    window.open(enlace, "_blank", "noopener");
    return;
  }
  try {
    const archivos = await Promise.all(
      ids.map(async (id, n) => {
        const r = await fetch(`/api/vehiculos/foto-interna/${id}`);
        const b = await r.blob();
        return new File([b], `${v.codigo}-${n + 1}.jpg`, { type: b.type || "image/jpeg" });
      }),
    );
    if (!telefono && navigator.canShare?.({ files: archivos })) {
      await navigator.share({ files: archivos, text: texto });
      return;
    }
    const png = await new Promise<Blob | null>((ok) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth;
        c.height = img.naturalHeight;
        c.getContext("2d")?.drawImage(img, 0, 0);
        c.toBlob(ok, "image/png");
      };
      img.onerror = () => ok(null);
      img.src = URL.createObjectURL(archivos[0]);
    });
    if (png && navigator.clipboard && "ClipboardItem" in window) {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      confirmar("Copié la foto de portada: en el chat de WhatsApp pegala con Ctrl+V.");
    }
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return;
  }
  window.open(enlace, "_blank", "noopener");
}

/** Calculadora de financiación (CreditCar) del vendedor. El retorno de la agencia es solo para el dueño. */
function Financiacion({ v }: { v: Vehiculo }) {
  const cond = condicionesPorAnio(v.anio);
  const maximo = montoMaximo(v.anio, v.precio);
  const plazos = plazosOfrecidos(v.anio);
  const [monto, setMonto] = useState(maximo ? String(maximo) : "");
  const [cuotas, setCuotas] = useState(plazos.includes(24) ? 24 : (plazos[plazos.length - 1] ?? 12));
  const [telefono, setTelefono] = useState("");
  const [cliente, setCliente] = useState("");
  const enARS = v.moneda === "ARS" && v.precio !== null;
  const m = Number(monto.replace(/[.\s$]/g, ""));
  const sim = cond && enARS ? simular(v.anio, m, cuotas) : null;
  const pasa = maximo !== null && m > maximo;
  const valido = sim !== null && !pasa;
  const tel = telefonoWhatsapp(telefono);
  const texto = valido && v.precio !== null ? mensajeFinanciacion({ nombre: nombreVehiculo(v), anio: v.anio, km: km(v.km), precio: v.precio }, m, cuotas, cliente.trim() || undefined) : null;
  return (
    <div className={`${TARJETA} flex flex-col gap-3 p-4`}>
      <h3 className="text-[14px] leading-5 font-medium">Calculadora de financiación · CreditCar</h3>
      {!cond ? (
        <p className="text-[13px] leading-[18px] text-secundario">{v.anio ? `Los autos ${v.anio} no entran en la financiación (2011 a 2026).` : "Cargá el año del auto para ver su financiación."}</p>
      ) : (
        <>
          <p className="text-[13px] leading-[18px] text-secundario">Condiciones: {resumenCondiciones(v.anio)}.</p>
          {!enARS ? (
            <p className="text-[13px] leading-[18px] text-secundario">Este auto no tiene precio en pesos y la financiación es en pesos: cargale el precio en «Pesos» para calcular la cuota.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <Campo etiqueta={`Monto a financiar (máx. ${maximo ? pesos(maximo) : "—"})`} ancho="w-[240px]">
                  <input value={monto} onChange={(e) => setMonto(e.target.value)} inputMode="numeric" className={CAMPO} />
                </Campo>
                <Campo etiqueta="Cuotas" ancho="w-[110px]">
                  <select value={cuotas} onChange={(e) => setCuotas(Number(e.target.value))} className={CAMPO}>
                    {plazos.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </Campo>
              </div>
              {pasa && <p className="text-[13px] leading-[18px] text-error-texto">Supera el máximo financiable ({cond.maximoFinanciar} % del valor).</p>}
              {valido && v.precio !== null && (
                <>
                  <p className="text-[14px] leading-5">
                    Anticipo <span className="font-medium tabular-nums">{pesos(v.precio - m)}</span> · {sim.cuotas} cuotas de <span className="font-medium tabular-nums">{pesos(sim.cuota)}</span> · total financiado {pesos(sim.total)}
                  </p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[13px] leading-[18px]">
                      <thead className="text-secundario">
                        <tr>
                          <th className="py-1 pr-4 font-normal">Cuotas</th>
                          <th className="py-1 pr-4 font-normal">Cuota</th>
                          <th className="py-1 pr-4 font-normal">Total</th>
                          <th className="py-1 font-normal">Tu retorno</th>
                        </tr>
                      </thead>
                      <tbody className="tabular-nums">
                        {plazos.map((n) => {
                          const x = simular(v.anio, m, n);
                          return x ? (
                            <tr key={n} className={n === cuotas ? "font-medium" : ""}>
                              <td className="py-1 pr-4">{n}</td>
                              <td className="py-1 pr-4">{pesos(x.cuota)}</td>
                              <td className="py-1 pr-4">{pesos(x.total)}</td>
                              <td className="py-1">{x.retornoAgencia > 0 ? `${pesos(x.retornoAgencia)} (${cond.retorno} %)` : "—"}</td>
                            </tr>
                          ) : null;
                        })}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[12px] leading-4 text-secundario">El retorno (solo para vos) se cobra con plazos de 12 cuotas o más. No se manda al cliente.</p>
                </>
              )}
              <div className="flex flex-wrap items-end gap-3 border-t border-linea pt-3">
                <Campo etiqueta="Nombre del cliente (opcional)" ancho="w-[200px]">
                  <input value={cliente} onChange={(e) => setCliente(e.target.value)} className={CAMPO} />
                </Campo>
                <Campo etiqueta="WhatsApp del cliente" ancho="w-[200px]">
                  <input value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" placeholder="223 555 1234" className={CAMPO} />
                </Campo>
                <button
                  type="button"
                  disabled={!texto || !tel}
                  onClick={() => texto && void compartirAuto(v, texto, tel)}
                  className={BOTON_SECUNDARIO}
                >
                  Enviar al WhatsApp del cliente
                </button>
              </div>
              <p className="text-[12px] leading-4 text-secundario">Se abre el chat del cliente con la financiación escrita. Las fotos van adjuntas donde el sistema lo permite; si no, se copia la portada para pegarla.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}

interface Datos {
  vehiculos: Vehiculo[];
  eventos: EventoVehiculo[];
  /** Si quien mira puede ver los costos y los gastos: sin permiso vienen en null porque están ocultos, no porque falten. */
  costosVisibles?: boolean;
  gastosVisibles?: boolean;
}

async function enviar(cuerpo: Record<string, unknown>): Promise<string | null> {
  try {
    const r = await fetch("/api/vehiculos", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    const d = (await r.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    if (r.ok && d?.ok) return null;
    return d?.error ?? "No se pudo guardar. Probá de nuevo.";
  } catch {
    return "No hay conexión con el servidor.";
  }
}

const hoyISO = () => new Date().toISOString().slice(0, 10);
const fechaLarga = (f: string) => new Date(`${f}T12:00:00Z`).toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const km = (n: number | null) => (n === null ? "—" : `${new Intl.NumberFormat("es-AR").format(n)} km`);

function Pastilla({ estado }: { estado: EstadoVehiculo }) {
  const estilos: Record<EstadoVehiculo, string> = {
    disponible: "bg-ok/12 text-ok-texto",
    reservado: "bg-atencion/15 text-atencion-texto",
    vendido: "bg-fondo text-secundario",
  };
  return (
    <span className={`inline-flex h-6 items-center rounded-full px-2.5 text-[12px] leading-4 font-medium ${estilos[estado]}`}>
      {ESTADOS_VEHICULO.find((e) => e.id === estado)?.nombre}
    </span>
  );
}

function Campo({ etiqueta, children, ancho }: { etiqueta: string; children: ReactNode; ancho?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-[13px] leading-[18px] text-secundario ${ancho ?? ""}`}>
      {etiqueta}
      {children}
    </label>
  );
}

export function VistaStock() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [fallo, setFallo] = useState(false);
  const [filtro, setFiltro] = useState<EstadoVehiculo | "todos">("todos");
  const [busqueda, setBusqueda] = useState("");
  const [abierto, setAbierto] = useState<string | null>(null);
  const [alta, setAlta] = useState(false);
  const { panel: rentab, recargar: recargarRentab } = useRentabilidad(datos);
  const docsAgencia = useDocumentacionAgencia(datos);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch("/api/vehiculos", { cache: "no-store" });
      if (!r.ok) throw new Error();
      setDatos((await r.json()) as Datos);
      setFallo(false);
    } catch {
      setFallo(true);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const accion = async (cuerpo: Record<string, unknown>, ok?: string): Promise<boolean> => {
    const e = await enviar(cuerpo);
    if (e) {
      confirmar(e, { tono: "error" });
      return false;
    }
    if (ok) confirmar(ok);
    await cargar();
    return true;
  };

  if (fallo && !datos) {
    return <p className={`${TARJETA} px-6 py-10 text-center text-[14px] leading-5 text-secundario`}>No se pudo cargar el stock. Revisá la conexión y recargá.</p>;
  }
  if (!datos) return <p className="px-1 text-[13px] leading-[18px] text-secundario">Cargando…</p>;

  const elegido = abierto ? datos.vehiculos.find((v) => v.id === abierto) : undefined;
  if (elegido) {
    return (
      <Ficha
        vehiculo={elegido}
        eventos={datos.eventos.filter((e) => e.vehiculoId === elegido.id)}
        costosVisibles={datos.costosVisibles !== false}
        gastosVisibles={datos.gastosVisibles !== false}
        volver={() => setAbierto(null)}
        accion={accion}
        rentabilidad={<BloqueRentabilidad vehiculoId={elegido.id} panel={rentab} alGuardar={async () => { await recargarRentab(); await cargar(); }} />}
      />
    );
  }

  const q = busqueda.trim().toLowerCase();
  const lista = datos.vehiculos.filter(
    (v) =>
      (filtro === "todos" || v.estado === filtro) &&
      (!q || [nombreVehiculo(v), v.codigo, v.patente, v.chasis, v.motor, v.color].filter(Boolean).join(" ").toLowerCase().includes(q)),
  );
  const cuenta = (e: EstadoVehiculo | "todos") => (e === "todos" ? datos.vehiculos.length : datos.vehiculos.filter((v) => v.estado === e).length);
  const ahora = Date.now();

  return (
    <section className="flex flex-col gap-4" aria-label="Stock">
      <ResumenRentabilidad panel={rentab} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-secundario" strokeWidth={1.75} />
          <input
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por marca, patente, chasis o ID"
            aria-label="Buscar en el stock"
            className={`${CAMPO} pl-9`}
          />
        </div>
        <a href="/catalogo" target="_blank" rel="noopener" className={BOTON_SECUNDARIO}>
          Ver catálogo
        </a>
        <button type="button" onClick={() => setAlta((a) => !a)} aria-expanded={alta} className={BOTON_PRIMARIO}>
          <Plus aria-hidden className="size-4" strokeWidth={1.75} />
          Vehículo
        </button>
      </div>

      {alta && (
        <FormularioAlta
          cancelar={() => setAlta(false)}
          guardar={async (c) => {
            if (await accion({ accion: "crear", ...c }, "Vehículo cargado")) setAlta(false);
          }}
        />
      )}

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrar por estado">
        {(["todos", ...ESTADOS_VEHICULO.map((e) => e.id)] as const).map((id) => {
          const activa = filtro === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activa}
              onClick={() => setFiltro(id)}
              className={`h-8 cursor-pointer rounded-full border px-3 text-[13px] leading-[18px] transition-colors duration-150 ease-out max-lg:min-h-11 ${
                activa ? "border-tinta bg-tinta font-medium text-white" : "border-linea bg-white text-secundario hover:bg-lienzo hover:text-tinta"
              }`}
            >
              {id === "todos" ? "Todos" : ESTADOS_VEHICULO.find((e) => e.id === id)?.nombre} · {cuenta(id)}
            </button>
          );
        })}
      </div>

      {lista.length === 0 ? (
        <p className={`${TARJETA} px-6 py-10 text-center text-[14px] leading-5 text-secundario`}>
          {datos.vehiculos.length === 0 ? "Todavía no cargaste ningún vehículo. Tocá «Vehículo» para empezar." : "No hay vehículos con ese filtro."}
        </p>
      ) : (
        <ul className={`${TARJETA} divide-y divide-linea overflow-hidden`}>
          {lista.map((v) => {
            const dias = diasEnStock(v.ingreso, ahora);
            return (
              <li key={v.id}>
                <button
                  type="button"
                  onClick={() => setAbierto(v.id)}
                  className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-left transition-colors duration-150 ease-out hover:bg-lienzo focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tinta"
                >
                  <Miniatura v={v} clase="size-12 shrink-0 rounded-[8px]" />
                  <span className="flex min-w-0 flex-1 basis-[200px] flex-col gap-0.5">
                    <span className="truncate text-[14px] leading-5 font-medium">{nombreVehiculo(v)}</span>
                    <span className="truncate text-[12px] leading-4 text-secundario">
                      <span className="font-mono tracking-[0.04em]">{v.codigo}</span>
                      {v.patente ? ` · ${v.patente}` : ""} · {km(v.km)}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-0.5 text-right">
                    <span className="text-[14px] leading-5 tabular-nums">{precioVehiculo(v)}</span>
                    {v.moneda === "ARS" && planFinanciacion(v.anio, v.precio) && (
                      <span className="text-[12px] leading-4 text-secundario tabular-nums">
                        Anticipo {enPesos(planFinanciacion(v.anio, v.precio)!.anticipo)} + {planFinanciacion(v.anio, v.precio)!.cuotas} × {enPesos(planFinanciacion(v.anio, v.precio)!.cuota)}
                      </span>
                    )}
                  </span>
                  {v.estado === "disponible" && dias >= 45 && (
                    <span className={`text-[12px] leading-4 tabular-nums ${dias >= 60 ? "text-error-texto" : "text-atencion-texto"}`}>{dias} días en stock</span>
                  )}
                  {v.estado !== "vendido" && avisoDocumentacion(docsAgencia, v.id) && (
                    <span className="text-[12px] leading-4 text-atencion-texto">{avisoDocumentacion(docsAgencia, v.id)}</span>
                  )}
                  <Pastilla estado={v.estado} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function FormularioAlta({ guardar, cancelar }: { guardar: (c: Record<string, unknown>) => Promise<void>; cancelar: () => void }) {
  const [enviando, setEnviando] = useState(false);
  const alEnviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setEnviando(true);
    await guardar(Object.fromEntries([...f.entries()].filter(([, v]) => String(v).trim() !== "")));
    setEnviando(false);
  };
  return (
    <form onSubmit={alEnviar} className={`${TARJETA} flex flex-col gap-4 p-4`}>
      <h2 className="text-[15px] leading-5 font-medium">Nuevo vehículo</h2>
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo etiqueta="Marca">
          <input name="marca" required className={CAMPO} placeholder="Volkswagen" />
        </Campo>
        <Campo etiqueta="Modelo">
          <input name="modelo" required className={CAMPO} placeholder="Amarok" />
        </Campo>
        <Campo etiqueta="Versión">
          <input name="version" className={CAMPO} placeholder="V6 Extreme" />
        </Campo>
        <Campo etiqueta="Año">
          <input name="anio" inputMode="numeric" className={CAMPO} placeholder="2021" />
        </Campo>
        <Campo etiqueta="Kilómetros">
          <input name="km" inputMode="numeric" className={CAMPO} placeholder="48000" />
        </Campo>
        <Campo etiqueta="Color">
          <input name="color" className={CAMPO} />
        </Campo>
        <Campo etiqueta="Patente">
          <input name="patente" className={`${CAMPO} uppercase`} placeholder="AB123CD" />
        </Campo>
        <Campo etiqueta="Chasis">
          <input name="chasis" className={`${CAMPO} uppercase`} />
        </Campo>
        <Campo etiqueta="Motor">
          <input name="motor" className={`${CAMPO} uppercase`} />
        </Campo>
        <Campo etiqueta="Precio">
          <input name="precio" inputMode="numeric" className={CAMPO} placeholder="38000000" />
        </Campo>
        <Campo etiqueta="Moneda">
          <select name="moneda" defaultValue="ARS" className={CAMPO}>
            <option value="ARS">Pesos ($)</option>
            <option value="USD">Dólares (USD)</option>
          </select>
        </Campo>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={enviando} className={BOTON_PRIMARIO}>
          {enviando ? "Guardando…" : "Guardar vehículo"}
        </button>
        <button type="button" onClick={cancelar} className={BOTON_SECUNDARIO}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

function Ficha({
  vehiculo: v,
  eventos,
  costosVisibles,
  gastosVisibles,
  volver,
  accion,
  rentabilidad,
}: {
  vehiculo: Vehiculo;
  eventos: EventoVehiculo[];
  costosVisibles: boolean;
  gastosVisibles: boolean;
  volver: () => void;
  accion: (cuerpo: Record<string, unknown>, ok?: string) => Promise<boolean>;
  rentabilidad: ReactNode;
}) {
  const [tipo, setTipo] = useState<TipoEvento | "todos">("todos");
  const [nuevo, setNuevo] = useState(false);
  const [precio, setPrecio] = useState(v.precio === null ? "" : String(v.precio));
  const [subiendo, setSubiendo] = useState(false);
  const selector = useRef<HTMLInputElement>(null);
  const subir = async (archivos: File[]) => {
    setSubiendo(true);
    for (const a of archivos.slice(0, 8 - v.fotos.length)) {
      const dataUrl = await prepararFoto(a);
      if (!dataUrl) {
        confirmar("Esa imagen no se pudo leer: usá JPG, PNG o WebP");
        continue;
      }
      await accion({ accion: "foto", id: v.id, dataUrl });
    }
    setSubiendo(false);
  };
  const [patente, setPatente] = useState(v.patente ?? "");
  const [chasis, setChasis] = useState(v.chasis ?? "");
  const [motor, setMotor] = useState(v.motor ?? "");
  const [costo, setCosto] = useState(v.costo === null ? "" : String(v.costo));
  const [ingreso, setIngreso] = useState(new Date(v.ingreso).toISOString().slice(0, 10));
  const [moneda, setMoneda] = useState<"ARS" | "USD">(v.moneda);
  const resumen = useMemo(() => resumirFicha(eventos), [eventos]);
  const visibles = tipo === "todos" ? eventos : eventos.filter((e) => e.tipo === tipo);

  const datos: [string, string][] = [
    ["ID de la ficha", v.codigo],
    ["Patente", v.patente ?? "—"],
    ["Chasis", v.chasis ?? "—"],
    ["Motor", v.motor ?? "—"],
    ["Año", v.anio ? String(v.anio) : "—"],
    ["Kilómetros", km(v.km)],
    ["Color", v.color ?? "—"],
    ["Ingreso", fechaLarga(new Date(v.ingreso).toISOString().slice(0, 10))],
  ];

  const resumenParaCompartir = [
    nombreVehiculo(v),
    `${v.anio ? `${v.anio} · ` : ""}${km(v.km)} · ${precioVehiculo(v)}`,
    ...(resumenCondiciones(v.anio) ? [`Financiación: ${resumenCondiciones(v.anio)}. Sujeta a aprobación.`] : []),
  ].join("\n");

  const compartirConFotos = () => compartirAuto(v, resumenParaCompartir);

  return (
    <section className="flex flex-col gap-4" aria-label={`Ficha de ${nombreVehiculo(v)}`}>
      <div>
        <button type="button" onClick={volver} className="inline-flex cursor-pointer items-center gap-1.5 rounded-[6px] text-[13px] leading-[18px] text-secundario transition-colors duration-150 ease-out hover:text-tinta focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta max-lg:min-h-11">
          <ArrowLeft aria-hidden className="size-4" strokeWidth={1.75} />
          Volver al stock
        </button>
      </div>

      <div className={`${TARJETA} flex flex-col gap-4 p-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[18px] leading-6 font-medium break-words">{nombreVehiculo(v)}</h2>
            <p className="mt-0.5 font-mono text-[13px] leading-[18px] tracking-[0.04em] text-secundario">{v.codigo}</p>
          </div>
          <Pastilla estado={v.estado} />
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {datos.map(([k, valor]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[12px] leading-4 text-secundario">{k}</dt>
              <dd className="text-[14px] leading-5 break-words">{valor}</dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-end gap-3 border-t border-linea pt-4">
          <Campo etiqueta="Estado" ancho="w-[160px]">
            <select
              value={v.estado}
              onChange={(e) => void accion({ accion: "estado", id: v.id, estado: e.target.value })}
              className={CAMPO}
            >
              {ESTADOS_VEHICULO.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.nombre}
                </option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Moneda" ancho="w-[130px]">
            <select value={moneda} onChange={(e) => setMoneda(e.target.value === "USD" ? "USD" : "ARS")} className={CAMPO}>
              <option value="ARS">Pesos ($)</option>
              <option value="USD">Dólares (USD)</option>
            </select>
          </Campo>
          <Campo etiqueta="Precio" ancho="w-[170px]">
            <input value={precio} onChange={(e) => setPrecio(e.target.value)} inputMode="numeric" className={CAMPO} />
          </Campo>
          <button
            type="button"
            onClick={() => void accion({ accion: "editar", id: v.id, precio: precio.trim() === "" ? null : precio, moneda }, "Precio actualizado")}
            className={BOTON_SECUNDARIO}
          >
            Guardar
          </button>
          <button type="button" onClick={() => void compartirConFotos()} className={`${BOTON_SECUNDARIO} ml-auto`}>
            Compartir por WhatsApp
          </button>
        </div>
      </div>


      <div className={`${TARJETA} flex flex-col gap-3 p-4`}>
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[14px] leading-5 font-medium">Fotos</h3>
          <button type="button" disabled={subiendo || v.fotos.length >= 8} onClick={() => selector.current?.click()} className={BOTON_SECUNDARIO}>
            <Camera aria-hidden className="size-4" strokeWidth={1.75} />
            {subiendo ? "Subiendo…" : "Agregar fotos"}
          </button>
          <input
            ref={selector}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            onChange={(e) => {
              void subir(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </div>
        {v.fotos.length === 0 ? (
          <p className="text-[13px] leading-[18px] text-secundario">Todavía no hay fotos. La primera es la portada del catálogo (hasta 8).</p>
        ) : (
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {v.fotos.map((id, i) => (
              <li key={id} className="group relative overflow-hidden rounded-[8px] border border-linea">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/vehiculos/foto-interna/${id}`} alt={`Foto ${i + 1} de ${nombreVehiculo(v)}`} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                {i === 0 && <span className="absolute top-1.5 left-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[11px] leading-4 text-white">Portada</span>}
                <button
                  type="button"
                  aria-label="Borrar foto"
                  onClick={() => void accion({ accion: "borrar-foto", id: v.id, fotoId: id }, "Foto borrada")}
                  className="absolute top-1.5 right-1.5 flex size-7 cursor-pointer items-center justify-center rounded-full bg-black/60 text-white hover:bg-black focus-visible:outline-2 focus-visible:outline-white"
                >
                  <Trash2 aria-hidden className="size-3.5" strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={`${TARJETA} flex flex-wrap items-end gap-3 p-4`}>
        <Campo etiqueta="Patente" ancho="w-[140px]">
          <input value={patente} onChange={(e) => setPatente(e.target.value)} className={CAMPO} placeholder="AB123CD" />
        </Campo>
        <Campo etiqueta="Chasis" ancho="w-[220px]">
          <input value={chasis} onChange={(e) => setChasis(e.target.value)} className={CAMPO} />
        </Campo>
        <Campo etiqueta="Motor" ancho="w-[180px]">
          <input value={motor} onChange={(e) => setMotor(e.target.value)} className={CAMPO} />
        </Campo>
        {costosVisibles && (
          <Campo etiqueta="Costo de compra (solo quien tiene permiso)" ancho="w-[190px]">
            <input value={costo} onChange={(e) => setCosto(e.target.value)} inputMode="numeric" className={CAMPO} />
          </Campo>
        )}
        <Campo etiqueta="Ingresó al stock" ancho="w-[160px]">
          <input type="date" value={ingreso} onChange={(e) => setIngreso(e.target.value)} className={CAMPO} />
        </Campo>
        <button
          type="button"
          onClick={() => void accion({ accion: "editar", id: v.id, patente, chasis, motor, ...(costosVisibles ? { costo: costo.trim() === "" ? null : costo } : {}), ...(ingreso ? { ingreso } : {}) }, "Datos guardados")}
          className={BOTON_SECUNDARIO}
        >
          Guardar datos
        </button>
      </div>

      {rentabilidad}
      <BloqueDocumentacion vehiculoId={v.id} puedeVerGastos={gastosVisibles} />

      <Financiacion key={`${v.id}-${v.anio}-${v.precio}-${v.moneda}`} v={v} />

      <Informes vehiculo={v} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          [resumen.titulares, "titulares"],
          [resumen.choques, "choques"],
          [resumen.services, "services"],
          [resumen.registros, "registros"],
        ].map(([n, etiqueta]) => (
          <div key={etiqueta} className={`${TARJETA} px-4 py-3`}>
            <div className="text-[22px] leading-7 font-medium tabular-nums">{n}</div>
            <div className="text-[12px] leading-4 text-secundario">{etiqueta}</div>
          </div>
        ))}
      </div>

      {resumen.kmInconsistente && (
        <p role="alert" className="rounded-[12px] border border-error/30 bg-error/8 px-4 py-3 text-[14px] leading-5 text-error-texto">
          Ojo: hay un registro posterior con menos kilómetros que uno anterior. Puede ser un error de carga o un odómetro adulterado: conviene revisarlo.
        </p>
      )}

      <div className={`${TARJETA} flex flex-col gap-4 p-4`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[15px] leading-5 font-medium">Historia del vehículo</h2>
          <button type="button" onClick={() => setNuevo((n) => !n)} aria-expanded={nuevo} className={BOTON_PRIMARIO}>
            <Plus aria-hidden className="size-4" strokeWidth={1.75} />
            Registro
          </button>
        </div>

        {nuevo && (
          <FormularioEvento
            kmActual={v.km}
            conMonto={gastosVisibles}
            guardar={async (c) => {
              if (await accion({ accion: "evento", id: v.id, ...c }, "Registro agregado")) setNuevo(false);
            }}
          />
        )}

        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filtrar por tipo">
          {[{ id: "todos" as const, nombre: "Todo" }, ...TIPOS_EVENTO].map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tipo === t.id}
              onClick={() => setTipo(t.id)}
              className={`h-7 cursor-pointer rounded-full border px-2.5 text-[12px] leading-4 transition-colors duration-150 ease-out max-lg:min-h-9 ${
                tipo === t.id ? "border-tinta bg-tinta font-medium text-white" : "border-linea bg-white text-secundario hover:bg-lienzo hover:text-tinta"
              }`}
            >
              {t.nombre}
            </button>
          ))}
        </div>

        {visibles.length === 0 ? (
          <p className="text-[14px] leading-5 text-secundario">Sin registros de este tipo todavía.</p>
        ) : (
          <ol className="flex flex-col">
            {visibles.map((e) => (
              <li key={e.id} className="flex gap-3 border-b border-linea py-3 last:border-b-0">
                <div className="w-[88px] shrink-0 pt-px text-[12px] leading-5 text-secundario tabular-nums">{fechaLarga(e.fecha)}</div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="inline-flex h-5 items-center rounded-full bg-lienzo px-2 text-[11px] leading-4 font-medium text-secundario">
                      {TIPOS_EVENTO.find((t) => t.id === e.tipo)?.nombre}
                    </span>
                    <span className="text-[14px] leading-5 font-medium break-words">{e.titulo}</span>
                    {e.gravedad && (
                      <span className={`text-[12px] leading-4 ${e.gravedad === "grave" ? "text-error-texto" : e.gravedad === "media" ? "text-atencion-texto" : "text-secundario"}`}>
                        gravedad {e.gravedad}
                      </span>
                    )}
                  </div>
                  {e.detalle && <p className="mt-0.5 text-[13px] leading-[18px] break-words text-secundario">{e.detalle}</p>}
                  {(e.km !== null || e.monto !== null) && (
                    <p className="mt-0.5 text-[12px] leading-4 text-secundario tabular-nums">
                      {[e.km !== null ? km(e.km) : null, e.monto !== null ? `$ ${new Intl.NumberFormat("es-AR").format(e.monto)}` : null].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={`Borrar el registro «${e.titulo}»`}
                  onClick={() => void accion({ accion: "borrar-evento", eventoId: e.id }, "Registro borrado")}
                  className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-secundario transition-colors duration-150 ease-out hover:bg-lienzo hover:text-tinta focus-visible:outline-2 focus-visible:outline-tinta max-lg:size-11"
                >
                  <Trash2 aria-hidden className="size-4" strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ol>
        )}
        <p className="text-[12px] leading-4 text-secundario">Los registros los carga la agencia: no son un certificado oficial. Se respaldan con papeles.</p>
      </div>

      <div>
        <button
          type="button"
          onClick={() => {
            if (window.confirm(`¿Borrar ${nombreVehiculo(v)} y toda su ficha? No se puede deshacer.`)) {
              void accion({ accion: "borrar", id: v.id }, "Vehículo borrado").then((ok) => ok && volver());
            }
          }}
          className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 text-[13px] leading-5 text-error-texto transition-colors duration-150 ease-out hover:bg-error/8 focus-visible:outline-2 focus-visible:outline-error-texto max-lg:min-h-11"
        >
          <Trash2 aria-hidden className="size-4" strokeWidth={1.75} />
          Borrar vehículo
        </button>
      </div>
    </section>
  );
}

function FormularioEvento({ kmActual, conMonto, guardar }: { kmActual: number | null; conMonto: boolean; guardar: (c: Record<string, unknown>) => Promise<void> }) {
  const [enviando, setEnviando] = useState(false);
  const [tipo, setTipo] = useState<TipoEvento>("service");
  const alEnviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setEnviando(true);
    await guardar(Object.fromEntries([...f.entries()].filter(([, v]) => String(v).trim() !== "")));
    setEnviando(false);
  };
  return (
    <form onSubmit={alEnviar} className="flex flex-col gap-3 rounded-[10px] bg-lienzo p-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Campo etiqueta="Tipo">
          <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value as TipoEvento)} className={CAMPO}>
            {TIPOS_EVENTO.filter((t) => t.id !== "ingreso" && t.id !== "venta").map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
              </option>
            ))}
          </select>
        </Campo>
        <Campo etiqueta="Fecha">
          <input name="fecha" type="date" defaultValue={hoyISO()} max={hoyISO()} className={CAMPO} />
        </Campo>
        <Campo etiqueta="Kilómetros">
          <input name="km" inputMode="numeric" defaultValue={kmActual ?? ""} className={CAMPO} />
        </Campo>
        <Campo etiqueta="Título" ancho="sm:col-span-2">
          <input name="titulo" required className={CAMPO} placeholder={tipo === "titular" ? "Segundo dueño: nombre" : tipo === "choque" ? "Choque trasero" : "Service de 40.000 km"} />
        </Campo>
        {tipo === "choque" ? (
          <Campo etiqueta="Gravedad">
            <select name="gravedad" defaultValue="leve" className={CAMPO}>
              <option value="leve">Leve</option>
              <option value="media">Media</option>
              <option value="grave">Grave</option>
            </select>
          </Campo>
        ) : conMonto ? (
          <Campo etiqueta="Monto ($)">
            <input name="monto" inputMode="numeric" className={CAMPO} />
          </Campo>
        ) : null}
      </div>
      <Campo etiqueta="Detalle (opcional)">
        <textarea name="detalle" rows={2} className={`${CAMPO} h-auto py-2`} />
      </Campo>
      <div>
        <button type="submit" disabled={enviando} className={BOTON_PRIMARIO}>
          {enviando ? "Guardando…" : "Guardar registro"}
        </button>
      </div>
    </form>
  );
}
