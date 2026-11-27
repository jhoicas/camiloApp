// Ejecución presupuestal de egresos de INVERSIÓN por rubro (formato del sistema financiero del municipio):
// una fila por rubro con BPIN (columna PROYECTO), código de producto MGA, fuente (código y nombre), cuenta (CODIGO),
// presupuesto definitivo, compromisos, obligaciones y pagos (acumulados al corte).
// Se lleva a los registros actividad × fuente del banco:
//   - definitivo  → valor actualizado del PROYECTO (registro actividad × fuente)
//   - compromisos, obligaciones, pagos → SEGUIMIENTO del mes
// Si el producto tiene varias actividades, se reparte en proporción al costo vigente de cada actividad en PIIP (prorrateo).
import { createRequire } from 'node:module';
const CORE = createRequire(import.meta.url)('./core/core.cjs');

const nk = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const str = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

export function leerRubros(sheets) {
  // Se prefiere la hoja con columnas "acumulado" (Hoja1 del reporte); si no, la que tenga las columnas básicas
  let mejor = null;
  for (const [hoja, rows] of Object.entries(sheets)) {
    for (let r = 0; r < Math.min(rows.length, 15); r++) {
      const h = (rows[r] || []).map(nk);
      const iNom = h.indexOf('nomfuente');
      if (iNom < 1 || !h.includes('producto') || !h.includes('ptodefinitivo') || !h.includes('proyecto')) continue;
      const cand = { hoja, fila: r, h, puntos: h.some((x) => x.endsWith('acumulado')) ? 2 : 1 };
      if (!mejor || cand.puntos > mejor.puntos) mejor = cand;
      break;
    }
  }
  if (!mejor) return null;
  const { h, fila } = mejor, rows = sheets[mejor.hoja];
  const i = (k) => h.indexOf(k);
  const iAc = (k) => (h.indexOf(k + 'acumulado') >= 0 ? h.indexOf(k + 'acumulado') : h.indexOf(k));
  const C = { bpin: i('proyecto'), nomProy: i('nomproyecto'), producto: i('producto'), nomProd: i('nombreproducto'), sector: i('nombresector'), cuenta: i('codigo'),
    fuente: i('nomfuente') - 1, nomFuente: i('nomfuente'), grupo: h[0] === 'fuente' && i('nomfuente') - 1 !== 0 ? 0 : -1,
    definitivo: i('ptodefinitivo'), compromisos: iAc('compromisos'), obligaciones: iAc('obligaciones'), pagos: i('pagos') };
  const filas = [];
  for (const r of rows.slice(fila + 1)) {
    if (!r || !r.some((v) => str(v))) continue;
    const bpin = str(r[C.bpin]).replace(/\D/g, '');
    const producto = str(r[C.producto]).replace(/\D/g, '');
    if (!/^\d{8,15}$/.test(bpin) || !producto) continue;
    const cuenta = str(r[C.cuenta]);
    filas.push({ bpin, proyecto: str(r[C.nomProy]).slice(0, 300), producto, nombreProducto: str(r[C.nomProd]).slice(0, 300), sector: str(r[C.sector]),
      fuente: str(r[C.fuente]), nombreFuente: str(r[C.nomFuente]).slice(0, 200), grupo: C.grupo >= 0 ? str(r[C.grupo]) : '', cuenta,
      ccpet: cuenta.split('.' + producto)[0] || '',   // 2.3.2.02.02.008.1202002.83 → CCPET 2.3.2.02.02.008
      definitivo: CORE.num(r[C.definitivo]), compromisos: CORE.num(r[C.compromisos]), obligaciones: CORE.num(r[C.obligaciones]), pagos: CORE.num(r[C.pagos]) });
  }
  if (!filas.length) return null;
  const columnas = Object.fromEntries(Object.entries(C).filter(([, v]) => v >= 0).map(([k, v]) => [k, str(rows[fila][v])]));
  return { formato: 'rubro', hoja: mejor.hoja, columnas, numericas: [], filas };
}
