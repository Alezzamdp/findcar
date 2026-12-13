import type { Metadata } from "next";
import { Car } from "lucide-react";
import { connection } from "next/server";
import { MarcaNegocio } from "@/app/marca";
import { SelectorTema } from "@/cliente/selector-tema";
import { leerCatalogoPublico } from "@/lib/bd";
import { enlaceWhatsApp } from "@/lib/configuracion";
import { configuracionParaPintar } from "@/lib/configuracion-servidor";
import { cifrasDeLaWeb } from "@/lib/numero-web";
import { enPesos, planFinanciacion, resumenCondiciones } from "@/lib/financiacion";
import { nombreVehiculo, precioVehiculo } from "@/lib/vehiculos";

// El catálogo para los clientes: solo los autos disponibles, con sus fotos, año, kilómetros y precio.
// El historial de cada auto (titulares, choques, services…), la patente y el chasis son del dueño y
// no salen nunca de aquí.

export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const c = await configuracionParaPintar();
  return { title: `Catálogo · ${c.negocio.nombre}`, description: `Autos disponibles en ${c.negocio.nombre}.` };
}

const km = (n: number | null) => (n === null ? null : `${new Intl.NumberFormat("es-AR").format(n)} km`);

export default async function Catalogo() {
  await connection();
  const [c, vehiculos] = await Promise.all([configuracionParaPintar(), leerCatalogoPublico()]);
  const disponibles = vehiculos.filter((v) => v.estado === "disponible");
  const numero = cifrasDeLaWeb();

  return (
    <main className="min-h-screen bg-lienzo text-tinta">
      <header className="border-b border-linea bg-white">
        <div className="mx-auto flex max-w-[1100px] items-center justify-between gap-4 px-5 py-4">
          <MarcaNegocio nombre={c.negocio.nombre} logoUrl={c.negocio.logoUrl} fondo="claro" />
          <SelectorTema className="text-secundario hover:bg-lienzo hover:text-tinta" />
        </div>
      </header>

      <div className="mx-auto max-w-[1100px] px-5 py-8">
        <h1 className="text-[28px] leading-9 font-medium tracking-[-0.01em]">Autos disponibles</h1>
        <p className="mt-1 text-[14px] leading-5 text-secundario">
          {disponibles.length === 0 ? "Por ahora no hay autos cargados." : `${disponibles.length} ${disponibles.length === 1 ? "auto" : "autos"} · consultanos por WhatsApp`}
        </p>

        <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {disponibles.map((v) => {
            const enlace = enlaceWhatsApp(numero, `Hola, quiero consultar por el ${nombreVehiculo(v)} (${v.codigo}).`);
            const datos = [v.anio ? String(v.anio) : null, km(v.km), v.color].filter(Boolean).join(" · ");
            return (
              <li key={v.id} className="flex flex-col overflow-hidden rounded-[14px] border border-linea bg-white">
                {v.fotos[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`/api/vehiculos/foto/${v.fotos[0]}`} alt={nombreVehiculo(v)} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                ) : (
                  <div aria-hidden className="flex aspect-[4/3] w-full items-center justify-center bg-lienzo text-secundario">
                    <Car className="size-10" strokeWidth={1.25} />
                  </div>
                )}
                <div className="flex flex-1 flex-col gap-1 p-4">
                  <h2 className="text-[16px] leading-6 font-medium">{nombreVehiculo(v)}</h2>
                  {datos && <p className="text-[13px] leading-[18px] text-secundario">{datos}</p>}
                  <p className="mt-2 text-[20px] leading-7 font-medium tabular-nums">{precioVehiculo(v)}</p>
                  {v.moneda === "ARS" && planFinanciacion(v.anio, v.precio) ? (
                    <p className="text-[12px] leading-4 text-secundario">
                      Financiado: anticipo {enPesos(planFinanciacion(v.anio, v.precio)!.anticipo)} + {planFinanciacion(v.anio, v.precio)!.cuotas} cuotas de{" "}
                      {enPesos(planFinanciacion(v.anio, v.precio)!.cuota)}. Estimado, sujeto a aprobación.
                    </p>
                  ) : (
                    resumenCondiciones(v.anio) && <p className="text-[12px] leading-4 text-secundario">Financiá {resumenCondiciones(v.anio)}. Sujeto a aprobación.</p>
                  )}
                  {enlace && (
                    <a
                      href={enlace}
                      target="_blank"
                      rel="noopener"
                      className="mt-3 inline-flex h-10 items-center justify-center rounded-[8px] bg-tinta px-4 text-[14px] font-medium text-white transition-colors duration-150 ease-out hover:bg-black focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-tinta"
                    >
                      Consultar por WhatsApp
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        <p className="mt-8 text-[12px] leading-4 text-secundario">Precios de lista, sujetos a confirmación del vendedor. Las fotos pueden ser ilustrativas del modelo. Fotos: Toyota Argentina, Volkswagen Argentina y Wikimedia Commons (Just a Man y Maxi-Napo-99, CC BY 4.0).</p>
      </div>
    </main>
  );
}
