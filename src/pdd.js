// Plan de Desarrollo Departamental (formato de la gobernación, p. ej. «PDD 2024-2027 Liderazgo que Transforma»):
// hoja «Catálogo MP» = metas de producto con su redacción final, código MP, línea, programa, meta de resultado,
// producto del catálogo MGA, indicador, cantidad y dependencia; hoja «DATA» (opcional) = sector, ODS e inversión
// programada por vigencia, unidas por la LLAVE. Devuelve la misma forma que el Anexo 1 (CORE.parseAnexo) para que el
// plan quede como PDM vigente de la entidad: tablero, metas, homologación y matriz funcionan igual.
const nk = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const str = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const num = (v) => { if (typeof v === 'number') return v; const s = str(v).replace(/[$\s]/g, ''); if (!s || s === '-') return 0; const x = Number(s.replace(/\./g, '').replace(',', '.')); return Number.isFinite(x) ? x : 0; };
const sinCodigo = (s) => str(s).replace(/^[\d.]+\s*-\s*/, '').replace(/^⁠/, '');   // «33-Valle, biodiversidad…» → «Valle, biodiversidad…»
const codigo = (s) => (str(s).match(/^(\d+)/) || [])[1] || '';

export function leerPdd(sheets) {
  const nombres = Object.keys(sheets);
  const hCat = nombres.find((n) => nk(n) === 'catalogomp') || nombres.find((n) => nk(n).includes('catalogomp'));
  if (!hCat) return null;
  const rows = sheets[hCat] || [];
  const h = (rows[0] || []).map(nk);
  const col = (...pref) => { for (const p of pref) { const i = h.findIndex((x) => x === p); if (i > -1) return i; } for (const p of pref) { const i = h.findIndex((x) => x.startsWith(p)); if (i > -1) return i; } return -1; };
  const C = { cg: col('centrogestor'), le: col('lineaestrategica'), codLe: col('codle'), prog: col('programa'), codProg: col('codprog'), mr: col('metaresultado'), codMr: col('codmr'),
    lb: col('valorlineabase'), unidad: col('unidadmedida'), cant: col('mpcantidad'), total: col('total'), llave: col('llave'), meta: col('metadeproductofinal', 'metadeproducto'),
    producto: col('producto'), indicador: col('indicadorproductos', 'indicadorproducto'), dep: col('dependencia'), codMp: col('codmp') };
  if (C.meta < 0 || C.codMp < 0 || C.codLe < 0) return null;

  // DATA: por LLAVE → sector, programa del catálogo, ODS e inversión por año (suma si hay varias filas)
  const porLlave = new Map();
  const hData = nombres.find((n) => nk(n) === 'data');
  if (hData) {
    const dr = sheets[hData], dh = (dr[0] || []).map(nk);
    const di = (p) => dh.findIndex((x) => x === p);
    const D = { llave: dh.findIndex((x) => x.startsWith('llave')), sector: di('catnombresector'), codSector: di('catsector'), ods: di('codmetaods'),
      t: [2024, 2025, 2026, 2027].map((y) => di('total' + y)) };
    if (D.llave > -1) for (const r of dr.slice(1)) {
      const k = str(r[D.llave]); if (!k) continue;
      const o = porLlave.get(k) || { s: str(r[D.sector]), cs: str(r[D.codSector]), ods: str(r[D.ods]), i: [0, 0, 0, 0] };
      D.t.forEach((c, j) => { if (c > -1) o.i[j] += num(r[c]); });
      porLlave.set(k, o);
    }
  }

  const out = { formato: 'pdd', metas: [], lineas: {}, proyectos: [], fuentes: [], corte: '', titulo: 'Plan de Desarrollo Departamental' + (porLlave.size ? ' 2024–2027' : ''), odsNombres: {} };
  const usadas = {};
  rows.slice(1).forEach((r) => {
    const meta = str(r[C.meta]), l = codigo(r[C.codLe]) || codigo(r[C.le]);
    if (!meta || !l) return;
    const cod = str(r[C.codMp]);
    let k = ('mp_' + (cod || 'x')).replace(/[^A-Za-z0-9_]/g, '_');
    usadas[k] = (usadas[k] || 0) + 1; if (usadas[k] > 1) k += '_' + usadas[k];   // el mismo código MP en dos centros gestores
    out.lineas[l] = out.lineas[l] || sinCodigo(r[C.le]);
    const d = porLlave.get(str(r[C.llave])) || { s: '', ods: '', i: [0, 0, 0, 0] };
    const odsm = d.ods, ods = codigo(odsm);
    out.metas.push({ k, l, s: d.s, pc: str(r[C.codProg]) || codigo(r[C.prog]), p: sinCodigo(r[C.prog]), c: codigo(r[C.producto]), m: meta,
      i: sinCodigo(r[C.indicador]), r: str(r[C.dep]), b: [], lb: num(r[C.lb]), mc: num(r[C.cant]),
      mr: str(r[C.mr]), codMp: cod, cg: str(r[C.cg]), unidad: str(r[C.unidad]),
      p24: 0, p25: 0, p26: 0, p27: 0, i24: d.i[0], i25: d.i[1], i26: d.i[2], i27: d.i[3], a26: 0, c26: 0, o26: 0, g26: 0, pd26: 0,
      t: '', obs: '', ods, odsm, y24o: null, y25o: null, y26o: null });
  });
  if (!out.metas.length) return null;
  return out;
}
