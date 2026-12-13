"use client";

import { useCallback, useEffect, useState } from "react";
import { confirmar } from "./confirmaciones";

// Quién lleva a este cliente. Cualquiera del equipo con permiso de operar puede asignarlo; solo se ofrece gente de la misma agencia.

interface Datos {
  equipo: { usuarioId: string; nombre: string; rol: string }[];
  responsables: Record<string, string>;
}

export function useResponsables() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const recargar = useCallback(async () => {
    try {
      const r = await fetch("/api/responsables", { cache: "no-store" });
      if (r.ok) setDatos((await r.json()) as Datos);
    } catch {
      // Sin red: se queda lo que había.
    }
  }, []);
  useEffect(() => {
    void recargar();
  }, [recargar]);
  return { datos, recargar };
}

export function Responsable({ leadId }: { leadId: string }) {
  const { datos, recargar } = useResponsables();
  const [guardando, setGuardando] = useState(false);
  if (!datos || datos.equipo.length === 0) return null;
  const actual = datos.responsables[leadId] ?? "";

  const cambiar = async (usuarioId: string) => {
    setGuardando(true);
    try {
      const r = await fetch("/api/responsables", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId, usuarioId: usuarioId || null }) });
      const d = (await r.json().catch(() => null)) as { error?: string } | null;
      if (!r.ok) confirmar(d?.error ?? "No se pudo asignar", { tono: "error" });
      else confirmar(usuarioId ? "Responsable guardado" : "Responsable quitado");
      await recargar();
    } finally {
      setGuardando(false);
    }
  };

  return (
    <label className="flex items-center gap-3 text-[13px] leading-[18px] text-secundario">
      <span className="w-[88px] shrink-0">Lo lleva</span>
      <select
        value={actual}
        disabled={guardando}
        onChange={(e) => void cambiar(e.target.value)}
        className="h-9 min-w-0 flex-1 rounded-[8px] border border-linea bg-white px-2 text-[13px] text-tinta outline-none focus-visible:ring-2 focus-visible:ring-tinta/10 max-lg:min-h-11"
      >
        <option value="">Sin asignar</option>
        {datos.equipo.map((e) => (
          <option key={e.usuarioId} value={e.usuarioId}>
            {e.nombre}
          </option>
        ))}
      </select>
    </label>
  );
}
