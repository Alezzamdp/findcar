"use client";

import { useState, type FormEvent } from "react";
import { ENTRADA } from "../configuracion/controles";
import { nombreRol } from "./cuenta";
import { api, Aviso, Boton, Campo, Cargando, fecha, Tarjeta, useDatos, useFormulario, Vacio } from "./ui";

interface DatosEquipo {
  integrantes: { usuarioId: string; email: string; nombre: string; rol: string; activa: boolean; desde: number; ultimaActividad: number | null; esYo: boolean }[];
  invitaciones: { id: string; email: string; rol: string; tipo: string; estado: string; creadaEn: number; expiraEn: number; envios: number }[];
  puedeGestionarPropietarios: boolean;
}

export function Equipo() {
  const { datos, error, recargar } = useDatos<DatosEquipo>("/api/equipo");
  const [email, setEmail] = useState("");
  const [rol, setRol] = useState("vendedor");
  const [enlace, setEnlace] = useState<string | null>(null);
  const f = useFormulario();
  const accion = async (cuerpo: Record<string, unknown>, ok?: (d: Record<string, unknown>) => void) => {
    await f.enviar(
      () => api<Record<string, unknown>>("/api/equipo", cuerpo),
      (r) => {
        ok?.(r.datos);
        void recargar();
      },
    );
  };
  const invitar = (e: FormEvent) => {
    e.preventDefault();
    setEnlace(null);
    void accion({ accion: "invitar", email, rol }, (d) => {
      setEnlace(String(d.enlace));
      setEmail("");
    });
  };
  if (error) return <Aviso tipo="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  const roles = datos.puedeGestionarPropietarios ? ["vendedor", "administrador", "propietario"] : ["vendedor", "administrador"];
  return (
    <>
      <h1 className="text-[24px] leading-8 font-medium">Equipo</h1>
      {f.error && <Aviso tipo="error">{f.error}</Aviso>}
      <Tarjeta titulo="Invitar a alguien">
        <form onSubmit={invitar} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1"><Campo etiqueta="Correo" tipo="email" valor={email} alCambiar={setEmail} requerido /></div>
          <label className="block">
            <span className="block text-[13px] font-medium">Rol</span>
            <select className={`${ENTRADA} mt-1.5`} value={rol} onChange={(e) => setRol(e.target.value)}>
              {roles.map((r) => <option key={r} value={r}>{nombreRol(r)}</option>)}
            </select>
          </label>
          <Boton tipo="submit" cargando={f.enviando}>Crear invitación</Boton>
        </form>
        {enlace && (
          <div className="mt-3"><Aviso tipo="info">
            Todavía no hay envío de correo configurado: copia este enlace y mándaselo a la persona (vence en 7 días): <br /><code className="break-all">{enlace}</code>
          </Aviso></div>
        )}
      </Tarjeta>
      <Tarjeta titulo={`Integrantes (${datos.integrantes.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead className="text-secundario"><tr><th className="py-2 pr-3 font-medium">Persona</th><th className="pr-3 font-medium">Rol</th><th className="pr-3 font-medium">Estado</th><th className="pr-3 font-medium">Última actividad</th><th /></tr></thead>
            <tbody>
              {datos.integrantes.map((i) => (
                <tr key={i.usuarioId} className="border-t border-linea">
                  <td className="py-2 pr-3"><span className="block font-medium">{i.nombre || i.email}{i.esYo && " (tú)"}</span><span className="text-secundario">{i.email}</span></td>
                  <td className="pr-3">
                    {i.esYo ? nombreRol(i.rol) : (
                      <select aria-label={`Rol de ${i.email}`} className="h-8 rounded-[6px] border border-linea bg-white px-2" value={i.rol} onChange={(e) => void accion({ accion: "rol", usuarioId: i.usuarioId, rol: e.target.value })}>
                        {["vendedor", "administrador", "propietario"].map((r) => <option key={r} value={r} disabled={r === "propietario" && !datos.puedeGestionarPropietarios}>{nombreRol(r)}</option>)}
                      </select>
                    )}
                  </td>
                  <td className="pr-3">{i.activa ? "Activo" : "Suspendido"}</td>
                  <td className="pr-3">{fecha(i.ultimaActividad)}</td>
                  <td className="text-right">
                    {!i.esYo && (
                      <button type="button" className="cursor-pointer underline" onClick={async () => {
                        if (i.activa && !window.confirm(`¿Suspender a ${i.email}? No podrá entrar a la agencia hasta que la reactives.`)) return;
                        void accion({ accion: i.activa ? "suspender" : "reactivar", usuarioId: i.usuarioId });
                      }}>{i.activa ? "Suspender" : "Reactivar"}</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Tarjeta>
      <Tarjeta titulo="Invitaciones">
        {datos.invitaciones.length === 0 ? <Vacio>No hay invitaciones.</Vacio> : (
          <ul className="flex flex-col divide-y divide-linea text-[13px]">
            {datos.invitaciones.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span><span className="font-medium">{v.email}</span> · {nombreRol(v.rol)} · <span className="text-secundario">{v.estado} · vence {fecha(v.expiraEn)} · envíos {v.envios}</span></span>
                {(v.estado === "pendiente" || v.estado === "vencida") && (
                  <span className="flex gap-3">
                    <button type="button" className="cursor-pointer underline" onClick={() => void accion({ accion: "reenviar", id: v.id }, (d) => setEnlace(String(d.enlace)))}>Nuevo enlace</button>
                    <button type="button" className="cursor-pointer underline" onClick={() => void accion({ accion: "revocar", id: v.id })}>Cancelar</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </>
  );
}

interface FichaAgencia { nombre: string; nombreLegal: string | null; cuit: string | null; direccion: string | null; telefono: string | null; emailContacto: string | null; pais: string; idioma: string; zonaHoraria: string; estado: string; plan: string; slug: string }

export function DatosDeAgencia() {
  const { datos, error } = useDatos<{ agencia: FichaAgencia }>("/api/agencia");
  if (error) return <Aviso tipo="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  return <FormularioAgencia inicial={datos.agencia} />;
}

function FormularioAgencia({ inicial }: { inicial: FichaAgencia }) {
  const [v, setV] = useState({
    nombre: inicial.nombre, nombreLegal: inicial.nombreLegal ?? "", cuit: inicial.cuit ?? "", direccion: inicial.direccion ?? "", telefono: inicial.telefono ?? "",
    emailContacto: inicial.emailContacto ?? "", pais: inicial.pais, idioma: inicial.idioma, zonaHoraria: inicial.zonaHoraria,
  });
  const f = useFormulario();
  const campo = (k: keyof typeof v, etiqueta: string, ayuda?: string) => <Campo etiqueta={etiqueta} valor={v[k]} alCambiar={(x) => setV({ ...v, [k]: x })} ayuda={ayuda} />;
  return (
    <>
      <h1 className="text-[24px] leading-8 font-medium">Datos de la agencia</h1>
      <Tarjeta>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void f.enviar(() => api("/api/agencia", v, "PATCH"), () => f.setMensaje("Guardado")); }}>
          {campo("nombre", "Nombre comercial")}
          {campo("nombreLegal", "Razón social")}
          {campo("cuit", "CUIT", "Formato 20-12345678-9")}
          {campo("telefono", "Teléfono")}
          {campo("emailContacto", "Correo de contacto")}
          {campo("direccion", "Dirección")}
          {campo("pais", "País", "Código de dos letras, por ejemplo AR")}
          {campo("idioma", "Idioma")}
          {campo("zonaHoraria", "Zona horaria", "Por ejemplo America/Argentina/Buenos_Aires")}
          <p className="text-[12px] text-secundario sm:col-span-2">Identificador: {inicial.slug} · Plan: {inicial.plan} · Estado: {inicial.estado} (los cambia la plataforma).</p>
          {f.error && <div className="sm:col-span-2"><Aviso tipo="error">{f.error}</Aviso></div>}
          {f.mensaje && <div className="sm:col-span-2"><Aviso tipo="ok">{f.mensaje}</Aviso></div>}
          <div><Boton tipo="submit" cargando={f.enviando}>Guardar</Boton></div>
        </form>
      </Tarjeta>
    </>
  );
}

interface DatosUso {
  estado: { diaUsd: number; mesUsd: number; limiteDiarioUsd: number | null; limiteMensualUsd: number | null; bloquear: boolean; alertaPct: number; enAlerta: boolean; superado: boolean; sinPrecio: number };
  usos: { ts: number; modelo: string; operacion: string; entrada: number; salida: number; costeUsd: number; costeConocido: boolean; resultado: string }[];
}

export function UsoIa() {
  const { datos, error } = useDatos<DatosUso>("/api/uso-ia");
  if (error) return <Aviso tipo="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  const e = datos.estado;
  const lim = (n: number | null) => (n == null ? "sin límite" : `US$ ${n}`);
  return (
    <>
      <h1 className="text-[24px] leading-8 font-medium">Uso de IA</h1>
      <p className="text-[13px] text-secundario">Los tokens son los que informa el proveedor. El costo es una <strong>estimación</strong> con los precios que carga la plataforma.</p>
      {e.superado && <Aviso tipo="error">Límite alcanzado{e.bloquear ? ": el asistente dejó de responder." : " (solo aviso, no bloquea)."}</Aviso>}
      {!e.superado && e.enAlerta && <Aviso tipo="info">Superaste el {e.alertaPct}% de tu límite.</Aviso>}
      {e.sinPrecio > 0 && <Aviso tipo="info">{e.sinPrecio} usos de este mes no tienen precio cargado: su costo no está contado.</Aviso>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Tarjeta titulo="Hoy"><p className="text-[20px]">US$ {e.diaUsd.toFixed(4)}</p><p className="text-[12px] text-secundario">Límite: {lim(e.limiteDiarioUsd)}</p></Tarjeta>
        <Tarjeta titulo="Este mes"><p className="text-[20px]">US$ {e.mesUsd.toFixed(4)}</p><p className="text-[12px] text-secundario">Límite: {lim(e.limiteMensualUsd)}</p></Tarjeta>
      </div>
      <Tarjeta titulo="Últimos usos">
        {datos.usos.length === 0 ? <Vacio>Todavía no hay usos registrados.</Vacio> : (
          <div className="overflow-x-auto"><table className="w-full text-left text-[13px]">
            <thead className="text-secundario"><tr><th className="py-2 font-medium">Fecha</th><th className="font-medium">Modelo</th><th className="font-medium">Tokens (ent./sal.)</th><th className="font-medium">Costo est.</th><th className="font-medium">Resultado</th></tr></thead>
            <tbody>{datos.usos.map((u, i) => (
              <tr key={i} className="border-t border-linea"><td className="py-2">{fecha(u.ts)}</td><td>{u.modelo}</td><td>{u.entrada} / {u.salida}</td><td>{u.costeConocido ? `US$ ${u.costeUsd.toFixed(5)}` : "sin precio"}</td><td>{u.resultado}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Tarjeta>
    </>
  );
}
