"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { destinoSeguro } from "@/lib/acceso";
import { api, Aviso, Boton, CajaAcceso, Campo, useFormulario } from "./ui";

export function Login(p: { volver: string | null; faltantes: string[] }) {
  const [email, setEmail] = useState("");
  const [clave, setClave] = useState("");
  const f = useFormulario();
  if (p.faltantes.length) {
    return (
      <CajaAcceso titulo="Inicio de sesión sin configurar" subtitulo="Este servidor todavía no tiene lo necesario para iniciar sesión.">
        <Aviso tipo="info">
          Falta configurar: {p.faltantes.join(", ")}. Hasta entonces no se puede entrar: no hay una puerta abierta por omisión.
        </Aviso>
      </CajaAcceso>
    );
  }
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    void f.enviar(
      () => api<{ destino: string }>("/api/auth/entrar", { email, clave }),
      (r) => {
        const d = r.datos.destino;
        location.assign(p.volver && d === "/panel" ? destinoSeguro(p.volver) : d);
      },
    );
  };
  return (
    <CajaAcceso titulo="Gestioná tu agencia" subtitulo="Clientes, vehículos y consultas en un solo lugar.">
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <Campo etiqueta="Correo electrónico" tipo="email" valor={email} alCambiar={setEmail} auto="username" requerido />
        <Campo etiqueta="Contraseña" tipo="password" valor={clave} alCambiar={setClave} auto="current-password" requerido />
        {f.error && <Aviso tipo="error">{f.error}</Aviso>}
        <Boton tipo="submit" cargando={f.enviando}>Ingresar</Boton>
        <Link href="/recuperar" className="text-[14px] text-secundario underline-offset-2 hover:underline">Recuperar contraseña</Link>
        <p className="mt-6 border-t border-linea pt-4 text-[12px] leading-4 text-secundario">¿No tenés cuenta? Se crea con la invitación de tu agencia.</p>
      </form>
    </CajaAcceso>
  );
}

export function Recuperar() {
  const [email, setEmail] = useState("");
  const [enlace, setEnlace] = useState<string | null>(null);
  const f = useFormulario();
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    void f.enviar(
      () => api<{ mensaje: string; enlaceDePrueba?: string }>("/api/auth/recuperar", { email }),
      (r) => {
        f.setMensaje(r.datos.mensaje);
        setEnlace(r.datos.enlaceDePrueba ?? null);
      },
    );
  };
  return (
    <CajaAcceso titulo="Recuperar la contraseña" subtitulo="Te mandamos un enlace para elegir una nueva.">
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <Campo etiqueta="Correo" tipo="email" valor={email} alCambiar={setEmail} auto="username" requerido />
        {f.error && <Aviso tipo="error">{f.error}</Aviso>}
        {f.mensaje && <Aviso tipo="ok">{f.mensaje}</Aviso>}
        {enlace && (
          <Aviso tipo="info">
            Modo de prueba (sin envío de correo): <a className="underline" href={enlace}>abrir el enlace para restablecer</a>.
          </Aviso>
        )}
        <Boton tipo="submit" cargando={f.enviando}>Enviar enlace</Boton>
        <Link href="/entrar" className="text-[13px] text-secundario underline">Volver a entrar</Link>
      </form>
    </CajaAcceso>
  );
}

export function Restablecer(p: { token: string | null }) {
  const [clave, setClave] = useState("");
  const [otra, setOtra] = useState("");
  const [token, setToken] = useState(p.token ?? "");
  const f = useFormulario();
  // Con Supabase el enlace del correo trae el access_token en el fragmento (#access_token=...).
  const delFragmento = typeof location !== "undefined" ? new URLSearchParams(location.hash.slice(1)).get("access_token") : null;
  const credencial = token || delFragmento || "";
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    if (clave !== otra) return f.setError("Las dos contraseñas no coinciden");
    void f.enviar(
      () => api("/api/auth/restablecer", { token: credencial, clave }),
      () => location.assign("/entrar"),
    );
  };
  return (
    <CajaAcceso titulo="Elige una contraseña nueva" subtitulo="Al menos 10 caracteres.">
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        {!credencial && <Campo etiqueta="Código del enlace" valor={token} alCambiar={setToken} />}
        <Campo etiqueta="Contraseña nueva" tipo="password" valor={clave} alCambiar={setClave} auto="new-password" requerido />
        <Campo etiqueta="Repite la contraseña" tipo="password" valor={otra} alCambiar={setOtra} auto="new-password" requerido />
        {f.error && <Aviso tipo="error">{f.error}</Aviso>}
        <Boton tipo="submit" cargando={f.enviando}>Cambiar contraseña</Boton>
      </form>
    </CajaAcceso>
  );
}

