import { Car, CreditCard, Repeat, ShieldCheck } from "lucide-react";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { condicionesPorAnio, enPesos, planFinanciacion } from "@/lib/financiacion";
import { nombreVehiculo, precioVehiculo, type Vehiculo } from "@/lib/vehiculos";

// La web pública de una agencia de autos, en el mismo molde que la del estudio de ejemplo: promesa y una sola
// acción arriba (la portada), confianza en una tira, lo que vendés con precio a la vista, cómo funciona, las
// dudas y una barra fija en el celular. Solo muestra lo que es público: autos disponibles con foto, año,
// kilómetros y precio. La patente, el chasis, el costo, el historial y lo que gana la agencia no salen de acá.

const km = (n: number | null) => (n === null ? null : `${new Intl.NumberFormat("es-AR").format(n)} km`);

const PASOS: [string, string][] = [
  ["Elegís el auto", "Mirás los autos disponibles y nos escribís por WhatsApp por el que te interesa."],
  ["Lo ves en persona", "Coordinamos una visita para que lo veas y lo pruebes. El precio final lo confirma el vendedor."],
  ["Definimos cómo pagarlo", "Contado, financiación en pesos o tu usado como parte de pago. Te armamos la cuenta antes de decidir."],
  ["Lo retirás", "Cerramos los papeles y te llevás el auto."],
];

const PREGUNTAS: [string, string][] = [
  ["¿Aceptan mi auto en parte de pago?", "Sí, recibimos permutas. El valor de tu auto lo define el vendedor cuando lo ve; por WhatsApp te orientamos con lo que necesitamos saber."],
  ["¿Cómo es la financiación?", "Cuotas fijas en pesos, hasta el 60 % del valor según el año del auto, con plazos de 6 a 36 cuotas. Es una estimación sujeta a aprobación."],
  ["¿Los precios son finales?", "Son precios de lista. El precio final y la forma de pago los confirma el vendedor."],
  ["¿Puedo ver el auto antes de decidir?", "Claro, coordinamos una visita. Escribinos y te proponemos día y hora."],
];

/** Los años que se muestran en la tabla de financiación: uno por cada tramo de la tabla de CreditCar. */
const TRAMOS: [string, number][] = [
  ["2021 a 2026", 2021],
  ["2017 a 2020", 2018],
  ["2014 a 2016", 2015],
  ["2011 a 2013", 2012],
];

