// Matriz de indicadores actualizada (Anexo 1): la ejecución mensual de los proyectos se lleva a la meta del PDM
// con la que está homologado cada producto. Solo cuentan los meses con visto bueno "idóneo" del viabilizador.
// Se actualizan: Presupuesto definitivo, Obligaciones y Pagos de la vigencia. Lo demás queda como venía en el Anexo.
import { createRequire } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import * as VB from './vobo.js';
import { ErrorUsuario } from './servicios.js';

const XLSX = createRequire(import.meta.url)('xlsx');
const CORE = createRequire(import.meta.url)('./core/core.cjs');   // directo (importar.js usa este módulo: evita el ciclo al cargar)
const nk = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

function anexoVigente(db, tenantId) {
  const v = db.prepare('SELECT i.id, i.data_json, i.archivo, i.sha256 FROM pdm_vigente p JOIN imports i ON i.id = p.import_id WHERE p.tenant_id = ? AND i.tenant_id = ?').get(tenantId, tenantId);
  if (!v) return null;
  return { id: v.id, archivo: v.archivo, sha256: v.sha256, data: JSON.parse(v.data_json) };
}

// opts.todos: usa el último mes con ejecución aunque no tenga visto bueno (tablero operativo); sin él, solo meses idóneos (matriz oficial)
export function calcular(db, tenantId, vigencia, opts = {}) {
  vigencia = Number(vigencia) || new Date().getFullYear();
  const anexo = anexoVigente(db, tenantId);
  const porMeta = {};
  const resumen = { vigencia, proyectosConDatos: 0, proyectosIdoneos: 0, pendientes: [] };
  if (!anexo) return { anexo: null, porMeta, resumen };
  const claves = new Set((anexo.data.metas || []).map((m) => m.k));
  const proyectos = db.prepare(`SELECT DISTINCT p.id, p.nombre, p.bpin FROM proyectos p JOIN proyecto_productos pp ON pp.proyecto_id = p.id
    WHERE p.tenant_id = ? AND pp.meta_key IS NOT NULL`).all(tenantId);
  for (const p of proyectos) {
    const meses = VB.estadoMeses(db, tenantId, p.id).filter((m) => m.vigencia === vigencia);
    if (!meses.length) continue;
    resumen.proyectosConDatos++;
    const idoneo = meses.filter((m) => opts.todos || m.estado === 'aprobado').sort((a, b) => b.mes - a.mes)[0];
    if (!idoneo) { resumen.pendientes.push({ proyecto: p.nombre, bpin: p.bpin, meses: meses.map((m) => m.nombre + ' (' + (m.estado === 'devuelto' ? 'devuelto' : 'pendiente') + ')') }); continue; }
    resumen.proyectosIdoneos++;
    // Por producto homologado: suma de actividades × fuente; si el producto no tiene, la ejecución por producto del presupuesto municipal
    const filas = [];
    for (const pr of db.prepare('SELECT id, meta_key FROM proyecto_productos WHERE tenant_id = ? AND proyecto_id = ? AND meta_key IS NOT NULL').all(tenantId, p.id)) {
      // definitivo: valor actualizado del proyecto (registro actividad × fuente); si no lo tiene, el del corte
      // (todas las fuentes del producto cuentan en el definitivo, también las que no tuvieron movimiento ese mes)
      let s = db.prepare(`SELECT COUNT(e.fuente_id) n, SUM(COALESCE(dv.definitivo, e.definitivo)) d, SUM(e.compromisos) c, SUM(e.obligaciones) o, SUM(e.pagos) g FROM proyecto_actividades a
        JOIN actividad_fuentes f ON f.actividad_id = a.id LEFT JOIN fuente_definitivo dv ON dv.fuente_id = f.id AND dv.vigencia = ?
        LEFT JOIN fuente_ejecucion e ON e.fuente_id = f.id AND e.vigencia = ? AND e.mes = ? WHERE a.producto_id = ?`).get(vigencia, vigencia, idoneo.mes, pr.id);
      if (!s.n) s = db.prepare('SELECT COUNT(*) n, definitivo d, compromisos c, obligaciones o, pagos g FROM producto_ejecucion WHERE producto_id = ? AND vigencia = ? AND mes = ?').get(pr.id, vigencia, idoneo.mes);
      if (s && s.n) filas.push({ k: pr.meta_key, d: s.d, c: s.c, o: s.o, g: s.g });
    }
    for (const f of filas) {
      if (!claves.has(f.k)) continue;   // homologado contra un Anexo anterior
      const o = porMeta[f.k] || (porMeta[f.k] = { definitivo: 0, compromisos: null, obligaciones: 0, pagos: 0, proyectos: [] });
      o.definitivo += f.d || 0; o.obligaciones += f.o || 0; o.pagos += f.g || 0;
      if (f.c != null) o.compromisos = (o.compromisos || 0) + f.c;
      if (!o.proyectos.some((x) => x.bpin === p.bpin && x.nombre === p.nombre)) o.proyectos.push({ nombre: p.nombre, bpin: p.bpin, corte: idoneo.nombre, idoneo: idoneo.estado === 'aprobado' });
    }
  }
  resumen.metasActualizadas = Object.keys(porMeta).length;
  resumen.metasTotal = (anexo.data.metas || []).length;
  return { anexo, porMeta, resumen };
}

