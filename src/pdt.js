// Plan de Desarrollo Territorial (base general del PDT): metas de producto con su código, producto MGA, indicador,
// línea base, meta cuatrienal (texto literal = transcripción) y responsables. Se usa para homologar automáticamente
// cada producto de los proyectos con su meta del PDM.
import { createRequire } from 'node:module';
import { emparejar } from './presupuesto.js';
const CORE = createRequire(import.meta.url)('./core/core.cjs');

const nk = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const str = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
// Código de catálogo MGA (7 dígitos) dentro de un código compuesto: "1.12.1202.1202007.1" → "1202007"
export const catalogoDe = (c) => (String(c).split(/[.\s-]+/).find((x) => /^\d{7}$/.test(x)) || String(c).replace(/\D/g, '').slice(0, 7));

export function leerPdt(sheets) {
  for (const [hoja, rows] of Object.entries(sheets)) {
    for (let r = 0; r < Math.min(rows.length, 10); r++) {
      const h = (rows[r] || []).map(nk);
      const i = (pref) => h.findIndex((x) => x.startsWith(pref));
      const C = { lineaNum: i('nolineaestrategica'), linea: i('lineasestrategicas'), objetivo: i('objetivosespecificos'), codMr: i('codigometaderesultado'),
        mr: i('descripciondemr'), codSector: i('codsector'), sector: h.indexOf('sector'), codPrograma: i('codprograma'), programa: i('programas'), ods: i('odsasociado'),
        codProducto: i('codproducto'), producto: h.indexOf('producto'), codIndicador: i('codindicador'), indicador: i('indicadordeproducto'), unidad: i('unidaddemedida'),
        metaCodigo: h.indexOf('metaproducto'), metaTexto: i('metaproductocuatrienal'), responsable: i('responsables') };
      if (C.codProducto < 0 || C.metaTexto < 0 || C.metaCodigo < 0) continue;
      const filas = [];
      let ant = {};
      for (const x of rows.slice(r + 1)) {
        if (!x || !str(x[C.codProducto])) continue;
        const g = (k) => (C[k] >= 0 ? str(x[C[k]]) : '');
        const cur = { lineaNum: g('lineaNum') || ant.lineaNum, linea: g('linea') || ant.linea, objetivo: g('objetivo') || ant.objetivo };
        ant = cur;
        filas.push({ ...cur, codMr: g('codMr'), mr: g('mr').slice(0, 600), codSector: g('codSector'), sector: g('sector'), codPrograma: g('codPrograma'), programa: g('programa'),
          ods: g('ods'), codProducto: catalogoDe(g('codProducto')), producto: g('producto').slice(0, 400), codIndicador: g('codIndicador'), indicador: g('indicador').slice(0, 400),
          unidad: g('unidad'), metaCodigo: g('metaCodigo'), metaTexto: g('metaTexto').slice(0, 1000), responsable: g('responsable').slice(0, 200) });
      }
      if (filas.length) return { hoja, filas };
    }
  }
  throw new Error('No se encontró la base del PDT (columnas Cod. Producto, META PRODUCTO y META PRODUCTO CUATRIENAL).');
}

export function guardarPdt(db, tenantId, importId, filas) {
  db.prepare('DELETE FROM pdt_metas WHERE tenant_id = ?').run(tenantId);
  const ins = db.prepare(`INSERT INTO pdt_metas (tenant_id, import_id, linea_num, linea, objetivo, cod_mr, mr, cod_sector, sector, cod_programa, programa, ods,
    cod_producto, producto, cod_indicador, indicador, unidad, meta_codigo, meta_texto, responsable) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  for (const f of filas) ins.run(tenantId, importId, f.lineaNum || '', f.linea || '', f.objetivo || '', f.codMr, f.mr, f.codSector, f.sector, f.codPrograma, f.programa, f.ods,
    f.codProducto, f.producto, f.codIndicador, f.indicador, f.unidad, f.metaCodigo, f.metaTexto, f.responsable);
  return filas.length;
}

// Homologación automática: producto del proyecto (código de catálogo) ↔ meta del Anexo 1 (mismo código; si hay varias, la que
// lista el BPIN del proyecto). Transcripción = texto literal de la meta en el PDT. Respeta lo que alguien homologó a mano.
const depN = (s) => nk(s).replace(/delvalledelcauca|departamental|municipal|dealcaldia|degobernacion/g, '');
export function homologarAutomatico(db, tenantId) {
  const out = { productos: 0, homologados: 0, soloTranscripcion: 0, ambiguos: 0, sinMeta: 0 };
  const v = db.prepare('SELECT i.data_json FROM pdm_vigente p JOIN imports i ON i.id = p.import_id WHERE p.tenant_id = ? AND i.tenant_id = ?').get(tenantId, tenantId);
  const metas = v ? (JSON.parse(v.data_json).metas || []) : [];
  const pdt = db.prepare('SELECT * FROM pdt_metas WHERE tenant_id = ?').all(tenantId);
  const prods = db.prepare(`SELECT pp.*, p.bpin, p.dependencia AS dep FROM proyecto_productos pp JOIN proyectos p ON p.id = pp.proyecto_id
    WHERE pp.tenant_id = ? AND pp.codigo_catalogo <> '' AND pp.homologado_por IS NULL`).all(tenantId);
  const ahora = new Date().toISOString();
  for (const pr of prods) {
    out.productos++;
    let cand = metas.filter((m) => catalogoDe(m.c) === pr.codigo_catalogo);
    if (cand.length > 1 && pr.bpin) { const conB = cand.filter((m) => (m.b || []).includes(pr.bpin)); if (conB.length) cand = conB; }
    // Plan departamental (sin BPIN en las metas): desempata por la dependencia responsable del proyecto
    if (cand.length > 1 && depN(pr.dep)) { const d = depN(pr.dep); const conD = cand.filter((m) => depN(m.r) && (d.includes(depN(m.r)) || depN(m.r).includes(d))); if (conD.length) cand = conD; }
    const meta = cand.length === 1 ? cand[0] : null;
    if (cand.length > 1) out.ambiguos++;
    let filasPdt = pdt.filter((x) => x.cod_producto === pr.codigo_catalogo);
    let tr = null;
    if (filasPdt.length === 1) tr = filasPdt[0].meta_texto;
    else if (filasPdt.length > 1) {
      const m = emparejar(filasPdt.map((x) => ({ ...x, nombre: x.meta_texto })), meta ? meta.m : pr.nombre).actividad;
      tr = m ? m.meta_texto : null;
    }
    if (meta) {
      db.prepare('UPDATE proyecto_productos SET meta_key = ?, meta_codigo = ?, meta_texto = ?, meta_linea = ?, meta_transcripcion = ?, homologado_en = ? WHERE id = ?')
        .run(meta.k, meta.c, meta.m, meta.l, tr || meta.m, ahora, pr.id);
      out.homologados++;
    } else if (tr && !pr.meta_transcripcion) {
      db.prepare('UPDATE proyecto_productos SET meta_transcripcion = ?, homologado_en = ? WHERE id = ?').run(tr, ahora, pr.id);
      out.soloTranscripcion++;
    } else if (!cand.length) out.sinMeta++;
  }
  return out;
}

export const numPdt = CORE.num;
