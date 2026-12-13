// Spike S6: ¿qué soporta PGlite (en memoria) de lo que necesita el diseño multiagencia?
// No toca datos reales: usa una instancia en memoria.
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const bd = new PGlite({ extensions: { pgcrypto } });
const r = [];
async function prueba(nombre, fn) {
  try {
    const v = await fn();
    r.push([nombre, "OK", v === undefined ? "" : JSON.stringify(v)]);
  } catch (e) {
    r.push([nombre, "FALLA", String(e.message).slice(0, 140)]);
  }
}

await prueba("versión", async () => (await bd.query("select version()")).rows[0].version.slice(0, 40));
await prueba("CREATE ROLE app_crm LOGIN NOBYPASSRLS", () => bd.exec("create role app_crm login nobypassrls"));
await prueba("CREATE SCHEMA crm/private", () => bd.exec("create schema crm; create schema private"));
await prueba("ON DELETE SET NULL (col)", () =>
  bd.exec(`create table crm.p (a uuid, id text, primary key (a,id));
           create table crm.h (a uuid, id text primary key, p text,
             foreign key (a,p) references crm.p(a,id) on delete set null (p))`));
await prueba("pgcrypto hmac", async () => {
  await bd.exec("create extension if not exists pgcrypto");
  return (await bd.query("select encode(hmac('x','k','sha256'),'hex') h")).rows[0].h.slice(0, 12);
});
await prueba("RLS + FORCE + política restrictiva", () =>
  bd.exec(`create table crm.t (agencia_id uuid, v int);
           alter table crm.t enable row level security; alter table crm.t force row level security;
           create policy r on crm.t as restrictive for all using (agencia_id = nullif(current_setting('app.a', true),'')::uuid);
           create policy p on crm.t for all using (true) with check (true);
           grant usage on schema crm to app_crm; grant select, insert on crm.t to app_crm`));
await prueba("SET ROLE app_crm + aislamiento", async () => {
  const A = "11111111-1111-1111-1111-111111111111", B = "22222222-2222-2222-2222-222222222222";
  await bd.exec(`insert into crm.t values ('${A}',1),('${B}',2)`);
  await bd.exec("set role app_crm");
  await bd.exec(`select set_config('app.a','${A}',false)`);
  const a = (await bd.query("select v from crm.t")).rows;
  await bd.exec(`select set_config('app.a','${B}',false)`);
  const b = (await bd.query("select v from crm.t")).rows;
  let cruzado = "bloqueado";
  try { await bd.exec(`insert into crm.t values ('${A}',9)`); cruzado = "PERMITIDO (mal)"; } catch { /* esperado */ }
  await bd.exec("reset role");
  return { a, b, insertarEnOtra: cruzado };
});
await prueba("rol realmente sujeto a RLS (rolbypassrls)", async () =>
  (await bd.query("select rolname, rolbypassrls, rolsuper from pg_roles where rolname in ('app_crm','postgres')")).rows);
await prueba("SECURITY DEFINER search_path=''", () =>
  bd.exec(`create function private.f() returns int language sql security definer set search_path='' as $$ select 1 $$;
           revoke all on function private.f() from public; grant execute on function private.f() to app_crm`));

for (const x of r) console.log(x.join(" | "));
await bd.close();
