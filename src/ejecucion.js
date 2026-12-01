// Lectura del reporte de ejecución presupuestal por elemento PEP (sistema financiero transacción Z080 u otro sistema
// financiero con columnas equivalentes). Cada fila: fondo (fuente), elemento PEP, BPIN, meta producto,
// presupuesto definitivo, obligaciones y pagos ACUMULADOS al corte del reporte.
import { createRequire } from 'node:module';
const CORE = createRequire(import.meta.url)('./core/core.cjs');

const nk = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const str = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

// campo → nombres de columna aceptados (normalizados), en orden de preferencia
const COLS = {
  definitivo:   ['presupdefinitivo', 'presupuestodefinitivo', 'apropiaciondefinitiva', 'definitivo'],
  compromisos:  ['rpcejecutado', 'totalcompromisos', 'compromisos', 'registrospresupuestales'],
  obligaciones: ['totaloblig', 'totalobligaciones', 'obligaciones', 'obligado'],
  pagos:        ['totalpagos', 'pagos', 'pagado'],
  fondo:        ['fondo', 'codfondo', 'codigofondo', 'fuente', 'codfuente'],
  fondoNombre:  ['nombrefondo', 'descfondo', 'nombrefuente', 'fuentedefinanciacion'],
  mascara:      ['mascarafondo'],
  pep:          ['elementopep', 'pep', 'programa', 'codapropiacion'],
  pepDesc:      ['descpep', 'descripcionpep', 'denominacionpep'],
  bpin:         ['codbpindnp', 'bpin', 'codigobpin', 'codbpin'],
  proyecto:     ['proyecto', 'codproyecto'],
  metaCodigo:   ['metaproducto', 'codmetaproducto'],
  metaDesc:     ['descmp', 'descmetaproducto', 'descripcionmetaproducto'],
};
const REQ = ['definitivo', 'obligaciones', 'pagos', 'fondo', 'pep'];

function mapear(head, override = {}) {
  const h = head.map(nk), map = {}, usados = new Set();
  // Columnas elegidas por el usuario (por nombre de encabezado) tienen prioridad
  for (const [campo, nombre] of Object.entries(override || {})) {
    if (!(campo in COLS) || !nombre) continue;
    const i = h.findIndex((x, j) => !usados.has(j) && x === nk(nombre));
    if (i >= 0) { map[campo] = i; usados.add(i); }
  }
  for (const [campo, cands] of Object.entries(COLS)) {
    if (campo in map) continue;
    let i = -1;
    for (const c of cands) { i = h.findIndex((x, j) => !usados.has(j) && x === c); if (i >= 0) break; }
    if (i < 0) for (const c of cands) { i = h.findIndex((x, j) => !usados.has(j) && x.startsWith(c)); if (i >= 0) break; }
    if (i >= 0) { map[campo] = i; usados.add(i); }
  }
  return map;
}

// Corte desde el nombre del archivo: "... a Octubre 2026 ..." → {vigencia: 2026, mes: 10}
export function corteDesdeNombre(nombre) {
  const n = nk(nombre).replace(/\d+/g, (d) => ' ' + d + ' ');
  const meses = CORE.MESES.map(nk);
  let mes = 0; meses.forEach((m, i) => { if (n.includes(m)) mes = i + 1; });
  if (!mes) {   // abreviaturas pegadas al año: Oct2026, sep-2026, dic_2025
    const ab = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    const m2 = nk(nombre).match(/(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)[a-z]{0,6}(20\d{2})/);
    if (m2) mes = ab.indexOf(m2[1]) + 1;
  }
  const y = (String(nombre).match(/(20\d{2})/g) || []).map(Number).filter((x) => x >= 2000 && x <= 2100);
  // si el nombre empieza con fecha AAAAMMDD de generación, la vigencia es el año que acompaña al mes
  const vigencia = y.length ? y[y.length - 1] : 0;
  return mes && vigencia ? { vigencia, mes } : null;
}

