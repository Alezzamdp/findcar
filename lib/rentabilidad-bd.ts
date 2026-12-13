// Rentabilidad de la agencia: lee stock, costos privados y gastos de ESTA agencia y aplica las reglas puras de
// rentabilidad.ts. Exige «ver_costos»: sin ese permiso no se devuelve ni una cifra (falla en voz alta, no manda ceros).

import { exigir } from "./agencia-actual";
import { enAgencia } from "./bd";
import { resumirPorVendedor, type ResumenVendedor, gananciaRealizada, margenPotencial, resumirCartera, capitalInmovilizado, diasHastaVenta, rentabilidadPct, type GananciaRealizada, type Propiedad, type ResumenCartera, type UnidadFinanciera } from "./rentabilidad";

export interface FilaRentabilidad {
  vehiculoId: string;
  codigo: string;
  nombre: string;
  estado: string;
  propiedad: Propiedad;
  moneda: "ARS" | "USD";
  costoCargado: boolean;
  capitalInmovilizado: number | null;
  margenPotencial: number | null;
  /** Solo vendidos con precio de venta real cargado; vendido sin ese dato queda en `faltaPrecioReal`. */
  gananciaRealizada: GananciaRealizada | null;
  rentabilidadPct: number | null;
  diasHastaVenta: number | null;
  faltaPrecioReal: boolean;
  vendedorId: string | null;
  /** Lo cargado, para editarlo en la ficha. */
  datos: { precioVentaReal: number | null; participacionInversorPct: number | null; comisionConsignacionPct: number | null; comisionVendedor: number | null };
}

export interface PanelRentabilidad {
  filas: FilaRentabilidad[];
  carteras: ResumenCartera[];
  /** Ventas con precio real por vendedor (con nombre). */
  porVendedor: (ResumenVendedor & { nombre: string })[];
}

interface Fila {
  id: string; codigo: string; marca: string; modelo: string; anio: number | null; estado: string; moneda: "ARS" | "USD";
  precio: number | null; ingreso: string | number;
  costo: number | null; precio_venta_real: number | null; propiedad: Propiedad | null;
  participacion_inversor_pct: number | null; comision_consignacion_pct: number | null; comision_vendedor: number | null; vendedor_id: string | null;
  gastos: string | number | null; vendido_en: string | number | null;
}

export async function leerRentabilidad(): Promise<PanelRentabilidad> {
  return enAgencia(async ({ q, ag, ambito }) => {
    exigir(ambito, "ver_costos");
    const filas = await q.filas<Fila>(
      `SELECT v.id, v.codigo, v.marca, v.modelo, v.anio, v.estado, v.moneda, v.precio, v.ingreso,
              c.costo, c.precio_venta_real, c.propiedad, c.participacion_inversor_pct, c.comision_consignacion_pct, c.comision_vendedor, c.vendedor_id,
              (SELECT COALESCE(SUM(g.monto), 0) FROM vehiculo_gastos g WHERE g.agencia_id = v.agencia_id AND g.vehiculo_id = v.id) AS gastos,
              (SELECT MAX(e.ts) FROM vehiculo_eventos e WHERE e.agencia_id = v.agencia_id AND e.vehiculo_id = v.id AND e.tipo = 'venta') AS vendido_en
         FROM vehiculos v LEFT JOIN vehiculo_costos c ON c.agencia_id = v.agencia_id AND c.vehiculo_id = v.id
        WHERE v.agencia_id = $1 ORDER BY v.ingreso DESC`,
      [ag],
    );
    const unidades: UnidadFinanciera[] = [];
    const ventas: { vendedorId: string | null; unidad: UnidadFinanciera }[] = [];
    const out: FilaRentabilidad[] = filas.map((f) => {
      const vendido = f.estado === "vendido";
      const u: UnidadFinanciera = {
        propiedad: f.propiedad ?? "propio",
        moneda: f.moneda,
        costo: f.costo,
        gastos: Number(f.gastos ?? 0),
        precioLista: f.precio,
        // Un vendido sin precio real NO se toma por el de lista: se avisa y no se inventa la ganancia.
        precioFinal: vendido ? f.precio_venta_real : null,
        comisionVendedor: f.comision_vendedor,
        participacionInversorPct: f.participacion_inversor_pct,
        comisionConsignacionPct: f.comision_consignacion_pct,
        ingreso: Number(f.ingreso),
        vendidoEn: f.vendido_en === null ? null : Number(f.vendido_en),
      };
      // Los vendidos sin precio real no entran a la cartera (ni como en stock ni como realizados).
      if (!vendido || f.precio_venta_real !== null) unidades.push(u);
      if (vendido && f.precio_venta_real !== null) ventas.push({ vendedorId: f.vendedor_id, unidad: u });
      return {
        vehiculoId: f.id, codigo: f.codigo, nombre: [f.marca, f.modelo, f.anio].filter(Boolean).join(" "), estado: f.estado,
        propiedad: u.propiedad, moneda: f.moneda, costoCargado: f.costo !== null,
        capitalInmovilizado: vendido ? null : capitalInmovilizado(u),
        margenPotencial: vendido ? null : margenPotencial(u),
        gananciaRealizada: gananciaRealizada(u),
        rentabilidadPct: rentabilidadPct(u),
        diasHastaVenta: diasHastaVenta(u),
        faltaPrecioReal: vendido && f.precio_venta_real === null,
        vendedorId: f.vendedor_id,
        datos: { precioVentaReal: f.precio_venta_real, participacionInversorPct: f.participacion_inversor_pct, comisionConsignacionPct: f.comision_consignacion_pct, comisionVendedor: f.comision_vendedor },
      };
    });
    const equipo = await q.filas<{ usuario_id: string; nombre: string }>("SELECT usuario_id, nombre FROM private.equipo_basico()");
    const nombreDe = new Map(equipo.map((e) => [e.usuario_id, e.nombre]));
    const porVendedor = (resumirPorVendedor(ventas) ?? []).map((r) => ({ ...r, nombre: r.vendedorId ? (nombreDe.get(r.vendedorId) ?? "Ya no está en el equipo") : "Sin vendedor cargado" }));
    return { porVendedor, filas: out, carteras: (["ARS", "USD"] as const).map((m) => resumirCartera(unidades, m)).filter((c) => c.unidadesEnStock + c.unidadesVendidas > 0) };
  });
}
