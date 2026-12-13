// Compila la versión ESTÁTICA del CRM (Next con output: "export") en una carpeta aparte y la copia a sitio/app.
// Uso: node scripts/sitio/construir-app.mjs [carpeta-de-trabajo]   (antes: estatica/capturar-datos.mjs con la demo en marcha)
import { cpSync, mkdirSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
const raiz = process.cwd();
const w = resolve(process.argv[2] ?? "../findcar-estatica-build");
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const run = (args, cwd = w) => { const r = spawnSync(pnpm, args, { cwd, stdio: "inherit", shell: process.platform === "win32" }); if (r.status !== 0) throw new Error("falló: pnpm " + args.join(" ")); };
for (const d of ["app", "out", "cliente", "lib", "migraciones", "public", ".next"]) rmSync(`${w}/${d}`, { recursive: true, force: true });
mkdirSync(w, { recursive: true });
for (const d of ["cliente", "lib", "migraciones"]) cpSync(`${raiz}/${d}`, `${w}/${d}`, { recursive: true, filter: (s) => !/\.test\.tsx?$/.test(s) && !s.includes("__golden__") });
cpSync(`${raiz}/public`, `${w}/public`, { recursive: true });
for (const f of ["package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml", ".npmrc", "tsconfig.json", "postcss.config.mjs"]) { try { cpSync(`${raiz}/${f}`, `${w}/${f}`); } catch {} }
cpSync(`${raiz}/scripts/sitio/estatica/app`, `${w}/app`, { recursive: true });
cpSync(`${raiz}/app/globals.css`, `${w}/app/globals.css`);
cpSync(`${raiz}/scripts/sitio/estatica/shim.ts`, `${w}/shim.ts`);
cpSync(`${raiz}/scripts/sitio/estatica/fixtures.json`, `${w}/fixtures.json`);
const base = "/findcar/app";
writeFileSync(`${w}/next.config.ts`, `import type { NextConfig } from "next";\nconst c: NextConfig = { output: "export", basePath: "${base}", images: { unoptimized: true }, trailingSlash: true, turbopack: { root: __dirname, rules: { "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" } } } };\nexport default c;\n`);
run(["install", "--frozen-lockfile"]);
run(["exec", "next", "build"]);
rmSync(`${raiz}/sitio/app`, { recursive: true, force: true });
cpSync(`${w}/out`, `${raiz}/sitio/app`, { recursive: true });
console.log("app estática en sitio/app");
