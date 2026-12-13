"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Building2, LayoutDashboard, LogOut, MessagesSquare, Repeat, Shield, Sparkles, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Logotipo } from "./logo";
import { api, Aviso, Boton, CajaAcceso, Cargando, Tarjeta, Vacio, useDatos } from "./ui";

interface Yo {
  perfil: { id: string; email: string; nombre: string; esPlataforma: boolean };
  agencias: { id: string; nombre: string; rol: string; estado: string; disponible: boolean }[];
  activa: { id: string; nombre: string; rol: string; permisos: string[] } | null;
}

const ROL: Record<string, string> = { propietario: "Propietario", administrador: "Administrador", vendedor: "Vendedor" };
export const nombreRol = (r: string) => ROL[r] ?? r;

async function salir() {
  await api("/api/auth/salir", {});
  location.assign("/entrar");
}

/** Marco con barra lateral oscura: agencia (menú según permisos) o plataforma. */
export function Marco(p: { modo: "agencia" | "plataforma"; children: ReactNode }) {
  const ruta = usePathname();
  const { datos } = useDatos<Yo>("/api/yo");
  const permisos = new Set(datos?.activa?.permisos ?? []);
  const enlaces: { a: string; t: string; i: ReactNode }[] =
    p.modo === "plataforma"
      ? [{ a: "/plataforma", t: "Agencias", i: <Building2 className="size-4" /> }]
      : [
          { a: "/cuenta", t: "Resumen", i: <LayoutDashboard className="size-4" />, ver: true },
          { a: "/cuenta/equipo", t: "Equipo", i: <Users className="size-4" />, ver: permisos.has("gestionar_usuarios") },
          { a: "/cuenta/agencia", t: "Datos de la agencia", i: <Building2 className="size-4" />, ver: permisos.has("gestionar_usuarios") || permisos.has("editar_agencia") },
          { a: "/cuenta/uso-ia", t: "Uso de IA", i: <Sparkles className="size-4" />, ver: permisos.has("ver_uso_ia") },
        ]
          .filter((e) => e.ver)
          .map(({ a, t, i }) => ({ a, t, i }));
  const item = (activo: boolean) =>
    `flex items-center gap-2.5 rounded-[8px] px-3 py-2 text-[14px] pulsa ${activo ? "bg-marca/25 font-medium text-white shadow-[inset_2px_0_0_var(--color-celeste)]" : "text-white/65 hover:bg-white/5 hover:text-white"}`;
  return (
    <div className="flex min-h-dvh flex-col bg-fondo lg:flex-row">
      <aside className="shrink-0 bg-[linear-gradient(180deg,var(--color-profundo)_0%,var(--color-profundo-2)_100%)] p-4 text-white lg:sticky lg:top-0 lg:h-dvh lg:w-[248px] lg:overflow-y-auto">
        <Logotipo claro tamano={30} />
        <div className="franja-findcar mt-4 w-14" />
        <div className="mt-5 rounded-[10px] bg-white/5 px-3 py-2.5">
          <p className="text-[11px] tracking-[0.08em] text-white/45 uppercase">{p.modo === "plataforma" ? "Administración" : "Agencia"}</p>
          <p className="truncate text-[14px] font-medium">{p.modo === "plataforma" ? "Plataforma FINDCAR" : (datos?.activa?.nombre ?? "…")}</p>
          {datos?.activa && p.modo === "agencia" && <p className="text-[12px] text-white/55">{nombreRol(datos.activa.rol)}</p>}
        </div>
        <nav className="mt-4 flex flex-wrap gap-1 lg:flex-col" aria-label="Secciones">
          {enlaces.map((e) => (
            <Link key={e.a} href={e.a} aria-current={ruta === e.a ? "page" : undefined} className={item(ruta === e.a)}>{e.i}{e.t}</Link>
          ))}
          {p.modo === "agencia" && <Link href="/panel" className={item(false)}><MessagesSquare className="size-4" />Clientes y stock<ArrowUpRight className="ml-auto size-3.5 opacity-60" /></Link>}
          {datos?.perfil.esPlataforma && (
            <Link href={p.modo === "plataforma" ? "/agencias" : "/plataforma"} className={item(false)}><Shield className="size-4" />{p.modo === "plataforma" ? "Ir a una agencia" : "Panel de plataforma"}</Link>
          )}
          {(datos?.agencias.length ?? 0) > 1 && <Link href="/agencias" className={item(false)}><Repeat className="size-4" />Cambiar de agencia</Link>}
        </nav>
        <div className="mt-6 border-t border-white/10 pt-4 text-[12px] text-white/55">
          <p className="truncate">{datos?.perfil.email}</p>
          <button type="button" onClick={() => void salir()} className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-white underline-offset-2 hover:underline"><LogOut className="size-3.5" />Cerrar sesión</button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 sm:p-8">
        <div className="anima-aparecer mx-auto flex max-w-[960px] flex-col gap-5">{p.children}</div>
      </main>
    </div>
  );
}

