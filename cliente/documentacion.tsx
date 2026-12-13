"use client";

import { useCallback, useEffect, useState } from "react";
import { ESTADOS_DOC, resumirDocumentacion, type DocumentoVehiculo, type EstadoDoc, type TipoDocumento } from "@/lib/documentacion";
import { confirmar } from "./confirmaciones";
import { useResponsables } from "./responsable";

// Documentación de cada auto. Es un registro MANUAL: no consulta ningún registro oficial ni proveedor. El costo solo se ve
// (y se carga) con permiso de gastos: para los demás la API lo devuelve vacío y el campo no se muestra.

const CAMPO = "h-9 w-full rounded-[8px] border border-linea bg-white px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-tinta/10 max-lg:min-h-11";
const NOMBRE_CATEGORIA = { legal: "Para transferir", opcional: "Opcionales", comercial: "Comerciales" } as const;

interface Respuesta { catalogo: TipoDocumento[]; documentos: DocumentoVehiculo[] }

export function useDocumentacion(vehiculoId: string) {
  const [d, setD] = useState<Respuesta | null>(null);
  const recargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/documentacion?vehiculo=${encodeURIComponent(vehiculoId)}`, { cache: "no-store" });
      if (r.ok) setD((await r.json()) as Respuesta);
    } catch {
      // Sin red: queda lo que había.
    }
  }, [vehiculoId]);
  useEffect(() => {
    void recargar();
  }, [recargar]);
  return { d, recargar };
}

export function BloqueDocumentacion({ vehiculoId, puedeVerGastos }: { vehiculoId: string; puedeVerGastos: boolean }) {
  const { d, recargar } = useDocumentacion(vehiculoId);
  const { datos: equipo } = useResponsables();
  if (!d) return null;
  const resumen = resumirDocumentacion(d.documentos);
  const titulo = { completa: "Documentación completa", incompleta: "Documentación incompleta", sin_iniciar: "Documentación sin iniciar" }[resumen.estado];
  return (
    <section aria-label="Documentación" className="flex flex-col gap-3 border-t border-linea py-4">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-[13px] leading-[18px] font-medium">{titulo}</h3>
        <p className="text-[12px] leading-4 text-secundario">
          Registro manual: no consulta ningún registro oficial. Los requisitos legales dependen de la jurisdicción; confirmalos con tu gestor.
        </p>
      </div>
      {(["legal", "opcional", "comercial"] as const).map((cat) => (
        <div key={cat} className="flex flex-col gap-2">
          <h4 className="text-[12px] leading-4 text-secundario">{NOMBRE_CATEGORIA[cat]}</h4>
          {d.catalogo
            .filter((t) => t.categoria === cat)
            .map((t) => (
              <Fila key={t.id} tipo={t} doc={d.documentos.find((x) => x.tipo === t.id)} vehiculoId={vehiculoId} equipo={equipo?.equipo ?? []} puedeVerGastos={puedeVerGastos} alGuardar={recargar} />
            ))}
        </div>
      ))}
    </section>
  );
}

function Fila({ tipo, doc, vehiculoId, equipo, puedeVerGastos, alGuardar }: { tipo: TipoDocumento; doc?: DocumentoVehiculo; vehiculoId: string; equipo: { usuarioId: string; nombre: string }[]; puedeVerGastos: boolean; alGuardar: () => Promise<void> }) {
  const [abierto, setAbierto] = useState(false);
  const [proveedor, setProveedor] = useState(doc?.proveedor ?? "");
  const [resultado, setResultado] = useState(doc?.resultado ?? "");
  const [costo, setCosto] = useState(doc?.costo == null ? "" : String(doc.costo));
  const estado = doc?.estado ?? "pendiente";

  const guardar = async (cambio: Record<string, unknown>) => {
    const r = await fetch("/api/documentacion", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ vehiculoId, tipo: tipo.id, ...cambio }) });
    const x = (await r.json().catch(() => null)) as { error?: string } | null;
    if (!r.ok) confirmar(x?.error ?? "No se pudo guardar", { tono: "error" });
    else confirmar("Guardado");
    await alGuardar();
  };

  return (
    <div className="flex flex-col gap-2 rounded-[8px] border border-linea p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" onClick={() => setAbierto(!abierto)} aria-expanded={abierto} className="cursor-pointer text-left text-[13px] leading-[18px] font-medium">
          {tipo.nombre}
        </button>
        <select aria-label={`Estado de ${tipo.nombre}`} value={estado} onChange={(e) => void guardar({ estado: e.target.value as EstadoDoc })} className="h-9 rounded-[8px] border border-linea bg-white px-2 text-[13px] max-lg:min-h-11">
          {ESTADOS_DOC.map((e) => (
            <option key={e.id} value={e.id}>
              {e.nombre}
            </option>
          ))}
        </select>
      </div>
      {abierto && (
        <div className="flex flex-col gap-2 text-[12px] leading-4 text-secundario">
          <p>{tipo.nota}{tipo.verificado ? "" : " (Requisito sin verificar con fuente oficial.)"}</p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              Proveedor o gestor
              <input value={proveedor} onChange={(e) => setProveedor(e.target.value)} className={CAMPO} />
            </label>
            <label className="flex flex-col gap-1">
              Responsable
              <select value={doc?.responsableId ?? ""} onChange={(e) => void guardar({ responsableId: e.target.value || null })} className={CAMPO}>
                <option value="">Sin asignar</option>
                {equipo.map((u) => (
                  <option key={u.usuarioId} value={u.usuarioId}>
                    {u.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              Resultado u observaciones
              <input value={resultado} onChange={(e) => setResultado(e.target.value)} className={CAMPO} />
            </label>
            {puedeVerGastos && (
              <label className="flex flex-col gap-1">
                Costo del trámite
                <input value={costo} onChange={(e) => setCosto(e.target.value)} inputMode="numeric" className={CAMPO} />
              </label>
            )}
          </div>
          <button type="button" onClick={() => void guardar({ proveedor, resultado, ...(puedeVerGastos ? { costo: costo.trim() === "" ? null : costo } : {}) })} className="h-9 w-fit cursor-pointer rounded-[8px] border border-linea bg-white px-3.5 text-[13px] font-medium text-tinta hover:bg-lienzo max-lg:min-h-11">
            Guardar
          </button>
          {doc?.solicitadoEn && <p>Pedido el {new Date(doc.solicitadoEn).toLocaleDateString("es-AR")}{doc.resultadoEn ? ` · resultado el ${new Date(doc.resultadoEn).toLocaleDateString("es-AR")}` : ""}</p>}
        </div>
      )}
    </div>
  );
}

/** Documentación de todos los autos de la agencia, para avisar en la lista de Stock. */
export function useDocumentacionAgencia(version: unknown) {
  const [docs, setDocs] = useState<DocumentoVehiculo[]>([]);
  useEffect(() => {
    let vivo = true;
    fetch("/api/documentacion", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((x: Respuesta | null) => vivo && x && setDocs(x.documentos))
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [version]);
  return docs;
}

/** Texto corto para la lista: null si está completa. */
export function avisoDocumentacion(docs: DocumentoVehiculo[], vehiculoId: string): string | null {
  const r = resumirDocumentacion(docs.filter((d) => d.vehiculoId === vehiculoId));
  if (r.estado === "completa") return null;
  const n = r.legalesPendientes.length + r.legalesObservados.length;
  return r.legalesObservados.length > 0 ? `Documentación con observaciones` : `Faltan ${n} papeles`;
}
