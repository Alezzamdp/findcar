// Service worker mínimo: hace instalable la app y nada más. No guarda nada en caché: el panel muestra
// siempre datos en vivo (clientes, conversaciones), y lo que se guarda en un celular se puede perder o filtrar.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
