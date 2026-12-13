"use client";

import { LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { BOTON, BOTON_PRINCIPAL, ENTRADA } from "../configuracion/controles";
import { CargandoSeccion } from "./carga";
import { Logotipo } from "./logo";

// Piezas comunes de las pantallas del SaaS. Todo llama a rutas reales (/api/...); nada guarda en el navegador.

export interface Respuesta<T = Record<string, unknown>> {
  ok: boolean;
  error?: string;
  codigo?: string;
  datos: T & { ok?: boolean };
}

const enVuelo = new Map<string, Promise<Respuesta<never>>>();

/** Una petición JSON. Las lecturas iguales y simultáneas comparten una sola llamada. Con 401 (sesión vencida) vuelve a /entrar. */
export function api<T = Record<string, unknown>>(ruta: string, cuerpo?: unknown, metodo?: "POST" | "PATCH" | "GET"): Promise<Respuesta<T>> {
  if (cuerpo !== undefined || (metodo && metodo !== "GET")) return pedir<T>(ruta, cuerpo, metodo);
  const hay = enVuelo.get(ruta);
  if (hay) return hay as unknown as Promise<Respuesta<T>>;
  const p = pedir<T>(ruta).finally(() => enVuelo.delete(ruta));
  enVuelo.set(ruta, p as unknown as Promise<Respuesta<never>>);
  return p;
}

async function pedir<T>(ruta: string, cuerpo?: unknown, metodo?: "POST" | "PATCH" | "GET"): Promise<Respuesta<T>> {
  try {
    const r = await fetch(ruta, {
      method: metodo ?? (cuerpo === undefined ? "GET" : "POST"),
      headers: cuerpo === undefined ? undefined : { "content-type": "application/json" },
      body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
    });
    const datos = (await r.json().catch(() => ({}))) as T & { ok?: boolean; error?: string; codigo?: string };
    if (r.status === 401 && datos.codigo === "sesion" && !location.pathname.startsWith("/entrar")) {
      location.assign("/entrar?volver=" + encodeURIComponent(location.pathname));
    }
    return { ok: r.ok && datos.ok !== false, error: datos.error, codigo: datos.codigo, datos: datos as Respuesta<T>["datos"] };
  } catch {
    return { ok: false, error: "Sin conexión con el servidor. Vuelve a intentarlo en un momento.", datos: {} as T & { ok?: boolean } };
  }
}

export function Campo(p: { etiqueta: string; valor: string; alCambiar: (v: string) => void; tipo?: string; ayuda?: string; auto?: string; requerido?: boolean; maximo?: number }) {
  return (
    <label className="block">
      <span className="block text-[13px] leading-[18px] font-medium">{p.etiqueta}</span>
      <input
        className={`${ENTRADA} mt-1.5 w-full`}
        type={p.tipo ?? "text"}
        value={p.valor}
        autoComplete={p.auto}
        required={p.requerido}
        maxLength={p.maximo}
        onChange={(e) => p.alCambiar(e.target.value)}
      />
      {p.ayuda && <span className="mt-1 block text-[12px] leading-4 text-secundario">{p.ayuda}</span>}
    </label>
  );
}

export function Boton(p: { children: ReactNode; cargando?: boolean; tipo?: "submit" | "button"; alClic?: () => void; secundario?: boolean; deshabilitado?: boolean; peligro?: boolean }) {
  return (
    <button
      type={p.tipo ?? "button"}
      onClick={p.alClic}
      disabled={p.cargando || p.deshabilitado}
      className={`pulsa ${p.secundario ? BOTON : BOTON_PRINCIPAL} ${p.peligro ? "!text-error-texto" : ""}`}
    >
      {p.cargando && <LoaderCircle aria-hidden className="size-4 animate-spin" strokeWidth={2} />}
      {p.children}
    </button>
  );
}

export function Aviso(p: { tipo: "error" | "ok" | "info"; children: ReactNode }) {
  const color = p.tipo === "error" ? "border-error/40 bg-error/5 text-error-texto" : p.tipo === "ok" ? "border-ok/40 bg-ok/5 text-ok-texto" : "border-linea bg-lienzo text-secundario";
  return (
    <p role={p.tipo === "error" ? "alert" : "status"} className={`rounded-[8px] border px-3 py-2 text-[13px] leading-[18px] break-words ${color}`}>
      {p.children}
    </p>
  );
}

export function Tarjeta(p: { titulo?: string; acciones?: ReactNode; children: ReactNode }) {
  return (
    <section className="anima-aparecer rounded-[14px] border border-linea bg-white p-5">
      {(p.titulo || p.acciones) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {p.titulo && <h2 className="text-[16px] leading-6 font-medium">{p.titulo}</h2>}
          {p.acciones}
        </div>
      )}
      {p.children}
    </section>
  );
}

export function Vacio(p: { children: ReactNode }) {
  return <p className="rounded-[8px] border border-dashed border-linea px-4 py-6 text-center text-[13px] text-secundario">{p.children}</p>;
}

export function Cargando() {
  return <CargandoSeccion />;
}

/** Pantalla de acceso (entrar, invitación, recuperar…): logotipo arriba y el formulario como protagonista. */
export function CajaAcceso(p: { titulo: string; subtitulo?: string; children: ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col bg-lienzo">
      <header className="px-5 py-5 sm:px-8"><Logotipo tamano={30} /></header>
      <div className="flex flex-1 items-start justify-center px-5 pt-6 pb-16 sm:items-center sm:pt-0">
        <div className="anima-aparecer w-full max-w-[380px]">
          <h1 className="text-[28px] leading-9 font-medium tracking-[-0.02em] text-balance">{p.titulo}</h1>
          {p.subtitulo && <p className="mt-2 text-[15px] leading-6 text-secundario">{p.subtitulo}</p>}
          <div className="mt-8">{p.children}</div>
        </div>
      </div>
    </main>
  );
}

/** Estado de un formulario: enviando, error y mensaje. */
export function useFormulario() {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const enviar = useCallback(async <T,>(f: () => Promise<Respuesta<T>>, alOk?: (r: Respuesta<T>) => void) => {
    setEnviando(true);
    setError(null);
    setMensaje(null);
    const r = await f();
    setEnviando(false);
    if (!r.ok) setError(r.error ?? "No se pudo completar la acción");
    else alOk?.(r);
  }, []);
  return { enviando, error, mensaje, setMensaje, setError, enviar };
}

/** Carga datos de una ruta al montar y permite recargar. */
export function useDatos<T>(ruta: string) {
  const [datos, setDatos] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const recargar = useCallback(async () => {
    const r = await api<T>(ruta);
    if (r.ok) {
      setDatos(r.datos as T);
      setError(null);
    } else setError(r.error ?? "No se pudo cargar");
  }, [ruta]);
  useEffect(() => {
    let vivo = true;
    void api<T>(ruta).then((r) => {
      if (!vivo) return;
      if (r.ok) setDatos(r.datos as T);
      else setError(r.error ?? "No se pudo cargar");
    });
    return () => {
      vivo = false;
    };
  }, [ruta]);
  return { datos, error, recargar };
}

export const fecha = (ms: number | null | undefined) =>
  ms ? new Date(ms).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" }) : "—";

export type EnvioFormulario = (e: FormEvent) => void;
