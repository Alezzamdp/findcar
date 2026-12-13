// Abre una COPIA de datos/ (argumento) y cuenta filas por tabla. Nunca apuntar a datos/ real.
import { PGlite } from "@electric-sql/pglite";
const ruta = process.argv[2];
if (!ruta || /agenciapp-crm[\\/]datos$/i.test(ruta)) { console.error("Pasá la ruta de la COPIA, no la de datos/ real"); process.exit(1); }
const bd = new PGlite(ruta);
const t = ["leads","mensajes","visitas","notas","tareas","actividad","proyectos","mensajes_procesados","ajustes","vehiculos","vehiculo_eventos","vehiculo_fotos"];
for (const x of t) { const r = await bd.query(`select count(*)::int n from ${x}`); console.log(x.padEnd(22), r.rows[0].n); }
const h = await bd.query("select count(*)::int n, sum(length(datos))::bigint bytes from vehiculo_fotos");
console.log("fotos bytes base64:", h.rows[0].bytes);
await bd.close();
