// Genera sitio/ (HTML estático para GitHub Pages) con el recorrido del CRM y la documentación.
// Uso: node scripts/sitio/construir.mjs   (antes: capturar-pantallas.cjs)
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, readdirSync, rmSync } from "node:fs";
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s) => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
  .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, t, u) => `<a href="${u.replace(/\.md(#.*)?$/, "")}">${t}</a>`);
function md(src) {
  const out = []; const L = src.split(/\r?\n/); let i = 0;
  while (i < L.length) {
    const l = L[i];
    if (/^```/.test(l)) { const b = []; i++; while (i < L.length && !/^```/.test(L[i])) b.push(L[i++]); i++; out.push(`<pre>${esc(b.join("\n"))}</pre>`); continue; }
    if (/^\|.*\|\s*$/.test(l) && /^\|[\s:|-]+\|\s*$/.test(L[i + 1] || "")) {
      const cel = (r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const h = cel(l); i += 2; const rows = []; while (i < L.length && /^\|.*\|\s*$/.test(L[i])) rows.push(cel(L[i++]));
      out.push("<table><thead><tr>" + h.map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead><tbody>" + rows.map((r) => "<tr>" + r.map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>").join("") + "</tbody></table>"); continue;
    }
    const t = /^(#{1,4})\s+(.*)$/.exec(l); if (t) { out.push(`<h${t[1].length + 1}>${inline(t[2])}</h${t[1].length + 1}>`); i++; continue; }
    if (/^\s*([-*]|\d+\.)\s+/.test(l)) { const ol = /^\s*\d+\./.test(l); const it = []; while (i < L.length && /^\s*([-*]|\d+\.)\s+/.test(L[i])) it.push(L[i++].replace(/^\s*([-*]|\d+\.)\s+/, "")); out.push(`<${ol ? "ol" : "ul"}>` + it.map((x) => `<li>${inline(x)}</li>`).join("") + `</${ol ? "ol" : "ul"}>`); continue; }
    if (/^>\s?/.test(l)) { const q = []; while (i < L.length && /^>\s?/.test(L[i])) q.push(L[i++].replace(/^>\s?/, "")); out.push(`<blockquote>${inline(q.join(" "))}</blockquote>`); continue; }
    if (!l.trim()) { i++; continue; }
    const p = []; while (i < L.length && L[i].trim() && !/^(#|```|\||>|\s*([-*]|\d+\.)\s)/.test(L[i])) p.push(L[i++]); out.push(`<p>${inline(p.join(" "))}</p>`);
  }
  return out.join("\n");
}
const pantallas = JSON.parse(readFileSync("sitio-datos/pantallas.json", "utf8"));
const docs = [["AUDITORIA", "Auditoría"], ["PRODUCT", "Producto"], ["ARCHITECTURE", "Arquitectura"], ["MODULES", "Módulos"], ["DATABASE", "Base de datos"], ["SECURITY", "Seguridad"], ["INTEGRATIONS", "Integraciones"], ["PRODUCT-FLOWS", "Flujos de producto"], ["ROADMAP", "Roadmap"], ["DEMO", "Demo"]];
rmSync("sitio", { recursive: true, force: true }); mkdirSync("sitio/img", { recursive: true });
for (const f of readdirSync("docs/product-audit/screenshots")) copyFileSync("docs/product-audit/screenshots/" + f, "sitio/img/" + f);
const REPO = "https://github.com/Alezzamdp/findcar";
let html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FINDCAR · recorrido del CRM y documentación</title>
<style>body{font:16px/1.55 system-ui,sans-serif;max-width:1000px;margin:0 auto;padding:24px;color:#111}nav{position:sticky;top:0;background:#fff;padding:8px 0;border-bottom:1px solid #ddd;font-size:14px}nav a{margin-right:10px}
img{max-width:100%;border:1px solid #ccc;border-radius:6px}pre{background:#f4f4f4;padding:12px;overflow:auto;white-space:pre-wrap;font-size:13px}table{border-collapse:collapse;width:100%;font-size:14px;margin:12px 0}td,th{border:1px solid #ccc;padding:6px;text-align:left;vertical-align:top}blockquote{border-left:4px solid #c00;margin:12px 0;padding:4px 12px;background:#fff6f6}section{margin:40px 0}code{background:#f1f1f1;padding:1px 4px}</style></head><body>
<h1>FINDCAR · recorrido del CRM</h1>
<blockquote><p><strong>▶ <a href="app/">Abrir el CRM funcionando (demo interactiva en el navegador, sin login)</a></strong></p><strong>Qué es esta página:</strong> un recorrido <strong>estático</strong> de la demo real de FINDCAR (captura + texto de cada pantalla, con datos ficticios), más la documentación técnica y de producto. <strong>No es la aplicación funcionando</strong>: GitHub Pages no puede ejecutar el servidor ni la base de datos. Código completo: <a href="${REPO}">${REPO}</a>. FINDCAR está en desarrollo; WhatsApp, IA, Mercado Libre y Meta no están conectados (la demo es de ejemplo/simulada).</blockquote>
<nav>${pantallas.map((p) => `<a href="#${p.id}">${esc(p.titulo)}</a>`).join("")}<br>${docs.map(([id, t]) => `<a href="#doc-${id}">${t}</a>`).join("")}<a href="texto.txt">texto.txt (todo en texto plano)</a></nav>
<h2>Pantallas del CRM</h2>`;
for (const p of pantallas) html += `<section id="${p.id}"><h3>${esc(p.titulo)}</h3><p>${esc(p.descripcion)}</p><img src="img/${p.imagen}" alt="${esc(p.titulo)}" loading="lazy"><details open><summary>Texto de la pantalla</summary><pre>${esc(p.texto)}</pre></details></section>`;
html += `<h2>Documentación</h2>`;
let plano = `FINDCAR · recorrido del CRM y documentación (demo con datos ficticios; en desarrollo)\nCódigo: ${REPO}\n\n=== PANTALLAS ===\n`;
for (const p of pantallas) plano += `\n--- ${p.titulo} ---\n${p.descripcion}\n\n${p.texto}\n`;
for (const [id, t] of docs) { const src = readFileSync(id === "AUDITORIA" ? "AUDITORIA_FINDCAR.md" : `docs/product-audit/${id}.md`, "utf8"); html += `<section id="doc-${id}">${md(src)}</section>`; plano += `\n\n=== ${t.toUpperCase()} ===\n${src}`; }
html += `</body></html>`;
writeFileSync("sitio/index.html", html); writeFileSync("sitio/texto.txt", plano); writeFileSync("sitio/.nojekyll", "");
console.log("sitio/ listo:", html.length, "bytes html,", plano.length, "bytes texto");