function Indicador(p: { etiqueta: string; valor: ReactNode; nota?: string; tono?: "normal" | "alerta" }) {
  return (
    <div className="rounded-[14px] border border-linea bg-white p-4">
      <p className="text-[12px] text-secundario">{p.etiqueta}</p>
      <p className={`mt-1 text-[26px] leading-8 font-medium tracking-[-0.02em] ${p.tono === "alerta" ? "text-error-texto" : ""}`}>{p.valor}</p>
      {p.nota && <p className="mt-0.5 text-[12px] text-secundario">{p.nota}</p>}
    </div>
  );
}

export function Resumen() {
  const { datos, error } = useDatos<Yo>("/api/yo");
  const puedeEquipo = datos?.activa?.permisos.includes("gestionar_usuarios") ?? false;
  const puedeIa = datos?.activa?.permisos.includes("ver_uso_ia") ?? false;
  if (error) return <Aviso tipo="error">{error}</Aviso>;
  if (!datos) return <Cargando />;
  return (
    <>
      <div>
        <p className="text-[13px] text-secundario">{datos.activa?.nombre} · {nombreRol(datos.activa?.rol ?? "")}</p>
        <h1 className="text-[26px] leading-9 font-medium tracking-[-0.02em]">Hola, {datos.perfil.nombre || datos.perfil.email}</h1>
      </div>
      <Indicadores puedeEquipo={puedeEquipo} puedeIa={puedeIa} />
      <Tarjeta titulo="Trabajo diario">
        <div className="grid gap-3 sm:grid-cols-2">
          <Link href="/panel" className="pulsa group rounded-[10px] border border-linea p-4 hover:border-marca"><span className="flex items-center gap-2 text-[14px] font-medium"><MessagesSquare className="size-4 text-marca" />Clientes, consultas y stock</span><span className="mt-1 block text-[13px] text-secundario">Conversaciones de WhatsApp con el asistente, seguimientos, vehículos y financiación.</span></Link>
          {puedeEquipo && <Link href="/cuenta/equipo" className="group rounded-[10px] border border-linea p-4 hover:border-marca"><span className="flex items-center gap-2 text-[14px] font-medium"><Users className="size-4 text-marca" />Tu equipo</span><span className="mt-1 block text-[13px] text-secundario">Invita personas, cambia roles y suspende accesos.</span></Link>}
        </div>
      </Tarjeta>
      <Tarjeta titulo="Estado del producto">
        <ul className="grid gap-1.5 text-[13px] sm:grid-cols-2">
          {[["Acceso, equipo y roles", true], ["Multiagencia con aislamiento por agencia", true], ["Uso de IA con límites", true], ["Panel de plataforma", true], ["Correo y recuperación real (Supabase Auth)", false], ["Marketplace FINDCAR", false], ["Documentación automotor", false], ["Automatizaciones avanzadas", false]].map(([t, ok]) => (
            <li key={String(t)} className="flex items-center gap-2"><span className={`inline-block size-2 rounded-full ${ok ? "bg-ok" : "bg-nuevo"}`} />{String(t)}<span className="ml-auto text-[11px] text-secundario">{ok ? "disponible" : "pendiente"}</span></li>
          ))}
        </ul>
      </Tarjeta>
    </>
  );
}

