"use client";

import { useCallback, useEffect, useState } from "react";
import type { FilaRentabilidad, PanelRentabilidad } from "@/lib/rentabilidad-bd";
import { confirmar } from "./confirmaciones";
import { useResponsables } from "./responsable";

// Rentabilidad dentro de Stock. Solo la ve quien tiene el permiso de costos: para los demás la API responde 403 y
// no se pinta nada (ni un cero). «Potencial» y «realizada» van siempre separadas: una es una expectativa, la otra es plata cobrada.

const CAMPO =
  "h-10 w-full rounded-[8px] border border-linea bg-white px-3 text-[14px] leading-5 outline-none focus-visible:border-tinta/40 focus-visible:ring-2 focus-visible:ring-tinta/10 max-lg:min-h-11";
const BOTON =
  "inline-flex h-9 cursor-pointer items-center justify-center rounded-[8px] border border-linea bg-white px-3.5 text-[13px] font-medium transition-colors hover:bg-lienzo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta max-lg:min-h-11";
const TARJETA = "rounded-[12px] border border-linea bg-white";

const ORIGENES = [
  { id: "propio", nombre: "Propio (lo compró la agencia)" },
  { id: "permuta", nombre: "Recibido en permuta" },
  { id: "inversor", nombre: "Con inversor" },
  { id: "consignacion", nombre: "En consignación" },
] as const;

const plata = (n: number | null, moneda: "ARS" | "USD") => (n === null ? "—" : `${moneda === "USD" ? "US$" : "$"} ${n.toLocaleString("es-AR")}`);

async function pedir(): Promise<PanelRentabilidad | "sin-permiso" | "error"> {
  try {
    const r = await fetch("/api/rentabilidad", { cache: "no-store" });
    if (r.status === 403) return "sin-permiso";
    if (!r.ok) return "error";
    return (await r.json()) as PanelRentabilidad;
  } catch {
    return "error";
  }
}

export function useRentabilidad(version: unknown) {
  const [panel, setPanel] = useState<PanelRentabilidad | "sin-permiso" | "error" | null>(null);
  const recargar = useCallback(async () => setPanel(await pedir()), []);
  useEffect(() => {
    let vivo = true;
    void pedir().then((p) => vivo && setPanel(p));
    return () => {
      vivo = false;
    };
  }, [version]);
  return { panel, recargar };
}

