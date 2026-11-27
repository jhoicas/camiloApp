// Informe Plan de Acción en el mismo orden de columnas del formato municipal
// ("reporte_plan_de_accion": 53 columnas). Una fila por actividad y fuente de financiación.
// Lo que el banco no tiene (indicador de bienestar, CCPET, CPC, entregable, avance físico mensual) queda en blanco:
// nunca se inventan cifras.
import { CORE } from './importar.js';

const MESES = CORE.MESES.map((m) => m.toUpperCase());
export const COLUMNAS_PLAN_ACCION = [
  'Linea Estrategica / Dimension / Eje / Pilar', 'INDICADOR DE BIENESTAR /RESULTADO  PRIORIZADO', 'SECTOR MANUAL PROGRAMATICO', 'CÓDIGO SECTOR  MANUAL PROGRAMATICO',
  'NOMBRE PROGRAMA MANUAL PROGRAMATICO', 'CÓDIGO PROGRAMA-MANUAL PROGRAMATICO', 'NOMBRE DEL PRODUCTO PDT', 'CÓDIGO DE PRODUCTO (CATALOGO MGA) (CPI)',
  'NOMBRE DEL PRODUCTO (CATALOGO MGA)', 'INDICADOR', 'CODIGO DEL INDICADOR', 'META', 'NOMBRE DEL PROYECTO', 'ESTADO DEL PROYECTO', 'CODIGO BPIN',
  'VALOR TOTAL DEL PROYECTO', 'DESCRIPCION DE ACTIVIDADES PREVIAS, DURANTE Y CIERRE', 'TIPO DE ACTIVIDAD (PREVIA , DE EJECUCION DE LA INVERSION, CIERRE)',
  'CANTIDAD', 'UNIDAD DE MEDIDA', 'ENTREGABLE DE LA ACTIVIDAD', 'REQUIERE CONTRATO', 'CODIGO CCPET', 'NOMBRE DE LA CUENTA CCPET', 'Cod. CPC DANE', 'Título CPC DANE',
  ...MESES.flatMap((m) => ['FÍSICO ' + m, 'FINANCIERO ' + m + ' (obligado acumulado)']),
  'MONTO TOTAL PROGRAMADO (Miles de pesos) — valor definitivo al último corte', 'FUENTE DE FINANCIACIÓN', 'Dependencia o unidad ejecutora',
];

const tipoActividad = (etapa) => {
  const e = String(etapa || '').toLowerCase();
  if (/preinver/.test(e)) return 'PREVIA';
  if (/inver|ejecuc/.test(e)) return 'DE EJECUCION DE LA INVERSION';
  if (/operac|cierre/.test(e)) return 'CIERRE';
  return etapa || '';
};

export function planAccion(db, tenantId, vigencia) {
  vigencia = Number(vigencia) || new Date().getFullYear();
  const v = db.prepare('SELECT i.data_json FROM pdm_vigente p JOIN imports i ON i.id = p.import_id WHERE p.tenant_id = ? AND i.tenant_id = ?').get(tenantId, tenantId);
  const anexo = v ? JSON.parse(v.data_json) : { metas: [], lineas: {} };
  const metaPorKey = Object.fromEntries((anexo.metas || []).map((m) => [m.k, m]));
  const filas = [];
  const proyectos = db.prepare('SELECT * FROM proyectos WHERE tenant_id = ? ORDER BY linea, nombre').all(tenantId);
  for (const p of proyectos) {
    const prods = db.prepare('SELECT * FROM proyecto_productos WHERE tenant_id = ? AND proyecto_id = ? ORDER BY orden, id').all(tenantId, p.id);
    for (const pr of prods) {
      const m = pr.meta_key ? metaPorKey[pr.meta_key] : null;
      const linea = m ? m.l : (pr.meta_linea || p.linea);
      const base = [
        linea ? linea + '. ' + (anexo.lineas[linea] || '') : '', '', m ? m.s : p.sector, m && m.pc ? String(m.pc).slice(0, 2) : '', m ? m.p : '', m ? m.pc : '',
        pr.meta_transcripcion || '', m ? m.c : (pr.meta_codigo || ''), pr.nombre, pr.indicador, '', pr.meta, p.nombre, p.estado, p.bpin, p.costo_total,
      ];
      const acts = db.prepare('SELECT * FROM proyecto_actividades WHERE tenant_id = ? AND producto_id = ? ORDER BY orden, id').all(tenantId, pr.id);
      for (const a of acts) {
        const contratos = db.prepare('SELECT COUNT(*) n FROM contratos WHERE tenant_id = ? AND actividad_id = ?').get(tenantId, a.id).n;
        const fuentes = db.prepare('SELECT * FROM actividad_fuentes WHERE tenant_id = ? AND actividad_id = ? ORDER BY id').all(tenantId, a.id);
        const act = [a.nombre, tipoActividad(a.etapa), '', '', '', contratos ? 'SI' : '', '', '', '', ''];
        if (!fuentes.length) { filas.push([...base, ...act, ...Array(24).fill(''), '', '', p.dependencia]); continue; }
        for (const f of fuentes) {
          const ej = {};
          db.prepare('SELECT mes, definitivo, obligaciones FROM fuente_ejecucion WHERE fuente_id = ? AND vigencia = ?').all(f.id, vigencia).forEach((e) => { ej[e.mes] = e; });
          const dv = db.prepare('SELECT definitivo FROM fuente_definitivo WHERE fuente_id = ? AND vigencia = ?').get(f.id, vigencia);   // definitivo de ESA vigencia
          const meses = []; let ultimoDef = dv ? dv.definitivo : null;
          for (let k = 1; k <= 12; k++) { meses.push('', ej[k] && ej[k].obligaciones != null ? ej[k].obligaciones : ''); if (!dv && ej[k] && ej[k].definitivo != null) ultimoDef = ej[k].definitivo; }
          const actF = [...act]; actF[2] = f.cantidad ?? ''; actF[3] = f.unidad || ''; actF[6] = f.ccpet_codigo || ''; actF[7] = f.ccpet_nombre || '';
          filas.push([...base, ...actF, ...meses, ultimoDef != null ? Math.round(ultimoDef / 10) / 100 : '', [f.fuente_codigo, f.fuente_nombre].filter(Boolean).join(' - '), p.dependencia]);
        }
      }
    }
  }
  return { vigencia, columnas: COLUMNAS_PLAN_ACCION, filas, sinProductos: proyectos.filter((p) => !db.prepare('SELECT 1 FROM proyecto_productos WHERE proyecto_id = ?').get(p.id)).map((p) => p.nombre) };
}