function Indicadores(p: { puedeEquipo: boolean; puedeIa: boolean }) {
  const eq = useDatos<{ integrantes: { activa: boolean }[]; invitaciones: { estado: string }[] }>(p.puedeEquipo ? "/api/equipo" : "/api/yo");
  const ia = useDatos<{ estado: { mesUsd: number; limiteMensualUsd: number | null; enAlerta: boolean; superado: boolean } }>(p.puedeIa ? "/api/uso-ia" : "/api/yo");
  const e = p.puedeEquipo && "integrantes" in (eq.datos ?? {}) ? eq.datos : null;
  const i = p.puedeIa && ia.datos && "estado" in ia.datos ? ia.datos.estado : null;
  if (!e && !i) return null;
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {e && <Indicador etiqueta="Personas activas" valor={e.integrantes.filter((x) => x.activa).length} nota={`${e.invitaciones.filter((x) => x.estado === "pendiente").length} invitaciones pendientes`} />}
      {i && <Indicador etiqueta="IA este mes (estimado)" valor={`US$ ${i.mesUsd.toFixed(2)}`} nota={i.limiteMensualUsd != null ? `límite US$ ${i.limiteMensualUsd}` : "sin límite"} />}
      {i && <Indicador etiqueta="Estado de la IA" valor={i.superado ? "Detenida" : i.enAlerta ? "En alerta" : "Normal"} tono={i.superado ? "alerta" : "normal"} />}
    </div>
  );
}

export function Bienvenida() {
  return (
    <CajaAcceso titulo="Todavía no perteneces a ninguna agencia" subtitulo="Tu cuenta existe, pero ninguna agencia te dio acceso.">
      <p className="mb-4 text-[13px] leading-5 text-secundario">Pide al propietario de tu agencia que te mande una invitación y abre el enlace que te lleguen. Si tu acceso fue suspendido, también lo reactiva el propietario.</p>
      <Boton secundario alClic={() => void salir()}>Cerrar sesión</Boton>
    </CajaAcceso>
  );
}

export function Selector() {
  const { datos, error } = useDatos<Yo>("/api/yo");
  const [err, setErr] = useState<string | null>(null);
  const elegir = async (id: string) => {
    const r = await api<{ destino: string }>("/api/agencias/elegir", { agenciaId: id });
    if (r.ok) location.assign(r.datos.destino);
    else setErr(r.error ?? "No se pudo entrar");
  };
  return (
    <CajaAcceso titulo="Elige una agencia">
      {error && <Aviso tipo="error">{error}</Aviso>}
      {!datos && !error && <Cargando />}
      {datos && datos.agencias.length === 0 && <Vacio>No tienes agencias.</Vacio>}
      <ul className="flex flex-col gap-2">
        {datos?.agencias.map((a) => (
          <li key={a.id}>
            <button type="button" disabled={!a.disponible} onClick={() => void elegir(a.id)} className="flex w-full cursor-pointer items-center justify-between rounded-[10px] border border-linea px-4 py-3 text-left hover:bg-lienzo disabled:cursor-default disabled:opacity-50">
              <span><span className="block text-[14px] font-medium">{a.nombre}</span><span className="text-[12px] text-secundario">{nombreRol(a.rol)}{!a.disponible && " · no disponible (suspendida)"}</span></span>
              <span aria-hidden>→</span>
            </button>
          </li>
        ))}
      </ul>
      {err && <div className="mt-3"><Aviso tipo="error">{err}</Aviso></div>}
      <p className="mt-4 flex gap-4 text-[13px]">
        {datos?.perfil.esPlataforma && <Link className="underline" href="/plataforma">Panel de la plataforma</Link>}
        <button type="button" className="cursor-pointer underline" onClick={() => void salir()}>Cerrar sesión</button>
      </p>
    </CajaAcceso>
  );
}