/** Resumen de la cartera arriba del stock. Responde: ¿cuánta plata hay parada, cuánto puedo ganar y cuánto gané de verdad? */
export function ResumenRentabilidad({ panel }: { panel: PanelRentabilidad | "sin-permiso" | "error" | null }) {
  if (!panel || panel === "sin-permiso") return null;
  if (panel === "error") return <p className="text-[13px] text-secundario">No se pudo calcular la rentabilidad.</p>;
  const faltan = panel.filas.filter((f) => f.faltaPrecioReal).length;
  const sinCosto = panel.filas.filter((f) => f.estado !== "vendido" && !f.costoCargado).length;
  if (panel.carteras.length === 0 && faltan === 0) return null;
  return (
    <section aria-label="Rentabilidad" className={`${TARJETA} flex flex-col gap-3 p-4`}>
      {panel.carteras.map((c) => (
        <div key={c.moneda} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Dato titulo={`Plata parada en stock${panel.carteras.length > 1 ? ` (${c.moneda})` : ""}`} valor={plata(c.capitalInmovilizado, c.moneda)} nota={`${c.unidadesEnStock} autos, a costo`} />
          <Dato titulo="Ganancia posible (si se vende todo a lista)" valor={plata(c.margenPotencial, c.moneda)} nota="Es una expectativa, todavía no es plata" />
          <Dato titulo="Ganancia ya realizada" valor={plata(c.gananciaRealizada, c.moneda)} nota={`${c.unidadesVendidas} ventas con precio real cargado`} fuerte />
        </div>
      ))}
      {panel.porVendedor.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-[13px] leading-[18px] font-medium">Por vendedor (ventas con precio real)</h3>
          <ul className="flex flex-col text-[13px] leading-[18px]">
            {panel.porVendedor.map((v) => (
              <li key={`${v.vendedorId}-${v.moneda}`} className="flex flex-wrap justify-between gap-x-3 py-0.5 tabular-nums">
                <span>{v.nombre}</span>
                <span className="text-secundario">
                  {v.ventas} {v.ventas === 1 ? "venta" : "ventas"} · vendido {plata(v.totalVendido, v.moneda)} · ganancia para la agencia <strong className="text-tinta">{plata(v.gananciaAgencia, v.moneda)}</strong>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(faltan > 0 || sinCosto > 0) && (
        <p className="text-[13px] leading-[18px] text-secundario" role="status">
          {faltan > 0 && `${faltan} ${faltan === 1 ? "auto vendido no tiene" : "autos vendidos no tienen"} el precio real de venta: no entra${faltan === 1 ? "" : "n"} en la ganancia realizada. `}
          {sinCosto > 0 && `${sinCosto} ${sinCosto === 1 ? "auto en stock no tiene" : "autos en stock no tienen"} costo cargado: no entra${sinCosto === 1 ? "" : "n"} en la plata parada.`}
        </p>
      )}
    </section>
  );
}

function Dato({ titulo, valor, nota, fuerte }: { titulo: string; valor: string; nota: string; fuerte?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-[13px] leading-[18px] text-secundario">{titulo}</span>
      <span className={`text-[20px] leading-7 tabular-nums ${fuerte ? "font-semibold" : "font-medium"}`}>{valor}</span>
      <span className="text-[12px] leading-4 text-secundario">{nota}</span>
    </div>
  );
}

const aTexto = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

/** En la ficha de cada auto: origen económico, precio real de venta y reparto. Va con el mismo permiso de costos. */
export function BloqueRentabilidad({ vehiculoId, panel, alGuardar }: { vehiculoId: string; panel: PanelRentabilidad | "sin-permiso" | "error" | null; alGuardar: () => Promise<void> }) {
  const fila: FilaRentabilidad | undefined = panel && typeof panel === "object" ? panel.filas.find((f) => f.vehiculoId === vehiculoId) : undefined;
  if (!fila) return null;
  return <FormularioRentabilidad key={`${fila.vehiculoId}-${fila.propiedad}-${JSON.stringify(fila.datos)}`} fila={fila} alGuardar={alGuardar} />;
}

function FormularioRentabilidad({ fila, alGuardar }: { fila: FilaRentabilidad; alGuardar: () => Promise<void> }) {
  const [propiedad, setPropiedad] = useState(fila.propiedad);
  const [real, setReal] = useState(aTexto(fila.datos.precioVentaReal));
  const [comision, setComision] = useState(aTexto(fila.datos.comisionVendedor));
  const [inversor, setInversor] = useState(aTexto(fila.datos.participacionInversorPct));
  const [consig, setConsig] = useState(aTexto(fila.datos.comisionConsignacionPct));
  const [vendedor, setVendedor] = useState(fila.vendedorId ?? "");
  const { datos: equipo } = useResponsables();
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setGuardando(true);
    try {
      const r = await fetch("/api/vehiculos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          accion: "editar",
          id: fila.vehiculoId,
          propiedad,
          precioVentaReal: real.trim() === "" ? null : real,
          comisionVendedor: comision.trim() === "" ? null : comision,
          vendedorId: vendedor || null,
          participacionInversorPct: propiedad === "inversor" ? (inversor.trim() === "" ? null : inversor) : null,
          comisionConsignacionPct: propiedad === "consignacion" ? (consig.trim() === "" ? null : consig) : null,
        }),
      });
      const d = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) confirmar(d?.error ?? "No se pudo guardar", { tono: "error" });
      else {
        confirmar("Rentabilidad guardada");
        await alGuardar();
      }
    } finally {
      setGuardando(false);
    }
  };

  const g = fila.gananciaRealizada;
  const vendido = fila.estado === "vendido";
  return (
    <section aria-label="Rentabilidad de este auto" className={`${TARJETA} flex flex-col gap-3 p-4`}>
      <h3 className="text-[14px] leading-5 font-medium">Rentabilidad</h3>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex w-[260px] flex-col gap-1 text-[13px] leading-[18px] text-secundario">
          Origen del auto
          <select value={propiedad} onChange={(e) => setPropiedad(e.target.value as typeof propiedad)} className={CAMPO}>
            {ORIGENES.map((o) => (
              <option key={o.id} value={o.id}>
                {o.nombre}
              </option>
            ))}
          </select>
        </label>
        {propiedad === "inversor" && <Num etiqueta="% de la ganancia del inversor" valor={inversor} cambiar={setInversor} />}
        {propiedad === "consignacion" && <Num etiqueta="% de comisión de la agencia" valor={consig} cambiar={setConsig} />}
        <Num etiqueta={`Precio real de venta (${fila.moneda})`} valor={real} cambiar={setReal} ancho="w-[200px]" />
        <label className="flex w-[200px] flex-col gap-1 text-[13px] leading-[18px] text-secundario">
          Vendió
          <select value={vendedor} onChange={(e) => setVendedor(e.target.value)} className={CAMPO}>
            <option value="">Sin cargar</option>
            {(equipo?.equipo ?? []).map((e) => (
              <option key={e.usuarioId} value={e.usuarioId}>
                {e.nombre}
              </option>
            ))}
          </select>
        </label>
        <Num etiqueta="Comisión del vendedor" valor={comision} cambiar={setComision} ancho="w-[170px]" />
        <button type="button" onClick={() => void guardar()} disabled={guardando} className={BOTON}>
          Guardar
        </button>
      </div>
      {vendido && fila.faltaPrecioReal && <p className="text-[13px] leading-[18px] text-secundario">Está vendido pero falta el precio real: cargalo para ver la ganancia.</p>}
      {g ? (
        <p className="text-[14px] leading-5 tabular-nums">
          Ganancia realizada: <strong>{plata(g.agencia, fila.moneda)}</strong>
          {fila.rentabilidadPct !== null && ` · ${fila.rentabilidadPct.toLocaleString("es-AR")} % sobre lo invertido`}
          {g.inversor > 0 && ` · inversor: ${plata(g.inversor, fila.moneda)}`}
          {g.dueno > 0 && ` · a liquidar al dueño: ${plata(g.dueno, fila.moneda)}`}
          {fila.diasHastaVenta !== null && ` · ${fila.diasHastaVenta} días hasta la venta`}
        </p>
      ) : (
        !vendido && (
          <p className="text-[14px] leading-5 tabular-nums">
            Ganancia posible a precio de lista: <strong>{plata(fila.margenPotencial, fila.moneda)}</strong> <span className="text-secundario">(todavía no es ganancia)</span>
          </p>
        )
      )}
    </section>
  );
}

function Num({ etiqueta, valor, cambiar, ancho }: { etiqueta: string; valor: string; cambiar: (v: string) => void; ancho?: string }) {
  return (
    <label className={`flex flex-col gap-1 text-[13px] leading-[18px] text-secundario ${ancho ?? "w-[190px]"}`}>
      {etiqueta}
      <input value={valor} onChange={(e) => cambiar(e.target.value)} inputMode="numeric" className={CAMPO} />
    </label>
  );
}
