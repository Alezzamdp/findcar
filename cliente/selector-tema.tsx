"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

// Modo claro u oscuro. Se guarda en este navegador (localStorage) y un script del <head> lo aplica
// antes de pintar, para que no parpadee. El panel y el catálogo usan el mismo interruptor.

export function SelectorTema({ className = "", fila = false }: { className?: string; fila?: boolean }) {
  const [oscuro, setOscuro] = useState(false);
  useEffect(() => {
    setOscuro(document.documentElement.classList.contains("oscuro"));
  }, []);
  const cambiar = () => {
    const nuevo = !oscuro;
    document.documentElement.classList.toggle("oscuro", nuevo);
    try {
      localStorage.setItem("tema", nuevo ? "oscuro" : "claro");
    } catch {
      // sin almacenamiento: vale para esta visita
    }
    setOscuro(nuevo);
  };
  const Icono = oscuro ? Sun : Moon;
  if (fila) {
    return (
      <button
        type="button"
        onClick={cambiar}
        aria-pressed={oscuro}
        className="flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 text-[13px] leading-5 text-white/65 transition-colors duration-150 ease-out hover:bg-white/5 hover:text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white/70"
      >
        <Icono aria-hidden className="size-4 shrink-0" strokeWidth={1.75} />
        Modo oscuro
        <span aria-hidden className="ml-auto text-[12px] text-white/40">
          {oscuro ? "Sí" : "No"}
        </span>
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={cambiar}
      aria-label={oscuro ? "Pasar a modo claro" : "Pasar a modo oscuro"}
      title={oscuro ? "Modo claro" : "Modo oscuro"}
      className={`inline-flex size-9 cursor-pointer items-center justify-center rounded-[8px] transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current max-lg:size-11 ${className}`}
    >
      <Icono aria-hidden className="size-4" strokeWidth={1.75} />
    </button>
  );
}