// Formato del municipio: ejecución presupuestal por PRODUCTO (BPIN + código de producto MGA), con cruce SPI opcional
const COLS_PROD = {
  bpin: ['bpin', 'codigobpin', 'codbpin'], codigo: ['codproducto', 'codigoproducto', 'codigodeproducto'], producto: ['producto', 'nombreproducto'],
  fuentes: ['fuentes', 'fuente', 'fuentesdefinanciacion'], definitivo: ['pptodefinitivo', 'presupuestodefinitivo', 'definitivo'],
  compromisos: ['compromisos', 'compromisosppto'], obligaciones: ['obligacionesppto', 'obligaciones'], pagos: ['pagos', 'pagosppto'],
  spiVigente: ['valorvigentespi', 'vigentespi'], spiObligado: ['obligadospi'], metaVigencia: ['metavigencia'], avanceFisico: ['avancefisico'],
  estadoCruce: ['estadodelcruce', 'estadocruce'], observaciones: ['observaciones', 'observacion'],
};
const REQ_PROD = ['bpin', 'codigo', 'definitivo', 'obligaciones', 'pagos'];
function mapearCon(head, cols) {
  const h = head.map(nk), map = {}, usados = new Set();
  for (const [campo, cands] of Object.entries(cols)) {
    let i = -1;
    for (const k of cands) { i = h.findIndex((x, j) => !usados.has(j) && x === k); if (i >= 0) break; }
    if (i < 0) for (const k of cands) { i = h.findIndex((x, j) => !usados.has(j) && x.startsWith(k)); if (i >= 0) break; }
    if (i >= 0) { map[campo] = i; usados.add(i); }
  }
  return map;
}
function leerPorProducto(sheets) {
  for (const [hoja, rows] of Object.entries(sheets)) {
    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const map = mapearCon(rows[r] || [], COLS_PROD);
      if (!REQ_PROD.every((k) => k in map)) continue;
      const g = (x, k) => (k in map ? x[map[k]] : '');
      const n = (x, k) => (k in map && str(x[map[k]]) !== '' ? CORE.num(x[map[k]]) : null);
      const filas = [];
      for (const x of rows.slice(r + 1)) {
        if (!x) continue;
        const bpin = str(g(x, 'bpin')).replace(/\D/g, ''), codigo = str(g(x, 'codigo')).replace(/\D/g, '');
        if (!bpin || !codigo) continue;
        filas.push({ bpin, codigo, producto: str(g(x, 'producto')).slice(0, 400), fuentes: str(g(x, 'fuentes')).slice(0, 400),
          definitivo: n(x, 'definitivo'), compromisos: n(x, 'compromisos'), obligaciones: n(x, 'obligaciones'), pagos: n(x, 'pagos'),
          spiVigente: n(x, 'spiVigente'), spiObligado: n(x, 'spiObligado'), metaVigencia: n(x, 'metaVigencia'), avanceFisico: n(x, 'avanceFisico'),
          estadoCruce: str(g(x, 'estadoCruce')).slice(0, 60), observaciones: str(g(x, 'observaciones')).slice(0, 600) });
      }
      if (!filas.length) continue;
      const columnas = Object.fromEntries(Object.entries(map).map(([k, i]) => [k, str(rows[r][i])]));
      return { formato: 'producto', hoja, columnas, numericas: [], filas };
    }
  }
  return null;
}

// Formato por PROYECTO × FUENTE (p. ej. hoja "Proyecto x Fuente" del cruce Z080 vs PIIP): BPIN, fondo/máscara, fuente,
// presupuesto, compromisos, obligaciones y pagos. Se reparte a las actividades × fuente por prorrateo del definitivo.
const COLS_FTE = {
  bpin: ['bpin', 'codigobpin', 'codbpin'], proyecto: ['proyecto'], nombreCorto: ['nombrecorto'],
  mascara: ['mascarafondo', 'mascara'], codigoFondo: ['codigofondo', 'fondo'], fuente: ['fuente', 'nombrefuente', 'nombrefondo'],
  definitivo: ['presupuesto', 'presupuestodefinitivo', 'pptodefinitivo'], compromisos: ['compromisos'], obligaciones: ['obligaciones'], pagos: ['pagos'],
};
function leerPorFuente(sheets) {
  for (const [hoja, rows] of Object.entries(sheets)) {
    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const head = (rows[r] || []).map(nk);
      if (head.some((h) => h.startsWith('codproducto') || h === 'programa' || h.startsWith('elementopep'))) continue;
      const map = mapearCon(rows[r] || [], COLS_FTE);
      if (!['bpin', 'definitivo', 'obligaciones', 'pagos'].every((k) => k in map) || !('mascara' in map || 'codigoFondo' in map) || !('fuente' in map)) continue;
      const g = (x, k) => (k in map ? x[map[k]] : '');
      const n = (x, k) => (k in map && str(x[map[k]]) !== '' ? CORE.num(x[map[k]]) : null);
      const filas = [];
      for (const x of rows.slice(r + 1)) {
        if (!x) continue;
        const bpin = str(g(x, 'bpin')).replace(/\D/g, '');
        if (!bpin) continue;
        filas.push({ bpin, proyecto: str(g(x, 'proyecto')), nombreCorto: str(g(x, 'nombreCorto')), mascara: str(g(x, 'mascara')), codigoFondo: str(g(x, 'codigoFondo')),
          fuente: str(g(x, 'fuente')).slice(0, 200), definitivo: n(x, 'definitivo'), compromisos: n(x, 'compromisos'), obligaciones: n(x, 'obligaciones'), pagos: n(x, 'pagos') });
      }
      if (!filas.length) continue;
      return { formato: 'fuente', hoja, columnas: Object.fromEntries(Object.entries(map).map(([k, i]) => [k, str(rows[r][i])])), numericas: [], filas };
    }
  }
  return null;
}

