import type { LanguageModelUsage } from "ai";
import { logError } from "./log";
import { estadoUsoIa, registrarUsoIa } from "./uso-ia";

// Lo que el asistente de WhatsApp hace con el límite y el registro de uso de IA de su agencia. Si la base de datos
// falla, el asistente NO deja de contestar (falla abierto): el uso quedaría sin anotar y el error, en el registro.

/** ¿La agencia llegó a su límite y está configurado para bloquear? */
export async function limiteIaSuperado(): Promise<boolean> {
  try {
    return (await estadoUsoIa()).bloqueado;
  } catch (e) {
    logError("al comprobar el límite de IA", e);
    return false;
  }
}

export async function anotarUsoAsistente(modelo: string, uso: LanguageModelUsage | null | undefined, resultado: "ok" | "error" | "bloqueado"): Promise<void> {
  try {
    await registrarUsoIa({
      modelo,
      origen: "asistente",
      operacion: "responder",
      tokensEntrada: uso?.inputTokens ?? 0,
      tokensSalida: uso?.outputTokens ?? 0,
      resultado,
    });
  } catch (e) {
    logError("al anotar el uso de IA", e);
  }
}
