// "Presupuesto detallado del proyecto de inversión" (formato FO-M1-P1-24): una fila por actividad y fuente de
// financiación (la actividad se repite cuando cambia la fuente), con cuenta CCPET, unidad, cantidad y valor apropiado.
// Se lleva al banco como registros actividad × fuente con su valor definitivo del corte.
import { createRequire } from 'node:module';
const CORE = createRequire(import.meta.url)('./core/core.cjs');

const nk = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const str = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const norm = (s) => str(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const COLS = {
  objetivo: ['objetivosespecificos', 'objetivoespecifico'], producto: ['productomga', 'producto'], entregable: ['entregable'],
  actividad: ['actividaddelproyecto', 'actividad'], fuente: ['fuentedefinanciacion', 'fuente'],
  ccpetCodigo: ['codigo'], ccpetNombre: ['nombrecuenta'], unidad: ['unidaddemedida'], cantidad: ['cantidad'],
  apropiado: ['valordelaactividadapropiad', 'valorapropiado'], nacion: ['valordelaactividadaplica', 'valornacion'],
  porGestionar: ['recursosporgestionar'], valorTotal: ['valortotaldelproyecto'],
};

// "1.2.3.2.29.05.01 Destinacion preferente..." → {codigo, nombre}
export function partirFuente(t) {
  const s = str(t);
  const m = s.match(/^([0-9]+(?:\.[0-9]+)+)\s*(.*)$/);   // el código puede venir pegado al nombre: "1.2.3.1.06.01Impuesto…"
  return m ? { codigo: m[1], nombre: str(m[2]) || m[1] } : { codigo: '', nombre: s };
}

// Valor de la celda a la derecha de un rótulo del encabezado (VIGENCIA, CÓDIGO BPIN, CÓDIGO PI, NOMBRE DEL PROYECTO…)
function rotulo(rows, hasta, pruebas) {
  for (let r = 0; r <= hasta; r++) {
    const fila = rows[r] || [];
    for (let c = 0; c < fila.length; c++) {
      const k = nk(fila[c]);
      if (!k || !pruebas.some((p) => k.includes(p))) continue;
      for (let d = c + 1; d < fila.length; d++) if (str(fila[d])) return str(fila[d]);
    }
  }
  return '';
}

export function esPresupuestoDetallado(sheets) {
  return Object.values(sheets).some((rows) => rows.slice(0, 30).some((f) => { const h = (f || []).map(nk); return h.includes('actividaddelproyecto') && h.some((x) => x.startsWith('fuentedefinanciacion')); }));
}

export function leerPresupuestoDetallado(sheets) {
  for (const [hoja, rows] of Object.entries(sheets)) {
    const hi = rows.slice(0, 30).findIndex((f) => { const h = (f || []).map(nk); return h.includes('actividaddelproyecto') && h.some((x) => x.startsWith('fuentedefinanciacion')); });
    if (hi < 0) continue;
    // Encabezado en dos niveles: la fila de grupos (arriba) completa las celdas vacías
    const head = (rows[hi] || []).map((x, i) => str(x) || str((rows[hi - 1] || [])[i]));
    const h = head.map(nk), map = {}, usados = new Set();
    for (const [campo, cands] of Object.entries(COLS)) {
      let i = -1;
      for (const k of cands) { i = h.findIndex((x, j) => !usados.has(j) && x === k); if (i >= 0) break; }
      if (i < 0) for (const k of cands) { i = h.findIndex((x, j) => !usados.has(j) && x.startsWith(k)); if (i >= 0) break; }
      if (i >= 0) { map[campo] = i; usados.add(i); }
    }
    if (!('actividad' in map) || !('fuente' in map) || !('apropiado' in map)) continue;
    const meta = {
      vigencia: Number(rotulo(rows, hi, ['vigencia'])) || null,
      bpin: rotulo(rows, hi, ['bpin']).replace(/\D/g, ''),
      codigoPi: rotulo(rows, hi, ['codigopi']),
      proyecto: rotulo(rows, hi, ['nombredelproyecto']),
      entidad: rotulo(rows, hi, ['entidaddependencia', 'entidad']),
    };
    const g = (x, k) => (k in map ? x[map[k]] : '');
    const num = (x, k) => (k in map && str(x[map[k]]) !== '' ? CORE.num(x[map[k]]) : null);
    const filas = [];
    let ant = { objetivo: '', producto: '', actividad: '', ccpetCodigo: '', ccpetNombre: '', unidad: '', cantidad: null };
    for (const x of rows.slice(hi + 1)) {
      if (!x || !x.some((v) => str(v))) continue;
      // Fin de la tabla: subtotal/total. Lo que sigue son notas y firmas (nombres de personas): no se lee.
      if (x.some((v) => /^(sub)?total/.test(nk(v))) || /^nota/.test(nk(x[0]))) break;
      const act = str(g(x, 'actividad'));
      const nuevaAct = !!act;
      const cur = {
        objetivo: str(g(x, 'objetivo')) || ant.objetivo,
        producto: str(g(x, 'producto')) || ant.producto,
        actividad: act || ant.actividad,
        // la cuenta CCPET, unidad y cantidad se heredan de la fila de la actividad en las filas de fuentes adicionales
        ccpetCodigo: str(g(x, 'ccpetCodigo')) || (nuevaAct ? '' : ant.ccpetCodigo),
        ccpetNombre: str(g(x, 'ccpetNombre')) || (nuevaAct ? '' : ant.ccpetNombre),
        unidad: str(g(x, 'unidad')) || (nuevaAct ? '' : ant.unidad),
        cantidad: num(x, 'cantidad') ?? (nuevaAct ? null : ant.cantidad),
      };
      ant = cur;
      const ftxt = str(g(x, 'fuente'));
      const ap = num(x, 'apropiado'), na = num(x, 'nacion'), pg = nuevaAct ? num(x, 'porGestionar') : null;
      if (!cur.actividad || (!ftxt && ap == null && na == null && pg == null)) continue;
      if (/^total/i.test(cur.actividad)) continue;
      const f = partirFuente(ftxt || 'Por asignar');
      filas.push({ ...cur, fuenteCodigo: f.codigo, fuenteNombre: f.nombre, definitivo: (ap || 0) + (na || 0), tieneValor: ap != null || na != null, porGestionar: pg });
    }
    if (!filas.length) continue;
    return { formato: 'detalle', hoja, meta, columnas: Object.fromEntries(Object.entries(map).map(([k, i]) => [k, head[i]])), filas };
  }
  throw new Error('No se encontró la hoja del presupuesto detallado del proyecto (columnas ACTIVIDAD DEL PROYECTO, FUENTE DE FINANCIACIÓN y VALOR DE LA ACTIVIDAD).');
}

// Corte desde una fecha en el nombre: "18-11-2026" → {vigencia: 2026, mes: 11}
export function corteDesdeFecha(nombre) {
  const m = String(nombre).match(/(\d{1,2})[-_. ](\d{1,2})[-_. ](20\d{2})/);
  if (m && +m[2] >= 1 && +m[2] <= 12) return { vigencia: +m[3], mes: +m[2] };
  const m2 = String(nombre).match(/(20\d{2})(\d{2})(\d{2})/);
  if (m2 && +m2[2] >= 1 && +m2[2] <= 12) return { vigencia: +m2[1], mes: +m2[2] };
  return null;
}

// Emparejar actividades del presupuesto con las del banco (mismo proyecto): igual nombre o el más parecido
const palabras = (s) => new Set(norm(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 2));
function parecido(a, b) {
  const A = palabras(a), B = palabras(b);
  if (!A.size || !B.size) return 0;
  let i = 0; A.forEach((w) => { if (B.has(w)) i++; });
  return i / (A.size + B.size - i);
}
const inicio = (s) => norm(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean).slice(0, 4).join(' ');
export function emparejar(actividadesBanco, nombre) {
  const n = norm(nombre);
  const exacta = actividadesBanco.find((a) => norm(a.nombre) === n);
  if (exacta) return { actividad: exacta, puntaje: 1 };
  // misma redacción inicial (p. ej. «Organizar mesas de trabajo …» en la MGA y en el presupuesto)
  const ini = inicio(nombre);
  const porInicio = ini.split(' ').length === 4 ? actividadesBanco.filter((a) => inicio(a.nombre) === ini) : [];
  if (porInicio.length === 1) return { actividad: porInicio[0], puntaje: 0.65 };
  let mejor = null, pm = 0;
  for (const a of actividadesBanco) { const p = parecido(a.nombre, nombre); if (p > pm) { pm = p; mejor = a; } }
  return pm >= 0.6 ? { actividad: mejor, puntaje: pm } : { actividad: null, puntaje: pm, sugerida: mejor };
}
