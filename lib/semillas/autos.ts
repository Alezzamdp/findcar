// Los ejemplos de una agencia de autos: 20 clientes con lo que de verdad pregunta quien compra un auto
// (precio, financiación, permuta, ver la unidad) sobre los autos de ejemplo del stock. Mismo reparto que
// «Otro»: 3 nuevos, 6 hablando con el asistente (uno pidió que no le escribieran), 4 con visita, 6 con el
// vendedor y 1 de publicidad. Cierres: una operación con seña y dos «No sigue».
//
// Las cuotas que cuenta el asistente salen de lib/financiacion.ts (la misma tabla de CreditCar), siempre
// como estimación. El asistente no promete aprobaciones ni precios finales: eso lo cierra el vendedor.
// El motor (lib/semilla.ts) les pone fecha, hora e historial.

import { condicionesPorAnio, montoMaximo, simular } from "../financiacion";
import { generarSector } from "../semilla";
import { formas, type Vocabulario } from "../vocabulario";
import type { AccionSemilla, AnclaSemilla, ConversacionSemilla, DatosSemilla, MensajeGuion, OpcionesSemilla, SemillaGenerada } from "./tipos";

type Extra = Omit<MensajeGuion, "de" | "texto">;

const PLANTILLA: MensajeGuion = { de: "agente", texto: "{plantilla}", plantilla: true };
const c = (texto: string, extra: Extra = {}): MensajeGuion => ({ de: "cliente", texto, ...extra });
const a = (texto: string, extra: Extra = {}): MensajeGuion => ({ de: "agente", texto, ...extra });
/** Lo escribe el vendedor desde el panel (el panel lo pinta «Tú»). */
const tu = (texto: string, extra: Extra = {}): MensajeGuion => ({ de: "agente", texto, manual: true, ...extra });

const visita = (od: number, hora: string): AnclaSemilla => ({ desde: "visita", od, hora });
const creacion = (od: number, hora: string): AnclaSemilla => ({ desde: "creacion", od, hora });

/** Los autos de ejemplo del stock (los mismos que se cargan con los datos de prueba). */
const AUTOS = {
  hilux: { nombre: "Toyota Hilux SRV 4x4 2019", anio: 2019, precio: 30_000_000 },
  amarok: { nombre: "Volkswagen Amarok V6 Extreme 2021", anio: 2021, precio: 38_000_000 },
  ranger: { nombre: "Ford Ranger XLT 2018", anio: 2018, precio: 26_000_000 },
  p208: { nombre: "Peugeot 208 Allure 2022", anio: 2022, precio: 15_000_000 },
  cronos: { nombre: "Fiat Cronos Drive 2020", anio: 2020, precio: 12_000_000 },
} as const;

const pesos = (n: number) => `$ ${new Intl.NumberFormat("es-AR").format(n)}`;

/** «hasta $ 16.500.000 en 24 cuotas fijas de unos $ 1.040.000 (estimado…)», con la tabla de CreditCar. */
function financiado(k: keyof typeof AUTOS, cuotas: number): string {
  const x = AUTOS[k];
  const monto = montoMaximo(x.anio, x.precio)!;
  const s = simular(x.anio, monto, Math.min(cuotas, condicionesPorAnio(x.anio)!.plazoMax))!;
  return `hasta ${pesos(monto)} en ${s.cuotas} cuotas fijas de unos ${pesos(s.cuota)} (estimado, sujeto a aprobación)`;
}

const OFERTA = "Te propongo el {hueco1} o el {hueco2}. ¿Cuál te queda mejor?";
const LIBRES = "Te propongo el {libre1} o el {libre2}. ¿Cuál te queda mejor?";
const QUE_AUTO = "¿Qué auto estás buscando?";
const CUANDO = "¿Para cuándo lo necesitás?";
const PASE = "te paso con el vendedor, que te escribe en cuanto pueda.";
const LLAMAR_SIN_RESPUESTA = "Llamar: no contesta al WhatsApp";

function confirmacion(v: Vocabulario): string {
  const cita = v.cita.soloPlural ? v.cita.plural : v.cita.singular;
  return `Listo, ${cita} ${formas(v.cita).adj("reservad")} para el {hueco}. Si preferís hablar con el vendedor, decímelo por acá.`;
}

function sinRespuesta(): AccionSemilla[] {
  return [{ tipo: "tarea", texto: LLAMAR_SIN_RESPUESTA, en: creacion(1, "10:10"), hecha: creacion(2, "12:30") }];
}

