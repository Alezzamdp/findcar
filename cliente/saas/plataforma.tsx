"use client";

import { useState } from "react";
import { api, Aviso, Boton, Campo, Cargando, fecha, Tarjeta, useDatos, useFormulario, Vacio } from "./ui";

interface Fila {
  id: string; slug: string; nombre: string; estado: string; plan: string; creadaEn: number; propietarioEmail: string | null; usuariosActivos: number;
  invitacionesPendientes: number; whatsappVerificado: boolean; ultimaActividad: number | null; usoMesUsd: number; usosMes: number; erroresIaMes: number;
  limiteMensualUsd: number | null; limiteDiarioUsd: number | null; bloquear: boolean | null;
}
interface Datos { agencias: Fila[]; precios: { modelo: string; entrada: number; salida: number }[] }

export function Plataforma() {
  const { datos, error, recargar } = useDatos<Datos>("/api/plataforma");
  const f = useFormulario();
  const [enlace, setEnlace] = useState<string | null>(null);
  const [n, setN] = useState({ nombre: "", slug: "", propietarioEmail: "", cuit: "" });
  const [limites, setLimites] = useState<Fila | null>(null);
  const [lim, setLim] = useState({ diarioUsd: "", mensualUsd: "", bloquear: true });
  const [precio, setPrecio] = useState({ modelo: "", entrada: "", salida: "" });

  const accion = (cuerpo: Record<string, unknown>, ok?: (d: Record<string, unknown>) => void) =>
    f.enviar(() => api<Record<string, unknown>>("/api/plataforma", cuerpo), (r) => { ok?.(r.datos); void recargar(); });

  if (error) return <Aviso tipo="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  const totalMes = datos.agencias.reduce((s, a) => s + a.usoMesUsd, 0);
  return (
    <>
      <h1 className="text-[24px] leading-8 font-medium">Agencias</h1>
      <p className="text-[13px] text-secundario">{datos.agencias.length} agencias · uso de IA estimado del mes: US$ {totalMes.toFixed(4)}. Aquí no se ven clientes ni conversaciones.</p>
      {f.error && <Aviso tipo="error">{f.error}</Aviso>}
      {enlace && <Aviso tipo="info">Agencia creada. Sin envío de correo configurado, manda este enlace de activación al propietario: <code className="break-all">{enlace}</code></Aviso>}

      <Tarjeta titulo="Nueva agencia">
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setEnlace(null); void accion({ accion: "alta", ...n }, (d) => { setEnlace(String(d.enlaceActivacion)); setN({ nombre: "", slug: "", propietarioEmail: "", cuit: "" }); }); }}>
          <Campo etiqueta="Nombre comercial" valor={n.nombre} alCambiar={(v) => setN({ ...n, nombre: v })} requerido />
          <Campo etiqueta="Identificador único" valor={n.slug} alCambiar={(v) => setN({ ...n, slug: v.toLowerCase() })} ayuda="Minúsculas, números y guiones" requerido />
          <Campo etiqueta="Correo del propietario" tipo="email" valor={n.propietarioEmail} alCambiar={(v) => setN({ ...n, propietarioEmail: v })} requerido />
          <Campo etiqueta="CUIT (opcional)" valor={n.cuit} alCambiar={(v) => setN({ ...n, cuit: v })} />
          <div><Boton tipo="submit" cargando={f.enviando}>Crear agencia</Boton></div>
        </form>
      </Tarjeta>

      <Tarjeta titulo="Todas las agencias">
        {datos.agencias.length === 0 ? <Vacio>Todavía no hay agencias.</Vacio> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-[13px]">
            <thead className="text-secundario"><tr><th className="py-2 pr-3 font-medium">Agencia</th><th className="pr-3 font-medium">Estado</th><th className="pr-3 font-medium">Usuarios</th><th className="pr-3 font-medium">WhatsApp</th><th className="pr-3 font-medium">IA del mes</th><th className="pr-3 font-medium">Actividad</th><th /></tr></thead>
            <tbody>{datos.agencias.map((a) => (
              <tr key={a.id} className="border-t border-linea align-top">
                <td className="py-2 pr-3"><span className="block font-medium">{a.nombre}</span><span className="text-secundario">{a.slug} · {a.propietarioEmail ?? "sin propietario"} · {a.plan}</span></td>
                <td className="pr-3">{a.estado}</td>
                <td className="pr-3">{a.usuariosActivos}{a.invitacionesPendientes > 0 && ` (+${a.invitacionesPendientes} inv.)`}</td>
                <td className="pr-3">{a.whatsappVerificado ? "Verificado" : "Sin configurar"}</td>
                <td className="pr-3">US$ {a.usoMesUsd.toFixed(4)}<span className="block text-secundario">{a.usosMes} usos{a.erroresIaMes > 0 && ` · ${a.erroresIaMes} errores`}{a.limiteMensualUsd != null && ` · límite ${a.limiteMensualUsd}`}</span></td>
                <td className="pr-3">{fecha(a.ultimaActividad)}</td>
                <td className="space-x-3 text-right whitespace-nowrap">
                  <button type="button" className="cursor-pointer underline" onClick={() => { setLimites(a); setLim({ diarioUsd: a.limiteDiarioUsd?.toString() ?? "", mensualUsd: a.limiteMensualUsd?.toString() ?? "", bloquear: a.bloquear ?? true }); }}>Límites</button>
                  <button type="button" className="cursor-pointer underline" onClick={async () => {
                    const suspender = a.estado === "activa";
                    if (suspender && !window.confirm(`¿Suspender ${a.nombre}? Nadie de esa agencia podrá entrar hasta que la reactives. No se borra nada.`)) return;
                    void accion({ accion: suspender ? "suspender" : "reactivar", agenciaId: a.id });
                  }}>{a.estado === "activa" ? "Suspender" : "Reactivar"}</button>
                </td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </Tarjeta>

      {limites && (
        <Tarjeta titulo={`Límites de IA · ${limites.nombre}`}>
          <form className="grid gap-4 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); void accion({ accion: "limites", agenciaId: limites.id, diarioUsd: lim.diarioUsd, mensualUsd: lim.mensualUsd, bloquear: lim.bloquear }, () => setLimites(null)); }}>
            <Campo etiqueta="Diario (US$)" valor={lim.diarioUsd} alCambiar={(v) => setLim({ ...lim, diarioUsd: v })} ayuda="Vacío = sin límite" />
            <Campo etiqueta="Mensual (US$)" valor={lim.mensualUsd} alCambiar={(v) => setLim({ ...lim, mensualUsd: v })} ayuda="Vacío = sin límite" />
            <label className="flex items-center gap-2 self-end text-[13px]"><input type="checkbox" checked={lim.bloquear} onChange={(e) => setLim({ ...lim, bloquear: e.target.checked })} /> Bloquear al llegar</label>
            <div className="flex gap-2"><Boton tipo="submit" cargando={f.enviando}>Guardar</Boton><Boton secundario alClic={() => setLimites(null)}>Cancelar</Boton></div>
          </form>
        </Tarjeta>
      )}

      <Tarjeta titulo="Precios de modelos (US$ por millón de tokens)">
        <p className="mb-3 text-[12px] text-secundario">El costo mostrado es una estimación con estos precios. Un modelo sin precio queda sin costo y se marca. Cárgalos desde la tarifa oficial del proveedor.</p>
        {datos.precios.length > 0 && <ul className="mb-3 text-[13px]">{datos.precios.map((p) => <li key={p.modelo}>{p.modelo}: entrada {p.entrada} · salida {p.salida}</li>)}</ul>}
        <form className="grid gap-4 sm:grid-cols-4" onSubmit={(e) => { e.preventDefault(); void accion({ accion: "precio", ...precio }, () => setPrecio({ modelo: "", entrada: "", salida: "" })); }}>
          <Campo etiqueta="Modelo" valor={precio.modelo} alCambiar={(v) => setPrecio({ ...precio, modelo: v })} requerido />
          <Campo etiqueta="Entrada" valor={precio.entrada} alCambiar={(v) => setPrecio({ ...precio, entrada: v })} requerido />
          <Campo etiqueta="Salida" valor={precio.salida} alCambiar={(v) => setPrecio({ ...precio, salida: v })} requerido />
          <div className="self-end"><Boton tipo="submit" cargando={f.enviando}>Guardar precio</Boton></div>
        </form>
      </Tarjeta>
    </>
  );
}
