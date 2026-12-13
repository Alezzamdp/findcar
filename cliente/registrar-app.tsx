"use client";

import { useEffect } from "react";

/** Registra el service worker mínimo que hace instalable la app. No hace nada si el navegador no lo admite. */
export function RegistrarApp() {
  useEffect(() => {
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => undefined);
  }, []);
  return null;
}