export function conversacionesAutos(v: Vocabulario): ConversacionSemilla[] {
  const CONFIRMA = confirmacion(v);
  const H = AUTOS.hilux;
  const R = AUTOS.ranger;
  const A = AUTOS.amarok;
  const P = AUTOS.p208;
  const C = AUTOS.cronos;
  return [
    // ---- Con el vendedor tras la visita (4) ----

    // Marta Gil: ve la Ranger, deja una seña.
    {
      canal: "formulario", estado: "persona", tipo: R.nombre, variante: 1, nombre: "Marta Gil Ferrer", dia: -26, hora: "20:10", zona: "Centro",
      datos: { auto: R.nombre, pago: "Financiación", permuta: "No", plazo: "Este mes" }, elige: 1, etiquetas: ["financiación"],
      visita: { desde: "creacion", od: 2, hora: 0 }, cierre: { accion: "si", importe: 26_000, cobrado: 2_000 },
      mensajes: [
        PLANTILLA,
        c("Hola, vi la Ranger XLT en la web. ¿Sigue disponible?"),
        a(`¡Hola, {nombre}! Sí, la ${R.nombre} está disponible a ${pesos(R.precio)} (precio de lista). ¿Querés financiarla? ${CUANDO}`),
        c("Sí, financiada. La quiero este mes"),
        a(`Con la financiación, ${financiado("ranger", 24)}. ${OFERTA}`),
        c("El primero"),
        a(CONFIRMA),
        c("Gracias por la atención. Me gustó mucho, ¿me pasás cómo sería la financiación?", { en: visita(0, "13:30") }),
        tu("¡Claro, Marta! Te mando el detalle por acá en un rato."),
        c("Dale. Quiero reservarla, ¿cómo hago la seña?", { en: visita(2, "11:00") }),
        tu("Genial. La seña son $ 2.000.000; te paso los datos por acá."),
        c("Listo, ya transferí", { en: visita(3, "10:20") }),
        tu("Recibida, Marta. ¡Gracias! Quedamos con la documentación para la semana que viene."),
      ],
      acciones: [
        { antes: 7, tipo: "persona" },
        { antes: 9, tipo: "ficha", presupuesto: 26_000, nota: "Financiación enviada el {fecha}", en: visita(1, "10:00") },
        { tipo: "cierre", en: visita(3, "11:00") },
      ],
    },
    // Rubén: la cuota se le va de presupuesto.
    {
      canal: "whatsapp", estado: "persona", tipo: A.nombre, variante: 1, nombre: "Rubén", dia: -21, hora: "11:40",
      datos: { auto: A.nombre, pago: "Financiación", permuta: "No", plazo: "Sin apuro" }, elige: 2, etiquetas: ["financiación"],
      visita: { desde: "creacion", od: 2, hora: 1 }, cierre: { accion: "no", motivo: "Precio" },
      mensajes: [
        c("Hola, quería info de la Amarok"),
        a("¡Hola! {presentacion}Claro. " + CUANDO),
        c("Sin apuro, cuando se pueda"),
        a(`Perfecto. La ${A.nombre} está a ${pesos(A.precio)} (precio de lista) y se financia ${financiado("amarok", 24)}. ${OFERTA}`),
        c("El segundo"),
        a(CONFIRMA),
        c("Gracias por la visita. ¿Cómo quedaría la cuota?", { en: visita(0, "15:40") }),
        tu("Hola, Rubén. Mañana te mando el detalle."),
        c("Lo vi, pero la cuota se me va de lo que puedo pagar. Lo dejo, gracias", { en: visita(2, "18:10") }),
      ],
      acciones: [
        { antes: 7, tipo: "persona" },
        { antes: 8, tipo: "ficha", presupuesto: 38_000, en: visita(1, "10:30") },
        { tipo: "cierre" },
      ],
    },
    // Lidia Campos: probó la Hilux y espera la financiación.
    {
      canal: "formulario", estado: "persona", tipo: H.nombre, variante: 1, nombre: "Lidia Campos", dia: -6, hora: "21:30", zona: "Norte",
      datos: { auto: H.nombre, pago: "Financiación", permuta: "Sí, un auto", plazo: "Esta semana" }, elige: 1, etiquetas: ["permuta", "financiación"],
      visita: { od: -1, hora: 0 },
      mensajes: [
        PLANTILLA,
        c("Hola. Me interesa la Hilux y tengo un auto para dar en parte de pago"),
        a("¡Hola, {nombre}! Claro. " + CUANDO),
        c("Esta semana o la que viene"),
        a(`Perfecto. La ${H.nombre} está a ${pesos(H.precio)} (precio de lista). La permuta la valora el vendedor en persona. ${OFERTA}`),
        c("El primero"),
        a(CONFIRMA),
        c("Gracias por todo. ¿Me pasás cómo quedaría con mi auto en parte de pago?", { en: visita(0, "12:10") }),
        tu("¡Gracias a vos, Lidia! Te armo la propuesta y te la mando por acá."),
        c("Perfecto, quedo atenta"),
        tu("Enviada. Cualquier duda, me decís."),
      ],
      acciones: [
        { antes: 7, tipo: "persona" },
        { antes: 10, tipo: "ficha", presupuesto: 30_000 },
      ],
    },
    // Andrés: vio el Cronos hace unos días; lo está pensando.
    {
      canal: "whatsapp", estado: "persona", tipo: C.nombre, variante: 2, nombre: "Andrés", dia: -8, hora: "17:15",
      datos: { auto: C.nombre, pago: "Contado", permuta: "No", plazo: "Este mes" }, elige: 2,
      visita: { od: -3, hora: 2 },
      mensajes: [
        c("Buenas tardes, ¿el Cronos sigue?"),
        a(`¡Buenas tardes! {presentacion}Sí, el ${C.nombre} está a ${pesos(C.precio)} (precio de lista). ${CUANDO}`),
        c("Este mes"),
        a("Genial. " + OFERTA),
        c("El segundo"),
        a(CONFIRMA),
        c("Gracias por la visita de hoy. Lo pienso y te digo", { en: visita(0, "18:40") }),
        tu("Gracias a vos, Andrés. Cualquier duda, por acá."),
        c("Dale"),
      ],
      acciones: [
        { antes: 7, tipo: "persona" },
        { tipo: "ficha", presupuesto: 12_000, nota: "Vio el Cronos el {fecha}", en: visita(1, "10:00") },
      ],
    },

    // ---- Pasados al vendedor por el asistente (2) ----

    // Carmen Vega: quiere hablar con una persona por su permuta.
    {
      canal: "formulario", estado: "persona", tipo: P.nombre, variante: 2, nombre: "Carmen Vega", od: -12, hora: "10:30", zona: "Centro",
      datos: { auto: P.nombre, permuta: "Sí, un auto" }, motivo: "Pide hablar con una persona", etiquetas: ["permuta"], cierre: { accion: "no", motivo: "Se lo ha pensado" },
      mensajes: [
        PLANTILLA,
        c("Hola. Quiero el 208 pero prefiero hablar con alguien por mi auto usado"),
        a("Claro, sin problema. Te paso con el vendedor, que te escribe en cuanto pueda.", { pase: true }),
        tu("Hola, Carmen. ¿Te llamo ahora y me contás qué auto tenés?"),
        c("Sí, dale"),
        c("Gracias por la llamada. Al final lo dejo para más adelante", { en: creacion(2, "17:30") }),
        tu("Entendido, Carmen. Cuando quieras, escribinos por acá."),
      ],
      acciones: [{ tipo: "cierre" }],
    },
    // Jaime: pregunta por una gestión que el asistente no resuelve.
    {
      canal: "whatsapp", estado: "persona", tipo: "Consulta", variante: 2, nombre: "Jaime", od: -2, hora: "12:15",
      datos: {}, motivo: "No queda claro qué necesita",
      mensajes: [
        c("Hola, tengo una duda sobre un auto que les compré el año pasado"),
        a("¡Hola! {presentacion}Claro. ¿Qué necesitás, en una frase?"),
        c("Es largo de explicar, es por una transferencia que quedó pendiente"),
        a("Para que te lo mire bien, " + PASE, { pase: true }),
        tu("Hola, Jaime. Contame y lo vemos, o si preferís te llamo."),
        c("Mejor llamame esta tarde"),
      ],
    },

    // ---- Hablando con el asistente (6) ----

    // Nuria: pide que no le escriban más.
    {
      canal: "whatsapp", estado: "conversacion", tipo: C.nombre, variante: 3, nombre: "Nuria", dia: -17, hora: "13:05",
      datos: { auto: C.nombre },
      mensajes: [
        c("Hola, ¿cuánto sale el Cronos?"),
        a(`¡Hola! {presentacion}El ${C.nombre} está a ${pesos(C.precio)} (precio de lista). ${CUANDO}`),
        c("Era solo para saber el precio. No me escriban más", { baja: true }),
        a("{baja}"),
      ],
    },
    {
      canal: "formulario", estado: "conversacion", tipo: H.nombre, variante: 3, nombre: "Pedro Alonso", dia: -24, hora: "22:50", zona: "Sur",
      datos: { auto: H.nombre },
      mensajes: [
        PLANTILLA,
        c("Buenas. Me interesa la Hilux, ¿qué financiación tiene?"),
        a(`¡Buenas, {nombre}! La ${H.nombre} está a ${pesos(H.precio)} y se financia ${financiado("hilux", 36)}. ${CUANDO}`),
      ],
    },
    {
      canal: "whatsapp", estado: "conversacion", tipo: P.nombre, variante: 3, nombre: "Vane", dia: -15, hora: "18:20",
      datos: { auto: P.nombre, plazo: "El mes que viene" },
      mensajes: [
        c("Hola! Quería info del 208"),
        a("¡Hola! {presentacion}Claro. " + CUANDO),
        c("Para el mes que viene"),
        a(`Perfecto. El ${P.nombre} está a ${pesos(P.precio)} (precio de lista). ${LIBRES}`),
      ],
    },
    {
      canal: "formulario", estado: "conversacion", tipo: R.nombre, variante: 4, nombre: "lucía herrera", dia: -11, hora: "09:45", zona: "Norte",
      datos: { auto: R.nombre },
      mensajes: [
        PLANTILLA,
        c("¿La Ranger tiene muchos kilómetros? ¿Cuánto es lo menos que aceptan?"),
        a(`La ${R.nombre} tiene 110.000 km y está a ${pesos(R.precio)} (precio de lista). El precio final lo habla el vendedor en la visita, sin compromiso. ${CUANDO}`),
        c("Lo miro y te digo"),
        a("Sin problema. Cuando lo sepas, escribime por acá y te propongo un par de días."),
      ],
    },
    {
      canal: "whatsapp", estado: "conversacion", tipo: A.nombre, variante: 4, nombre: "Tomás", dia: -7, hora: "16:30",
      datos: { auto: A.nombre, plazo: "Esta semana" },
      mensajes: [
        c("Buenas, ¿puedo ver la Amarok esta semana?"),
        a("¡Buenas! {presentacion}Claro. " + CUANDO),
        c("Esta semana, por favor"),
        a("Perfecto. " + LIBRES),
      ],
    },
    {
      canal: "formulario", estado: "conversacion", tipo: C.nombre, variante: 4, nombre: "Ingrid Larsen", dia: -3, hora: "20:40", zona: "Centro",
      datos: { auto: C.nombre, pago: "Financiación", plazo: "Sin apuro" },
      mensajes: [
        PLANTILLA,
        c("Hola! Me interesa el Cronos, financiado"),
        a(`¡Hola, {nombre}! Con el ${C.nombre} se financia ${financiado("cronos", 24)}. ${CUANDO}`),
        c("Sin apuro"),
        a("Perfecto. " + LIBRES),
      ],
    },

    // ---- Con visita (4) ----

    {
      canal: "formulario", estado: "visita", tipo: P.nombre, variante: 5, nombre: "Sonia Prieto", dia: -5, hora: "21:20", zona: "Sur",
      datos: { auto: P.nombre, pago: "Contado", plazo: "Esta semana" }, elige: 1, visita: { od: 1, hora: 0 }, acciones: [],
      mensajes: [
        PLANTILLA,
        c("Hola. Quiero ver el 208 Allure"),
        a("¡Hola, {nombre}! Claro. " + CUANDO),
        c("Esta semana o la que viene"),
        a("Perfecto. " + OFERTA),
        c("El primero"),
        a(CONFIRMA),
        c("¡Gracias!"),
        a("¡A vos! Cualquier cosa, me decís por acá."),
      ],
    },
    {
      canal: "whatsapp", estado: "visita", tipo: H.nombre, variante: 5, nombre: "Álvaro", dia: -4, hora: "12:40",
      datos: { auto: H.nombre, pago: "Financiación", permuta: "Sí, una camioneta", plazo: "Sin apuro" }, elige: 2, etiquetas: ["permuta"], visita: { od: 0, hora: 2 }, acciones: [],
      mensajes: [
        c("Hola, ¿me dan turno para ver la Hilux? Tengo una camioneta para entregar"),
        a("¡Hola! {presentacion}Claro. " + CUANDO),
        c("Sin apuro, mejor por la tarde"),
        a("Genial. " + OFERTA),
        c("El segundo"),
        a(CONFIRMA),
      ],
    },
    {
      canal: "formulario", estado: "visita", tipo: R.nombre, variante: 5, nombre: "Rosa Martínez Gil", dia: -2, hora: "10:15", zona: "Centro",
      datos: { auto: R.nombre, pago: "Contado", plazo: "Este mes" }, elige: 2, visita: { od: 2, hora: 1 }, acciones: [],
      mensajes: [
        PLANTILLA,
        c("Buenos días. Quiero ver la Ranger"),
        a("¡Buenos días, {nombre}! Claro. " + CUANDO),
        c("Este mes"),
        a("Perfecto. " + OFERTA),
        c("El segundo"),
        a(CONFIRMA),
        c("Perfecto, gracias"),
        a("¡A vos! Cualquier cosa, me decís por acá."),
      ],
    },
    {
      canal: "whatsapp", estado: "visita", tipo: A.nombre, variante: 6, nombre: "Miguel Á.", dia: -1, hora: "17:50",
      datos: { auto: A.nombre, pago: "Financiación", plazo: "La semana que viene" }, elige: 1, etiquetas: ["financiación"], visita: { od: 3, hora: 2 }, acciones: [],
      mensajes: [
        c("Buenas tardes, quiero ver la Amarok V6"),
        a("¡Buenas tardes! {presentacion}Claro. " + CUANDO),
        c("La semana que viene"),
        a("Genial. " + OFERTA),
        c("El primero"),
        a(CONFIRMA),
      ],
    },

    // ---- Nuevos (3): del formulario, sin respuesta ----

    { canal: "formulario", estado: "nuevo", tipo: "nuevo", variante: 1, nombre: "Javier Romero", dia: -19, hora: "22:05", zona: "Norte", datos: {}, mensajes: [PLANTILLA], acciones: sinRespuesta() },
    { canal: "formulario", estado: "nuevo", tipo: "nuevo", variante: 2, nombre: "elena soto", dia: -9, hora: "14:10", zona: "Centro", datos: {}, mensajes: [PLANTILLA], acciones: sinRespuesta() },
    { canal: "formulario", estado: "nuevo", tipo: "nuevo", variante: 3, nombre: "Hanna Schmidt", dia: -2, hora: "21:30", zona: "Sur", datos: {}, mensajes: [PLANTILLA], acciones: [] },

    // ---- Publicidad (1) ----

    {
      canal: "whatsapp", estado: "spam", tipo: "spam", variante: 1, nombre: "Agencia Crece", dia: -13, hora: "10:50",
      datos: {}, motivo: "Publicidad de una agencia",
      mensajes: [
        c("¡Hola! Somos una agencia y ayudamos a concesionarias a conseguir más clientes con anuncios. ¿Hablamos 10 minutos?"),
        a("¡Hola! {presentacion}Gracias por escribirnos, pero ahora no nos interesa. ¡Que les vaya bien!"),
      ],
    },
  ];
}

export function datosAutos(o: OpcionesSemilla): DatosSemilla {
  const servicios = Object.values(AUTOS).map((x) => x.nombre);
  return {
    semilla: 20_261_212,
    nombres: { formulario: ["Laura Benítez", "Iván Cano", "Noa Ferrer"], whatsapp: ["Edu", "Marisa", "Chema"] },
    zonas: ["Centro", "Norte", "Sur"],
    servicios: servicios.map((s) => ({ tipo: s, etiqueta: s, rango: [0, 0] as [number, number], datos: {} })),
    conversaciones: conversacionesAutos(o.vocabulario),
    cuotas: { nuevo: 3, conversacion: 6, visita: 4, persona: 6, spam: 1 },
    tareas: [],
    notas: [],
    fuentes: { campana: "", anuncio: "" },
  };
}

/** El generador de una agencia de autos: el motor genérico, sin anuncios de Meta. */
export function generarAutos(o: OpcionesSemilla, ahora: Date): SemillaGenerada {
  const s = generarSector(datosAutos(o), o, ahora);
  for (const lead of Object.values(s.leads)) {
    if (lead.fuente?.tipo === "anuncio") delete lead.fuente;
  }
  return s;
}