// Excel del Anexo 1 original con la matriz actualizada (los demás valores y hojas se conservan)
export function excelActualizado(db, tenantId, uploadsDir, vigencia) {
  const { anexo, porMeta, resumen } = calcular(db, tenantId, vigencia);
  if (!anexo) throw new ErrorUsuario('No hay un Anexo 1 cargado.');
  const ruta = join(uploadsDir, String(tenantId), anexo.sha256 + '.xlsx');
  if (!existsSync(ruta)) throw new ErrorUsuario('No se encontró el archivo original del Anexo 1. Vuelva a cargarlo.');
  const wb = XLSX.read(readFileSync(ruta), { type: 'buffer', cellStyles: true });
  const hoja = wb.SheetNames.find((n) => nk(n).includes('matriz'));
  const ws = wb.Sheets[hoja];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
  const head = rows[0].map(nk);
  const col = (pref) => head.findIndex((h) => h.startsWith(pref));
  const v = resumen.vigencia;
  const cD = col('presupuestodefinitivo' + v), cC = col('compromisos' + v), cO = col('obligaciones' + v), cG = col('pagos' + v);
  if (cO < 0 || cG < 0) throw new ErrorUsuario('La hoja de la matriz no tiene las columnas Obligaciones ' + v + ' y Pagos ' + v + '.');
  const rango = XLSX.utils.decode_range(ws['!ref']);
  const cNota = rango.e.c + 1;
  ws[XLSX.utils.encode_cell({ r: 0, c: cNota })] = { t: 's', v: 'Actualizado desde el banco de proyectos (corte idóneo · proyectos)' };
  const poner = (r, c, val) => { if (c >= 0) ws[XLSX.utils.encode_cell({ r, c })] = { t: 'n', v: Math.round(val * 100) / 100 }; };
  for (const [k, x] of Object.entries(porMeta)) {
    const i = parseInt(k.slice(1), 10);             // clave de parseAnexo: 'm' + índice de fila + '_' + código
    if (!Number.isInteger(i)) continue;
    const r = i + 1;
    poner(r, cD, x.definitivo); poner(r, cO, x.obligaciones); poner(r, cG, x.pagos);
    if (x.compromisos != null) poner(r, cC, x.compromisos);
    ws[XLSX.utils.encode_cell({ r, c: cNota })] = { t: 's', v: x.proyectos.map((p) => p.corte + ' · ' + (p.bpin || p.nombre)).join('; ') };
  }
  rango.e.c = cNota; ws['!ref'] = XLSX.utils.encode_range(rango);
  // Hoja con la trazabilidad de la actualización
  const info = [['Actualización de la matriz de indicadores desde el banco de proyectos'], ['Generado', new Date().toISOString()], ['Vigencia', v],
    ['Anexo 1 de origen', anexo.archivo], ['Criterio', 'Solo meses con visto bueno «idóneo» del viabilizador; se toma el último mes idóneo de cada proyecto.'],
    ['Columnas actualizadas', [cD >= 0 ? rows[0][cD] : null, cC >= 0 ? rows[0][cC] + ' (cuando hay dato)' : null, rows[0][cO], rows[0][cG]].filter(Boolean).join(', ')],
    ['Origen de los valores', 'Suma de actividades × fuente del producto homologado; si el producto no las tiene, la ejecución por producto del presupuesto municipal.'],
    ['No actualizadas', 'Meta acumulada (avance físico): queda como venía en el Anexo 1.'],
    ['Metas actualizadas', resumen.metasActualizadas + ' de ' + resumen.metasTotal], [],
    ['Proyectos con ejecución pendiente de visto bueno (no incluidos)'], ...resumen.pendientes.map((x) => [x.bpin || '', x.proyecto, x.meses.join(', ')])];
  if (wb.SheetNames.includes('Actualización banco')) { delete wb.Sheets['Actualización banco']; wb.SheetNames.splice(wb.SheetNames.indexOf('Actualización banco'), 1); }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(info), 'Actualización banco');
  return { buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellStyles: true }), resumen, nombre: 'Matriz_indicadores_actualizada_' + v + '.xlsx' };
}

export const MESES = CORE.MESES;