export function leerEjecucion(sheets, override) {
  try { return { formato: 'pep', ...leerPorPep(sheets, override) }; }
  catch (e) {
    const p = leerPorProducto(sheets);
    if (p) return p;
    const f = leerPorFuente(sheets);
    if (f) return f;
    throw new Error('No se reconoció el reporte. Se aceptan dos formatos: (1) por elemento PEP con fondo, presupuesto definitivo, obligaciones y pagos (Z080); (2) por producto con BPIN, código de producto, presupuesto definitivo, obligaciones y pagos (ejecución del municipio o cruce con SPI); (3) por proyecto × fuente con BPIN, máscara o código de fondo, fuente, presupuesto, compromisos, obligaciones y pagos.');
  }
}

function leerPorPep(sheets, override) {
  let mejor = null;
  for (const [hoja, rows] of Object.entries(sheets)) {
    for (let r = 0; r < Math.min(rows.length, 25); r++) {
      const map = mapear(rows[r] || [], override);
      if (REQ.every((k) => k in map)) { mejor = { hoja, fila: r, map, rows }; break; }
    }
    if (mejor) break;
  }
  if (!mejor) throw new Error('No se encontró una hoja con las columnas del reporte de ejecución por elemento PEP: fondo, elemento PEP (o Programa), presupuesto definitivo, total obligaciones y total pagos.');
  const { map, rows } = mejor;
  const g = (r, k) => (k in map ? r[map[k]] : '');
  const filas = [];
  for (const r of rows.slice(mejor.fila + 1)) {
    if (!r || !r.some((x) => str(x) !== '')) continue;
    const pep = str(g(r, 'pep'));
    if (!pep || /^total/i.test(str(r[0]))) continue;
    const v = { definitivo: CORE.num(g(r, 'definitivo')), compromisos: 'compromisos' in map ? CORE.num(g(r, 'compromisos')) : null, obligaciones: CORE.num(g(r, 'obligaciones')), pagos: CORE.num(g(r, 'pagos')) };
    if (!v.definitivo && !v.obligaciones && !v.pagos) continue;
    filas.push({ pep, pepDesc: str(g(r, 'pepDesc')).slice(0, 400), fondo: str(g(r, 'fondo')), fondoNombre: str(g(r, 'fondoNombre')).slice(0, 200), mascara: str(g(r, 'mascara')),
      bpin: str(g(r, 'bpin')).replace(/\D/g, ''), proyecto: str(g(r, 'proyecto')), metaCodigo: str(g(r, 'metaCodigo')), metaDesc: str(g(r, 'metaDesc')).slice(0, 600), ...v });
  }
  if (!filas.length) throw new Error('El reporte no tiene filas con valores.');
  const columnas = Object.fromEntries(Object.entries(map).map(([k, i]) => [k, str(rows[mejor.fila][i])]));
  // Columnas numéricas con su total, para que el usuario confirme o cambie cuál alimenta cada campo
  const head = rows[mejor.fila] || [], datos = rows.slice(mejor.fila + 1);
  const numericas = head.map((nombre, i) => {
    const nums = datos.map((r) => r && r[i]).filter((v) => typeof v === 'number');
    return nums.length > datos.length * 0.5 && str(nombre) ? { nombre: str(nombre), total: nums.reduce((s, v) => s + v, 0) } : null;
  }).filter(Boolean);
  return { hoja: mejor.hoja, columnas, numericas, filas };
}