export interface DatosInvitacion {
  token: string;
  agencia: string;
  email: string;
  rol: string;
  estado: string;
  cuentaExiste: boolean;
  /** Si ya hay una sesión abierta. */
  conSesion: boolean;
}

const TEXTO_ESTADO: Record<string, string> = {
  usada: "Esta invitación ya se usó.",
  revocada: "Esta invitación fue cancelada por la agencia.",
  vencida: "Esta invitación venció. Pide que te manden una nueva.",
  agencia_inactiva: "La agencia no está activa en este momento.",
};

export function Invitacion(p: { datos: DatosInvitacion | null }) {
  const d = p.datos;
  const [nombre, setNombre] = useState("");
  const [clave, setClave] = useState("");
  const f = useFormulario();
  if (!d) return <CajaAcceso titulo="Invitación no encontrada"><Aviso tipo="error">El enlace no es válido. Revisa que lo hayas copiado completo.</Aviso></CajaAcceso>;
  if (d.estado !== "pendiente") {
    return <CajaAcceso titulo="Invitación no disponible"><Aviso tipo="error">{TEXTO_ESTADO[d.estado] ?? "No se puede usar."}</Aviso></CajaAcceso>;
  }
  const titulo = `Te invitaron a ${d.agencia}`;
  const sub = `Como ${d.rol}, con ${d.email}.`;
  const aceptar = () =>
    void f.enviar(() => api<{ destino: string }>("/api/auth/aceptar", { token: d.token }), (r) => location.assign(r.datos.destino));
  if (d.conSesion) {
    return (
      <CajaAcceso titulo={titulo} subtitulo={sub}>
        <div className="flex flex-col gap-3">
          <p className="text-[13px] text-secundario">Solo la cuenta de {d.email} puede aceptarla.</p>
          {f.error && <Aviso tipo="error">{f.error}</Aviso>}
          <Boton cargando={f.enviando} alClic={aceptar}>Aceptar invitación</Boton>
        </div>
      </CajaAcceso>
    );
  }
  if (d.cuentaExiste) {
    return (
      <CajaAcceso titulo={titulo} subtitulo={sub}>
        <p className="mb-3 text-[13px] text-secundario">Ya tienes una cuenta con ese correo: inicia sesión y vuelve a abrir este enlace para aceptarla.</p>
        <Link href={`/entrar?volver=${encodeURIComponent(`/invitacion?token=${d.token}`)}`} className={`${"inline-flex h-9 items-center rounded-[8px] bg-tinta px-3.5 text-[13px] font-medium text-white"}`}>Iniciar sesión</Link>
      </CajaAcceso>
    );
  }
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    void f.enviar(
      () => api<{ destino: string; confirmarCorreo?: boolean }>("/api/auth/registro", { token: d.token, nombre, clave }),
      (r) => {
        if (r.datos.confirmarCorreo) f.setMensaje("Cuenta creada. Confirma tu correo desde el mensaje que te enviamos y luego inicia sesión.");
        else location.assign(r.datos.destino);
      },
    );
  };
  return (
    <CajaAcceso titulo={titulo} subtitulo={sub}>
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <Campo etiqueta="Tu nombre" valor={nombre} alCambiar={setNombre} auto="name" requerido maximo={120} />
        <Campo etiqueta="Contraseña" tipo="password" valor={clave} alCambiar={setClave} auto="new-password" ayuda="Al menos 10 caracteres." requerido />
        {f.error && <Aviso tipo="error">{f.error}</Aviso>}
        {f.mensaje && <Aviso tipo="ok">{f.mensaje}</Aviso>}
        <Boton tipo="submit" cargando={f.enviando}>Crear cuenta y entrar</Boton>
      </form>
    </CajaAcceso>
  );
}