function Tarjeta({ v, numero }: { v: Vehiculo; numero: string | null }) {
  const plan = v.moneda === "ARS" ? planFinanciacion(v.anio, v.precio) : null;
  const datos = [v.anio ? String(v.anio) : null, km(v.km), v.color].filter(Boolean).join(" · ");
  const enlace = enlaceWhatsApp(numero, `Hola, quiero consultar por el ${nombreVehiculo(v)} (${v.codigo}).`);
  return (
    <li className="flex w-[78vw] max-w-[340px] shrink-0 snap-start flex-col overflow-hidden rounded-[14px] border border-linea bg-white sm:w-auto sm:max-w-none sm:shrink">
      {v.fotos[0] ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/vehiculos/foto/${v.fotos[0]}`} alt={nombreVehiculo(v)} loading="lazy" className="aspect-[4/3] w-full object-cover" />
      ) : (
        <div aria-hidden className="flex aspect-[4/3] w-full items-center justify-center bg-lienzo text-secundario">
          <Car className="size-10" strokeWidth={1.25} />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-1 p-4">
        <h3 className="text-[16px] leading-6 font-medium">{nombreVehiculo(v)}</h3>
        {datos && <p className="text-[13px] leading-[18px] text-secundario">{datos}</p>}
        <p className="mt-1 text-[22px] leading-7 font-medium tabular-nums">{precioVehiculo(v)}</p>
        {plan && (
          <p className="text-[12px] leading-4 text-secundario">
            Anticipo {enPesos(plan.anticipo)} + {plan.cuotas} cuotas de {enPesos(plan.cuota)}
          </p>
        )}
        <a
          href={enlace ?? "#contacto"}
          {...(enlace ? { target: "_blank", rel: "noopener" } : {})}
          className="mt-3 inline-flex min-h-11 items-center justify-center rounded-full bg-marca px-5 text-[14px] font-medium text-white transition-opacity duration-150 ease-out hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta"
        >
          Consultar por WhatsApp
        </a>
      </div>
    </li>
  );
}

export function WebAgencia({ vehiculos, numero, nombre }: { vehiculos: Vehiculo[]; numero: string | null; nombre: string }) {
  const disponibles = vehiculos.filter((v) => v.estado === "disponible");
  const destacados = disponibles.slice(0, 6);
  const enlaceGeneral = enlaceWhatsApp(numero, "Hola, quiero consultar por un auto.");
  const cta = enlaceGeneral ?? "#contacto";
  const externo = enlaceGeneral ? ({ target: "_blank", rel: "noopener" } as const) : {};
  const maxCuotas = Math.max(...TRAMOS.map(([, a]) => condicionesPorAnio(a)?.plazoMax ?? 0));

  return (
    <div className="bg-lienzo pb-24 text-tinta sm:pb-0">
      {/* Confianza apenas se entra: lo que de verdad hay */}
      <ul aria-label="Por qué elegirnos" className="mx-auto grid max-w-[1100px] grid-cols-2 gap-3 px-5 py-8 lg:grid-cols-4">
        {[
          [`${disponibles.length}`, disponibles.length === 1 ? "auto disponible" : "autos disponibles"],
          [`Hasta ${maxCuotas}`, "cuotas fijas en pesos"],
          ["Permutas", "recibimos tu usado"],
          ["WhatsApp", "te contestamos al momento"],
        ].map(([t, d]) => (
          <li key={t} className="rounded-[12px] border border-linea bg-white px-4 py-3">
            <b className="block text-[18px] leading-6 font-medium">{t}</b>
            <span className="text-[13px] leading-[18px] text-secundario">{d}</span>
          </li>
        ))}
      </ul>

      <section id="autos" className="mx-auto max-w-[1100px] px-5 py-8">
        <p className="etiqueta-mono text-secundario">Autos disponibles</p>
        <h2 className="mt-1 text-[26px] leading-8 font-medium tracking-[-0.01em]">Elegí el tuyo, con el precio a la vista</h2>
        {destacados.length === 0 ? (
          <p className="mt-4 text-[14px] leading-5 text-secundario">Por ahora no hay autos cargados. Escribinos y te contamos qué entra esta semana.</p>
        ) : (
          <ul className="-mx-5 mt-5 flex snap-x gap-3 overflow-x-auto px-5 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:overflow-visible sm:px-0 lg:grid-cols-3">
            {destacados.map((v) => (
              <Tarjeta key={v.id} v={v} numero={numero} />
            ))}
          </ul>
        )}
        <p className="mt-4">
          <a href="/catalogo" className="inline-flex min-h-11 items-center text-[14px] font-medium underline underline-offset-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta">
            Ver el catálogo completo
          </a>
        </p>
      </section>

      <section id="financiacion" className="mx-auto max-w-[1100px] px-5 py-8">
        <p className="etiqueta-mono text-secundario">Financiación</p>
        <h2 className="mt-1 text-[26px] leading-8 font-medium tracking-[-0.01em]">Cuotas fijas en pesos</h2>
        <p className="mt-2 max-w-[40rem] text-[14px] leading-5 text-secundario">
          Cuánto podés financiar y en cuántas cuotas depende del año del auto. Son valores de referencia: la cuota y la aprobación las confirma el vendedor.
        </p>
        <div className="mt-4 overflow-x-auto rounded-[12px] border border-linea bg-white">
          <table className="w-full text-left text-[14px] leading-5">
            <thead className="text-[12px] leading-4 text-secundario">
              <tr>
                <th className="px-3 py-2.5 sm:px-4 font-normal">Año del auto</th>
                <th className="px-3 py-2.5 sm:px-4 font-normal">Financiás hasta</th>
                <th className="px-3 py-2.5 sm:px-4 font-normal">Cuotas</th>
                <th className="px-3 py-2.5 sm:px-4 font-normal">Tasa anual</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-linea tabular-nums">
              {TRAMOS.map(([etiqueta, anio]) => {
                const c = condicionesPorAnio(anio)!;
                return (
                  <tr key={etiqueta}>
                    <td className="px-3 py-2.5 sm:px-4 font-medium">{etiqueta}</td>
                    <td className="px-3 py-2.5 sm:px-4">{c.maximoFinanciar} % del valor</td>
                    <td className="px-3 py-2.5 sm:px-4">
                      {c.plazoMin} a {c.plazoMax}
                    </td>
                    <td className="px-3 py-2.5 sm:px-4">{c.tasaAnual} %</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section id="como-comprar" className="mx-auto max-w-[1100px] px-5 py-8">
        <p className="etiqueta-mono text-secundario">Cómo comprar</p>
        <h2 className="mt-1 text-[26px] leading-8 font-medium tracking-[-0.01em]">De elegir el auto a llevártelo</h2>
        <ol className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {PASOS.map(([t, d], i) => (
            <li key={t} className="rounded-[12px] border border-linea bg-white p-4">
              <span className="etiqueta-mono text-secundario">{String(i + 1).padStart(2, "0")}</span>
              <b className="mt-1 block text-[15px] leading-5 font-medium">{t}</b>
              <span className="mt-1 block text-[13px] leading-[18px] text-secundario">{d}</span>
            </li>
          ))}
        </ol>
        <ul className="mt-4 grid gap-3 sm:grid-cols-3">
          {[
            [Repeat, "Permutas", "Tu usado como parte de pago."],
            [CreditCard, "Financiación", "Cuotas fijas en pesos, sujetas a aprobación."],
            [ShieldCheck, "Precio claro", "Precio de lista a la vista; el final lo confirma el vendedor."],
          ].map(([Icono, t, d]) => {
            const I = Icono as typeof Repeat;
            return (
              <li key={t as string} className="flex gap-3 rounded-[12px] border border-linea bg-white p-4">
                <I aria-hidden className="mt-0.5 size-5 shrink-0 text-marca" strokeWidth={1.75} />
                <span>
                  <b className="block text-[14px] leading-5 font-medium">{t as string}</b>
                  <span className="text-[13px] leading-[18px] text-secundario">{d as string}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      <section id="preguntas" className="mx-auto max-w-[1100px] px-5 py-8">
        <p className="etiqueta-mono text-secundario">Preguntas frecuentes</p>
        <h2 className="mt-1 text-[26px] leading-8 font-medium tracking-[-0.01em]">Lo que más nos preguntan</h2>
        <div className="mt-4 divide-y divide-linea rounded-[12px] border border-linea bg-white">
          {PREGUNTAS.map(([p, r]) => (
            <details key={p} className="group px-4 py-3">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] leading-5 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta">
                {p}
                <span aria-hidden className="text-secundario transition-transform duration-150 group-open:rotate-45">+</span>
              </summary>
              <p className="pb-1 text-[14px] leading-5 text-secundario">{r}</p>
            </details>
          ))}
        </div>
        <div className="mt-8 flex flex-col items-start gap-3 rounded-[14px] bg-tinta px-5 py-6 text-white">
          <h2 className="text-[22px] leading-7 font-medium">¿Te interesa alguno?</h2>
          <p className="text-[14px] leading-5 opacity-80">Escribinos por WhatsApp y {nombre} te contesta al momento.</p>
          <a href={cta} {...externo} className="inline-flex min-h-11 items-center rounded-full bg-marca px-6 text-[14px] font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
            Escribir por WhatsApp
          </a>
        </div>
      </section>

      {/* La barra fija del celular: lo que más se toca, siempre a mano */}
      <nav aria-label="Acciones rápidas" className="fixed inset-x-0 bottom-0 z-30 border-t border-linea bg-white/95 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] backdrop-blur sm:hidden">
        <div className="mx-auto grid max-w-[520px] grid-cols-2 gap-3">
          <a href="/catalogo" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-linea text-[14px] font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta">
            <Car aria-hidden className="size-4" strokeWidth={1.75} />
            Catálogo
          </a>
          <a href={cta} {...externo} className="inline-flex min-h-11 items-center justify-center rounded-full bg-marca text-[14px] font-medium text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta">
            WhatsApp
          </a>
        </div>
      </nav>
    </div>
  );
}
