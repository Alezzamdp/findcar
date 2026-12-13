"use client";

import { FileSearch } from "lucide-react";
import { useEffect, useState } from "react";
import { calcularEstadisticas, type Estadisticas } from "@/lib/estadisticas-stock";
import { enPesos } from "@/lib/financiacion";
import type { Bd } from "@/lib/tipos";
import type { EventoVehiculo, Vehiculo } from "@/lib/vehiculos";
import { irA } from "./navegacion";
import { Informes } from "./vista-stock";

// «Tu agencia», en Hoy: las cifras del dueño (plata parada en stock, cuánto llevan los autos, por cuáles
// preguntan) y el botón para pedir un informe de dominio y multas de cualquier patente.

const TARJETA = "rounded-[12px] border border-linea bg-white";

function Cifra({ titulo, valor, ayuda }: { titulo: string; valor: string; ayuda?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] leading-4 text-secundario">{titulo}</dt>
      <dd className="text-[18px] leading-6 font-medium tabular-nums break-words">{valor}</dd>
      {ayuda && <p className="text-[12px] leading-4 text-secundario">{ayuda}</p>}
    </div>
  );
}

/** El botón de informes: abre el pedido de dominio y multas por patente. */
export function PedirInforme() {
  const [abierto, setAbierto] = useState(false);
  return (
    <div className="flex flex-col gap-3">
      <div>
        <button
          type="button"
          aria-expanded={abierto}
          onClick={() => setAbierto((a) => !a)}
          className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[8px] border border-linea bg-white px-3.5 text-[14px] leading-5 font-medium transition-colors duration-150 ease-out hover:bg-lienzo focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta max-lg:min-h-11"
        >
          <FileSearch aria-hidden className="size-4" strokeWidth={1.75} />
          Pedir informe de dominio y multas
        </button>
      </div>
      {abierto && <Informes />}
    </div>
  );
}

export function TuAgencia({ bd, ahora }: { bd: Bd; ahora: Date }) {
  const [datos, setDatos] = useState<{ vehiculos: Vehiculo[]; eventos: EventoVehiculo[]; costosVisibles?: boolean } | null>(null);
  useEffect(() => {
    let vivo = true;
    fetch("/api/vehiculos", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => vivo && d && setDatos(d))
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);
  if (!datos || datos.vehiculos.length === 0) return null;

  const e: Estadisticas = calcularEstadisticas(datos.vehiculos, datos.eventos, Object.values(bd.leads), ahora.getTime(), datos.costosVisibles !== false);
  const falta = [
    e.faltantes.sinFoto > 0 && `${e.faltantes.sinFoto} sin foto`,
    e.faltantes.sinPrecio > 0 && `${e.faltantes.sinPrecio} sin precio`,
    e.faltantes.sinPatente > 0 && `${e.faltantes.sinPatente} sin patente`,
  ].filter(Boolean);

  return (
    <section aria-labelledby="tu-agencia" className="flex flex-col gap-2.5">
      <h2 id="tu-agencia" className="px-1 text-[15px] leading-5 font-medium">
        Tu agencia
      </h2>
      <div className={`${TARJETA} flex flex-col gap-5 p-4`}>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
          <Cifra
            titulo="Capital en stock (costo)"
            valor={e.capitalCosto === null ? "Sin acceso" : e.capitalCosto > 0 ? enPesos(e.capitalCosto) : "—"}
            ayuda={e.capitalCosto === null ? "Los costos los ve quien tiene ese permiso" : (e.sinCosto ?? 0) > 0 ? `${e.sinCosto} auto(s) sin costo cargado` : "Lo que pusiste para comprarlos"}
          />
          <Cifra titulo="Valor a precio de lista" valor={e.capitalVenta > 0 ? enPesos(e.capitalVenta) : "—"} ayuda={e.margenPotencial !== null && e.margenPotencial > 0 ? `Margen potencial ${enPesos(e.margenPotencial)}` : undefined} />
          <Cifra titulo="Autos en stock" valor={`${e.disponibles + e.reservados}`} ayuda={`${e.disponibles} disponibles · ${e.reservados} reservados`} />
          <Cifra titulo="Tiempo promedio en stock" valor={`${e.edadPromedio} días`} ayuda={e.vendidos30.autos > 0 ? `Vendiste ${e.vendidos30.autos} en 30 días${e.vendidos30.monto === null ? "" : e.vendidos30.sinPrecioReal > 0 ? ` (${enPesos(e.vendidos30.monto)} cobrados; a ${e.vendidos30.sinPrecioReal} les falta el precio real)` : ` (${enPesos(e.vendidos30.monto)} cobrados)`}` : "Sin ventas en los últimos 30 días"} />
        </dl>

        {e.enDolares.autos > 0 && <p className="text-[12px] leading-4 text-secundario">Además hay {e.enDolares.autos} auto(s) en dólares (USD {new Intl.NumberFormat("es-AR").format(e.enDolares.venta)} a lista): no se suman a los pesos.</p>}

        <div>
          <h3 className="mb-2 text-[13px] leading-[18px] font-medium">Cuánto llevan en stock</h3>
          <ul className="grid grid-cols-2 gap-2 lg:grid-cols-4">
            {e.tramos.map((t, i) => (
              <li key={t.nombre} className={`rounded-[8px] border px-3 py-2 ${i >= 2 && t.autos > 0 ? "border-atencion/40" : "border-linea"}`}>
                <p className="text-[12px] leading-4 text-secundario">{t.nombre}</p>
                <p className="text-[14px] leading-5 font-medium tabular-nums">
                  {t.autos} {t.autos === 1 ? "auto" : "autos"}
                </p>
                <p className="text-[12px] leading-4 text-secundario tabular-nums">{t.venta > 0 ? enPesos(t.venta) : "—"}</p>
              </li>
            ))}
          </ul>
          {e.ventaParada60 > 0 && <p className="mt-2 text-[13px] leading-[18px] text-atencion-texto">Tenés {enPesos(e.ventaParada60)} (a lista) en autos de más de 60 días: conviene bajarles el precio o moverlos.</p>}
        </div>

        {e.viejos.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-[13px] leading-[18px] font-medium">Los que más llevan</h3>
            <ul className="divide-y divide-linea rounded-[8px] border border-linea">
              {e.viejos.map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => irA("stock")} className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-x-4 px-3 py-2 text-left text-[13px] leading-[18px] hover:bg-lienzo focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tinta">
                    <span className="min-w-0 font-medium">{v.nombre}</span>
                    <span className="text-secundario tabular-nums">
                      {v.dias} días · {v.consultas === 0 ? "nadie preguntó" : `${v.consultas} consulta(s)`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {e.masConsultados.length > 0 && (
          <p className="text-[13px] leading-[18px] text-secundario">
            Por los que más preguntan: {e.masConsultados.map((x) => `${x.nombre} (${x.consultas})`).join(" · ")}
          </p>
        )}

        {falta.length > 0 && <p className="text-[13px] leading-[18px] text-secundario">Para vender mejor, falta cargar: {falta.join(", ")}.</p>}
      </div>
    </section>
  );
}
