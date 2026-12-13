import { describe, expect, it } from "vitest";
import { CATALOGO_DOCUMENTOS, esEstadoDoc, esTipoDoc, fechasPorCambio, resumirDocumentacion } from "./documentacion";

describe("documentación por auto", () => {
  it("el catálogo separa legal, opcional y comercial, y solo marca como verificado lo respaldado por fuente", () => {
    expect(new Set(CATALOGO_DOCUMENTOS.map((t) => t.categoria))).toEqual(new Set(["legal", "opcional", "comercial"]));
    expect(CATALOGO_DOCUMENTOS.filter((t) => t.verificado).map((t) => t.id)).toEqual(["informe_dominio"]);
    expect(new Set(CATALOGO_DOCUMENTOS.map((t) => t.id)).size).toBe(CATALOGO_DOCUMENTOS.length);
  });
  it("valida estados y tipos", () => {
    expect(esEstadoDoc("recibido")).toBe(true);
    expect(esEstadoDoc("aprobado")).toBe(false);
    expect(esTipoDoc("titulo")).toBe(true);
    expect(esTipoDoc("inventado")).toBe(false);
  });
  it("sin nada cargado: sin iniciar y todos los legales pendientes", () => {
    const r = resumirDocumentacion([]);
    expect(r.estado).toBe("sin_iniciar");
    expect(r.legalesPendientes).toHaveLength(CATALOGO_DOCUMENTOS.filter((t) => t.categoria === "legal").length);
  });
  it("completa solo cuando cada legal está recibido o no aplica; lo opcional y comercial no bloquean", () => {
    const legales = CATALOGO_DOCUMENTOS.filter((t) => t.categoria === "legal").map((t, i) => ({ tipo: t.id, estado: (i % 2 ? "recibido" : "no_aplica") as "recibido" | "no_aplica" }));
    expect(resumirDocumentacion(legales).estado).toBe("completa");
    expect(resumirDocumentacion([...legales, { tipo: "peritaje", estado: "pendiente" }, { tipo: "garantia", estado: "pendiente" }]).estado).toBe("completa");
  });
  it("un legal con observaciones o aún solicitado deja la documentación incompleta", () => {
    const legales = CATALOGO_DOCUMENTOS.filter((t) => t.categoria === "legal").map((t) => ({ tipo: t.id, estado: "recibido" as const }));
    expect(resumirDocumentacion(legales.map((d, i) => (i === 0 ? { ...d, estado: "observado" as const } : d)))).toMatchObject({ estado: "incompleta", legalesObservados: ["titulo"] });
    expect(resumirDocumentacion(legales.map((d, i) => (i === 1 ? { ...d, estado: "solicitado" as const } : d)))).toMatchObject({ estado: "incompleta", legalesPendientes: ["cedula"] });
  });
  it("las fechas se completan solas: se pide, llega, y volver a pendiente las borra", () => {
    expect(fechasPorCambio(undefined, "solicitado", 100)).toEqual({ solicitadoEn: 100, resultadoEn: null });
    expect(fechasPorCambio({ estado: "solicitado", solicitadoEn: 100, resultadoEn: null }, "recibido", 200)).toEqual({ solicitadoEn: 100, resultadoEn: 200 });
    expect(fechasPorCambio(undefined, "recibido", 300)).toEqual({ solicitadoEn: 300, resultadoEn: 300 });
    expect(fechasPorCambio({ estado: "recibido", solicitadoEn: 100, resultadoEn: 200 }, "pendiente", 400)).toEqual({ solicitadoEn: null, resultadoEn: null });
  });
});
