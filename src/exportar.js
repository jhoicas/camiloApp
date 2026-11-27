// Exportación del banco de una entidad a UN archivo HTML autocontenido (sin servidor, sin ingreso).
// modo 'consulta': solo lectura. modo 'formulador': se edita sin conexión (datos básicos, homologación, definitivo,
// seguimiento del mes y fuentes nuevas); los cambios se guardan en el navegador del equipo y se descargan como
// «cambios .json» para cargarlos en el banco (Cargar datos), donde se aplican con los permisos de quien los sube.
// No incluye usuarios, bitácora ni datos personales.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as CAD from './cadena.js';
import * as VB from './vobo.js';
import { vistaPdm, CORE } from './importar.js';
import { TIPO } from './cambiosHtml.js';
import { catalogoDe } from './pdt.js';
import { vigenciaValida, vigenciaPorDefecto } from './vigencias.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function datosEntidad(db, tenantId, modo = 'consulta', vigenciaPedida) {
  const F = modo === 'formulador';
  const vigencia = vigenciaValida(vigenciaPedida) || vigenciaPorDefecto(db, tenantId);
  const t = db.prepare('SELECT codigo_dane, nombre, departamento, categoria FROM tenants WHERE id = ?').get(tenantId);
  const proyectos = db.prepare('SELECT * FROM proyectos WHERE tenant_id = ? ORDER BY codigo_banco').all(tenantId).map((p) => ({
    ...(F ? { id: p.id, responsable: p.responsable || '', territorio: p.territorio || '', pobAfectada: p.pob_afectada || '', pobObjetivo: p.pob_objetivo || '' } : {}),
    pi: p.codigo_banco, piExterno: p.codigo_pi, bpin: p.bpin, nombre: p.nombre, estado: p.estado, sector: p.sector, dependencia: p.dependencia, origen: p.origen,
    objetivo: p.objetivo, arbol: p.arbol_json ? JSON.parse(p.arbol_json) : null,
    vobo: { registro: VB.estadoRegistro(db, tenantId, p).estado, meses: VB.estadoMeses(db, tenantId, p.id).map((m) => ({ nombre: m.nombre, estado: m.estado })) },
    productos: CAD.leerCadena(db, tenantId, p.id, p.bpin, vigencia).productos.map((x) => ({
      ...(F ? { id: x.id } : {}),
      nombre: x.nombre, codigo: x.codigoCatalogo, meta: x.meta, unidad: x.unidad, indicador: x.indicador,
      homologacion: x.homologacion ? { ...(F ? { key: x.homologacion.key } : {}), meta: x.homologacion.texto, codigo: x.homologacion.codigo, transcripcion: x.homologacion.transcripcion } : null,
      actividades: x.actividades.map((a) => ({ ...(F ? { id: a.id } : {}), nombre: a.nombre, etapa: a.etapa, fuentes: a.fuentes.map((f) => ({
        ...(F ? { id: f.id } : {}), elemento: f.elemento, codigo: f.codigo, nombre: f.nombre, pep: f.pep, ccpet: f.ccpet ? f.ccpet.codigo : '', definitivo: f.definitivo, meses: f.meses })) })),
    })),
  }));
  const pdm = vistaPdm(db, tenantId, vigencia);
  const c = db.prepare('SELECT vigencia, mes FROM fuente_ejecucion WHERE tenant_id = ? AND vigencia = ? ORDER BY mes DESC LIMIT 1').get(tenantId, vigencia);
  const hoy = new Date();
  return { tipoCambios: TIPO, modo: F ? 'formulador' : 'consulta', vigencia, entidad: t, generado: new Date().toISOString(), proyectos,
    corte: c && c.vigencia === vigencia ? { vigencia: c.vigencia, mes: c.mes } : { vigencia, mes: vigencia === hoy.getFullYear() ? hoy.getMonth() + 1 : 12 },
    pdm: pdm ? { titulo: pdm.titulo, corte: pdm.corte, lineas: pdm.lineas, metas: pdm.metas.map((m) => ({ ...(F ? { k: m.k, cp: catalogoDe(m.c) } : {}), l: m.l, s: m.s, c: m.c, m: m.m, i: m.i, r: m.r, avC: m.avC, rez: m.rez, b: m.b })) } : null,
    meses: CORE.MESES };
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function htmlEntidad(db, tenantId, modo = 'consulta', vigencia) {
  const d = datosEntidad(db, tenantId, modo, vigencia);
  const css = readFileSync(resolve(ROOT, 'public/css/app.css'), 'utf8');
  // JSON seguro dentro de <script>: sin "</" para no cerrar la etiqueta
  const json = JSON.stringify(d).replace(/</g, '\\u003c');
  const F = d.modo === 'formulador';
  const titulo = 'Banco de Proyectos · ' + d.entidad.nombre + (F ? ' · Formulador' : '');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titulo)}</title><style>${css}
.ed input,.ed select,.ed textarea{margin:0}.ed td{vertical-align:top}.num{width:150px;text-align:right}.cambiado{outline:2px solid #e0a106;background:#fff8e1}
.bandaF{background:#fff8e1;border:1px solid #e0c36a;border-radius:10px;padding:10px 14px;margin-bottom:14px;font-size:14px;color:#3d3200}</style></head><body>
<div class="app"><aside class="side"><div class="brand"><b>Banco de Proyectos</b><span>${esc(d.entidad.nombre)}</span></div>
<div class="munbox"><span class="lab">Entidad</span><b>${esc(d.entidad.nombre)}</b><small>DANE ${esc(d.entidad.codigo_dane)}${d.entidad.categoria ? ' · Cat. ' + esc(d.entidad.categoria) : ''}</small></div>
<nav class="mods" id="nav"></nav><div class="foot"><div class="who"><b>${F ? 'Formulador (sin conexión)' : 'Consulta'}</b>Vigencia ${d.vigencia}. Copia generada el ${esc(new Date(d.generado).toLocaleString('es-CO'))}.${F ? ' Los cambios se guardan en este equipo hasta que los cargues al banco.' : ' Solo lectura.'}</div></div></aside>
<main class="main"><div class="wrap" id="main"></div></main></div>
<script>const D = ${json};</script>
<script>${VISOR}</script></body></html>`;
}

// Visor (JavaScript del navegador, sin dependencias)
const VISOR = String.raw`
(function () {
  const $m = document.getElementById('main'), $n = document.getElementById('nav');
  const F = D.modo === 'formulador';
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => n == null ? '—' : '$' + Math.round(n).toLocaleString('es-CO');
  const short = (n) => { if (n == null) return '—'; const a = Math.abs(n); return a >= 1e9 ? '$' + (n / 1e9).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' mil M' : a >= 1e6 ? '$' + (n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 0 }) + ' M' : money(n); };
  const pct = (x) => x == null ? '—' : (x * 100).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' %';
  const numTxt = (n) => n == null ? '' : (+n).toLocaleString('es-CO', { maximumFractionDigits: 2 });
  const leerNum = (s) => { s = String(s || '').trim().replace(/\$|\s/g, ''); if (!s) return null; const x = Number(s.replace(/\./g, '').replace(',', '.')); return Number.isFinite(x) && x >= 0 ? x : NaN; };
  const kpi = (l, v, s) => '<div class="kpi"><span>' + esc(l) + '</span><b>' + esc(v) + '</b>' + (s ? '<small>' + esc(s) + '</small>' : '') + '</div>';
  const head = (k, t, s) => '<div class="head"><div><div class="kick">' + esc(k) + '</div><h1>' + esc(t) + '</h1>' + (s ? '<p>' + s + '</p>' : '') + '</div></div>';
  const VB = { aprobado: ['ok', 'Idóneo'], devuelto: ['bad', 'Devuelto'], pendiente: ['warn', 'Pendiente'] };
  const pv = (e) => '<span class="pill ' + (VB[e] || ['', e])[0] + '">' + esc((VB[e] || ['', e])[1]) + '</span>';

  // ---------- Cambios locales (solo modo formulador), guardados en el navegador de este equipo ----------
  const KEY = 'banco-html-cambios-' + D.entidad.codigo_dane;
  let C = {}, almacen = true;
  if (F) { try { const g = JSON.parse(localStorage.getItem(KEY) || 'null'); if (g && g.cambios) C = g.cambios; } catch (e) { almacen = false; } }
  const guardarLocal = () => { try { localStorage.setItem(KEY, JSON.stringify({ generado: D.generado, cambios: C })); } catch (e) { almacen = false; } };
  const nCambios = () => Object.keys(C).length;
  const ahoraIso = () => new Date().toISOString();
  let SV = D.corte.vigencia, SM = D.corte.mes;   // mes de seguimiento que se edita

  const nuevaComoFuente = (c) => ({ tmp: c.tmp, elemento: '', codigo: c.codigo, nombre: c.nombre, pep: '', ccpet: '', definitivo: c.definitivo, meses: {}, nueva: true });
  const fuentesNuevas = (aid) => Object.values(C).filter((c) => c.t === 'fuente_nueva' && c.aid === aid).map(nuevaComoFuente);
  const refDe = (f) => String(f.id != null ? f.id : f.tmp);
  const defEf = (f) => { const c = C['d:' + refDe(f)]; return c ? c.valor : f.definitivo; };
  const segBase = (f, v, m) => (f.meses && f.meses[v] && f.meses[v][m]) || null;
  const segEf = (f, v, m) => C['s:' + refDe(f) + ':' + v + ':' + m] || segBase(f, v, m);
  const ult = (f) => {
    let best = null;
    const ver = (v, m, x) => { if (x && ['compromisos', 'obligaciones', 'pagos'].some((k) => x[k] != null)) { const k = (+v) * 100 + (+m); if (!best || k > best.k) best = { k, v: +v, m: +m, compromisos: x.compromisos, obligaciones: x.obligaciones, pagos: x.pagos }; } };
    Object.entries(f.meses || {}).forEach(([v, ms]) => Object.keys(ms).forEach((m) => ver(v, m, segEf(f, v, m))));
    if (F) Object.entries(C).forEach(([k, c]) => { if (c.t === 'seguimiento' && k.startsWith('s:' + refDe(f) + ':')) ver(c.vigencia, c.mes, c); });
    return best;
  };
  const regs = (p) => p.productos.flatMap((x) => x.actividades.flatMap((a) => a.fuentes.concat(F ? fuentesNuevas(a.id) : [])));
  const tot = (p) => { let d = 0, c = 0, o = 0, g = 0; regs(p).forEach((f) => { d += defEf(f) || 0; const u = ult(f); if (u) { c += u.compromisos || 0; o += u.obligaciones || 0; g += u.pagos || 0; } }); return { d, c, o, g }; };
  const valP = (p, k) => { const c = F && C['p:' + p.id]; return c && k in c.campos ? c.campos[k] : p[k]; };

  const MODS = [['inicio', 'Inicio', '◆'], ['proyectos', 'Proyectos', '▤'], ['pdm', 'Plan de desarrollo', '◎']].concat(F ? [['cambios', 'Cambios para cargar', '⇪']] : []);
  let ACT = 'inicio';
  function nav(a) {
    ACT = a;
    $n.innerHTML = MODS.map(([id, t, ic]) => '<button type="button" class="mod" data-r="' + id + '"' + (id === a ? ' aria-current="page"' : '') + '><span class="ic">' + ic + '</span>' + t + (id === 'cambios' && nCambios() ? ' <span class="pill warn">' + nCambios() + '</span>' : '') + '</button>').join('');
    $n.querySelectorAll('[data-r]').forEach((b) => { b.onclick = () => ir(b.dataset.r); });
  }
  function ir(r) { nav(r); window.scrollTo(0, 0); ({ inicio, proyectos, pdm, cambios })[r](); }
  const banda = () => F ? '<div class="bandaF"><b>Modo formulador sin conexión.</b> Lo que edites se guarda en este equipo (' + nCambios() + ' cambios pendientes). Para que llegue al banco: <b>Cambios para cargar → Descargar cambios</b> y súbelos en la plataforma en <b>Cargar datos</b>; allí quedan con visto bueno pendiente.' + (almacen ? '' : ' <b>Este navegador no permite guardar: descarga los cambios antes de cerrar.</b>') + '</div>' : '';

  function inicio() {
    const T = D.proyectos.reduce((s, p) => { const t = tot(p); return { d: s.d + t.d, c: s.c + t.c, o: s.o + t.o, g: s.g + t.g }; }, { d: 0, c: 0, o: 0, g: 0 });
    const prods = D.proyectos.flatMap((p) => p.productos), hom = prods.filter((x) => (F && C['h:' + x.id] ? C['h:' + x.id].metaKey : x.homologacion && x.homologacion.meta)).length;
    $m.innerHTML = banda() + head('Tablero general', D.entidad.nombre, 'Copia del banco de proyectos' + (D.pdm && D.pdm.corte ? ' · Corte del PDM: ' + esc(D.pdm.corte) : '')) +
      '<section class="kpis">' + kpi('Proyectos en el banco', D.proyectos.length) + kpi('Valor definitivo', short(T.d), 'suma de actividades × fuente') + kpi('Compromisos', short(T.c), pct(T.d ? T.c / T.d : null)) + kpi('Obligaciones', short(T.o), pct(T.d ? T.o / T.d : null)) + '</section>' +
      '<section class="kpis">' + kpi('Pagos', short(T.g), pct(T.d ? T.g / T.d : null)) + kpi('Productos', prods.length) + kpi('Productos homologados con meta', hom, pct(prods.length ? hom / prods.length : null)) + kpi('Metas del PDM', D.pdm ? D.pdm.metas.length : '—') + '</section>' +
      (D.pdm ? '<section class="card"><h2>Avance por línea estratégica</h2><div class="tw"><table><thead><tr><th>Línea</th><th class="n">Metas</th><th class="n">Avance 2024–2026</th><th class="n">Avance cuatrienio</th><th class="n">Con rezago</th><th class="n">Inversión programada 2026</th></tr></thead><tbody>' +
        D.pdm.lineas.map((l) => '<tr><td>' + esc(l.l + '. ' + l.n) + '</td><td class="n">' + l.metas + '</td><td class="n">' + pct(l.av3) + '</td><td class="n">' + pct(l.avC) + '</td><td class="n">' + l.rez + '</td><td class="n">' + money(l.i26) + '</td></tr>').join('') + '</tbody></table></div></section>' : '');
  }

  let Q = '';
  function proyectos() {
    const q = Q.toLowerCase();
    const L = D.proyectos.filter((p) => !q || (valP(p, 'nombre') + ' ' + p.pi + ' ' + p.bpin + ' ' + p.piExterno).toLowerCase().includes(q));
    const tieneCambio = (p) => F && Object.values(C).some((c) => c.pid === p.id);
    $m.innerHTML = banda() + head('Banco de proyectos', 'Proyectos (' + D.proyectos.length + ')', 'Cada proyecto con su PI del banco, BPIN, valor definitivo y seguimiento.' + (F ? ' Abre un proyecto para editarlo.' : '')) +
      '<div class="filters"><input type="search" id="q" placeholder="Buscar por nombre, PI o BPIN" value="' + esc(Q) + '"></div><p class="help">' + L.length + ' proyectos</p>' +
      '<div class="tw"><table><thead><tr><th>PI</th><th>BPIN</th><th>Proyecto</th><th class="n">Definitivo</th><th class="n">Obligado</th><th class="n">% oblig.</th><th>Visto bueno</th></tr></thead><tbody>' +
      L.map((p) => { const t = tot(p); return '<tr style="cursor:pointer" data-pi="' + esc(p.pi) + '"><td><code>' + esc(p.pi) + '</code></td><td class="small">' + esc(p.bpin) + '</td><td>' + esc(valP(p, 'nombre')) + '<br><small class="mut">' + esc(valP(p, 'sector') || '') + '</small></td><td class="n">' + money(t.d) + '</td><td class="n">' + money(t.o) + '</td><td class="n">' + pct(t.d ? t.o / t.d : null) + '</td><td>' + (tieneCambio(p) ? '<span class="pill warn">Cambios sin cargar</span>' : pv(p.vobo.registro)) + '</td></tr>'; }).join('') + '</tbody></table></div>';
    const qi = document.getElementById('q'); qi.oninput = () => { Q = qi.value; proyectos(); const n = document.getElementById('q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    $m.querySelectorAll('[data-pi]').forEach((tr) => { tr.onclick = () => ficha(D.proyectos.find((p) => p.pi === tr.dataset.pi)); });
  }

  // ---------- Ficha (lectura o edición) ----------
  const CAMPOS = [['nombre', 'Nombre del proyecto', 300], ['sector', 'Sector', 120], ['dependencia', 'Dependencia', 120], ['responsable', 'Responsable', 160], ['territorio', 'Territorio', 40], ['objetivo', 'Objetivo general', 2000], ['pobAfectada', 'Población afectada', 300], ['pobObjetivo', 'Población objetivo', 300]];
  // Primero las metas del mismo producto del catálogo MGA (◆) y las que traen el BPIN del proyecto (★)
  const opcionesMeta = (p, x, actual) => {
    const tiene = (m) => (m.b || []).includes(p.bpin) ? 1 : 0, mismo = (m) => (x.codigo && m.cp === x.codigo) ? 2 : 0;
    const M = (D.pdm ? D.pdm.metas : []).slice().sort((a, b) => ((mismo(b) + tiene(b)) - (mismo(a) + tiene(a))) || (+a.l - +b.l));
    return '<option value="">— Sin meta del PDM —</option>' + M.map((m) => '<option value="' + esc(m.k) + '"' + (m.k === actual ? ' selected' : '') + '>' + (mismo(m) ? '◆ ' : '') + (tiene(m) ? '★ ' : '') + esc('L' + m.l + ' · ' + m.c + ' · ' + m.m.slice(0, 120)) + '</option>').join('');
  };
  function ficha(p, aviso) {
    window.scrollTo(0, 0);
    const t = tot(p);
    let h = banda() + '<div class="row"><button type="button" class="b ghost sm" id="volver">← Volver a proyectos</button></div>' +
      (aviso ? '<div class="msg ok">' + esc(aviso) + '</div>' : '') +
      head(p.pi + ' · BPIN ' + p.bpin, valP(p, 'nombre'), esc([valP(p, 'sector'), valP(p, 'dependencia'), p.estado].filter(Boolean).join(' · ')) + (p.piExterno ? ' · PI externo ' + esc(p.piExterno) : '')) +
      '<section class="kpis">' + kpi('Valor definitivo', short(t.d)) + kpi('Compromisos', short(t.c), pct(t.d ? t.c / t.d : null)) + kpi('Obligaciones', short(t.o), pct(t.d ? t.o / t.d : null)) + kpi('Pagos', short(t.g), pct(t.d ? t.g / t.d : null)) + '</section>' +
      '<section class="card"><div class="row spread"><h2>' + (F ? 'Datos básicos y visto bueno' : 'Visto bueno') + '</h2><span>Registro ' + pv(p.vobo.registro) + (p.vobo.meses.length ? ' · ' + p.vobo.meses.map((m) => esc(m.nombre) + ' ' + pv(m.estado)).join(' · ') : '') + '</span></div>' +
      (F ? '<div class="ed">' + CAMPOS.map(([k, l, max]) => { const cam = !!(C['p:' + p.id] && k in C['p:' + p.id].campos); return '<label>' + esc(l) + (k === 'objetivo' ? '<textarea data-pc="' + k + '" maxlength="' + max + '" rows="3"' + (cam ? ' class="cambiado"' : '') + '>' + esc(valP(p, k) || '') + '</textarea>' : '<input type="text" data-pc="' + k + '" maxlength="' + max + '" value="' + esc(valP(p, k) || '') + '"' + (cam ? ' class="cambiado"' : '') + '>') + '</label>'; }).join('') + '</div>'
        : (p.objetivo ? '<p class="help"><b>Objetivo:</b> ' + esc(p.objetivo) + '</p>' : '')) +
      (p.arbol && p.arbol.problema ? '<p class="help"><b>Problema central:</b> ' + esc(p.arbol.problema) + '</p>' : '') + '</section>';
    if (F) h += '<section class="card"><div class="row"><b>Mes de seguimiento que editas:</b><select id="sm" style="width:auto">' + D.meses.map((m, i) => '<option value="' + (i + 1) + '"' + (i + 1 === SM ? ' selected' : '') + '>' + m + '</option>').join('') + '</select>' +
      '<input type="text" id="sv" inputmode="numeric" maxlength="4" style="width:90px" value="' + SV + '"><span class="help small">Valores acumulados a ese mes. Puedes escribir los números con o sin puntos de miles. Los campos en amarillo tienen cambios sin cargar.</span></div></section>';
    p.productos.forEach((x, i) => {
      const hc = F && C['h:' + x.id], hk = hc ? hc.metaKey : x.homologacion && x.homologacion.key, htr = hc ? hc.transcripcion : x.homologacion && x.homologacion.transcripcion;
      h += '<section class="card"><h2>Producto ' + (i + 1) + (x.codigo ? ' · ' + esc(x.codigo) : '') + '</h2><h3>' + esc(x.nombre) + '</h3>' +
        '<dl class="kv"><dt>Meta del producto</dt><dd>' + esc(x.meta == null ? '—' : (+x.meta).toLocaleString('es-CO')) + ' ' + esc(x.unidad || '') + '</dd>' +
        (F ? '</dl><div class="ed"><label>Meta del plan de desarrollo (◆ = mismo producto del catálogo MGA, ★ = la meta trae el BPIN de este proyecto)<select data-hk="' + x.id + '"' + (hc ? ' class="cambiado"' : '') + '>' + opcionesMeta(p, x, hk) + '</select></label>' +
            '<label>Transcripción (texto literal de la meta)<textarea data-ht="' + x.id + '" rows="2" maxlength="1000"' + (hc ? ' class="cambiado"' : '') + '>' + esc(htr || '') + '</textarea></label></div>'
          : '<dt>Meta del PDM</dt><dd>' + (x.homologacion && x.homologacion.meta ? esc(x.homologacion.meta) + ' <small class="mut">(' + esc(x.homologacion.codigo || '') + ')</small>' : '<span class="mut">Sin homologar</span>') + '</dd><dt>Transcripción</dt><dd>' + esc(htr || '—') + '</dd></dl>');
      if (F) {
        h += '<div class="tw ed"><table><thead><tr><th>Elemento · actividad · fuente</th><th class="n">Definitivo ' + D.vigencia + '</th><th class="n">Compromisos ' + esc(D.meses[SM - 1].slice(0, 3) + ' ' + SV) + '</th><th class="n">Obligaciones</th><th class="n">Pagos</th></tr></thead><tbody>' +
          x.actividades.map((a) => {
            const fs = a.fuentes.concat(fuentesNuevas(a.id));
            return '<tr><td colspan="5" style="background:#f3f6f6"><b>' + esc(a.nombre) + '</b> <button type="button" class="b ghost sm" data-af="' + a.id + '">+ Agregar fuente</button><div data-afbox="' + a.id + '"></div></td></tr>' +
              fs.map((f) => { const ref = refDe(f), s = segEf(f, SV, SM) || {}, cs = !!C['s:' + ref + ':' + SV + ':' + SM], cd = !!C['d:' + ref];
                const inp = (k, v, cam) => '<input type="text" inputmode="decimal" class="num' + (cam ? ' cambiado' : '') + '" data-ref="' + esc(ref) + '" data-k="' + k + '" value="' + esc(numTxt(v)) + '">';
                return '<tr><td>' + (f.elemento ? '<code>' + esc(f.elemento) + '</code><br>' : f.nueva ? '<span class="pill warn">Nueva, sin cargar</span> <button type="button" class="b ghost sm" data-quitar="' + esc(f.tmp) + '">Quitar</button><br>' : '') + '<b>' + esc([f.codigo, f.nombre].filter(Boolean).join(' · ')) + '</b>' + (f.pep ? '<br><small class="mut">PEP SAP ' + esc(f.pep) + '</small>' : '') + '</td>' +
                  '<td class="n">' + inp('definitivo', defEf(f), cd || f.nueva) + '</td><td class="n">' + inp('compromisos', s.compromisos, cs) + '</td><td class="n">' + inp('obligaciones', s.obligaciones, cs) + '</td><td class="n">' + inp('pagos', s.pagos, cs) + '</td></tr>'; }).join('');
          }).join('') + '</tbody></table></div>';
      } else {
        const filas = x.actividades.flatMap((a) => a.fuentes.map((f) => [a, f]));
        h += filas.length ? '<div class="tw"><table><thead><tr><th>Elemento · actividad · fuente</th><th class="n">Definitivo</th><th>Último corte</th><th class="n">Compromisos</th><th class="n">Obligaciones</th><th class="n">Pagos</th></tr></thead><tbody>' +
          filas.map(([a, f]) => { const u = ult(f); return '<tr><td>' + (f.elemento ? '<code>' + esc(f.elemento) + '</code><br>' : '') + '<small class="mut">' + esc(a.nombre.slice(0, 90)) + '</small><br><b>' + esc([f.codigo, f.nombre].filter(Boolean).join(' · ')) + '</b>' + (f.ccpet ? '<br><small class="mut">CCPET ' + esc(f.ccpet) + '</small>' : '') + (f.pep ? '<br><small class="mut">PEP SAP ' + esc(f.pep) + '</small>' : '') + '</td>' +
            '<td class="n">' + money(f.definitivo) + '</td><td class="small">' + (u ? esc(D.meses[u.m - 1] + ' ' + u.v) : '—') + '</td><td class="n">' + (u ? money(u.compromisos) : '—') + '</td><td class="n">' + (u ? money(u.obligaciones) : '—') + '</td><td class="n">' + (u ? money(u.pagos) : '—') + '</td></tr>'; }).join('') + '</tbody></table></div>'
          : '<p class="help small">Actividades: ' + x.actividades.map((a) => esc(a.nombre)).join(' · ') + '</p>';
      }
      h += '</section>';
    });
    if (F) h += '<div class="row" style="position:sticky;bottom:0;background:#fff;padding:10px 0;border-top:1px solid #ddd"><button type="button" class="b pri" id="guardar">Guardar cambios en este equipo</button><span class="help small">Luego: Cambios para cargar → Descargar cambios.</span></div>';
    $m.innerHTML = h;
    document.getElementById('volver').onclick = () => proyectos();
    if (F) conectarEdicion(p);
  }

  function conectarEdicion(p) {
    const sm = document.getElementById('sm'), sv = document.getElementById('sv');
    // Antes de redibujar (cambio de mes o fuente nueva) se guarda lo escrito, para no perderlo
    const cambiarMes = () => {
      const v = +sv.value; if (!(v >= 2000 && v <= 2100)) return;
      const r = recoger(); SV = v; SM = +sm.value;
      ficha(p, r.n ? r.n + ' cambio(s) guardados en este equipo antes de cambiar de mes.' : null);
      if (r.err.length) alert(r.err.join('\n'));
    };
    sm.onchange = cambiarMes; sv.onchange = cambiarMes;
    $m.querySelectorAll('[data-af]').forEach((b) => {
      b.onclick = () => {
        const box = $m.querySelector('[data-afbox="' + b.dataset.af + '"]');
        box.innerHTML = '<div class="row" style="margin-top:6px"><input type="text" placeholder="Código fuente" data-nf="codigo" style="width:140px"><input type="text" placeholder="Nombre de la fuente" data-nf="nombre" style="width:260px"><input type="text" class="num" inputmode="decimal" placeholder="Definitivo" data-nf="definitivo"><button type="button" class="b sm pri" data-nfok="1">Agregar</button></div><p class="help small">La actividad se repite con otra fuente (sirve para regionalizar). El código de elemento lo asigna el banco al cargar.</p>';
        box.querySelector('[data-nfok]').onclick = () => {
          const g = (k) => box.querySelector('[data-nf="' + k + '"]').value.trim();
          const def = leerNum(g('definitivo'));
          if (!g('codigo') && !g('nombre')) { alert('Indica el código o el nombre de la fuente.'); return; }
          if (Number.isNaN(def)) { alert('Definitivo inválido.'); return; }
          recoger();
          const tmp = 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
          C['n:' + tmp] = { t: 'fuente_nueva', pid: p.id, aid: +b.dataset.af, tmp, vigencia: D.vigencia, codigo: g('codigo'), nombre: g('nombre'), definitivo: def, en: ahoraIso() };
          guardarLocal(); nav(ACT); ficha(p, 'Fuente agregada en este equipo.');
        };
      };
    });
    $m.querySelectorAll('[data-quitar]').forEach((b) => { b.onclick = () => { const tmp = b.dataset.quitar; Object.keys(C).forEach((k) => { if (C[k].tmp === tmp) delete C[k]; }); guardarLocal(); nav(ACT); ficha(p, 'Fuente nueva quitada.'); }; });
    const recoger = () => {
      let n = 0; const err = [];
      // Datos básicos (se compara con el valor del archivo)
      const campos = {}, antes = {};
      $m.querySelectorAll('[data-pc]').forEach((el) => { const k = el.dataset.pc, v = el.value.trim(); if (v !== String(p[k] || '')) { campos[k] = v; antes[k] = p[k] || ''; } });
      if ('nombre' in campos && !campos.nombre) err.push('El nombre del proyecto no puede quedar vacío.');
      else {
        const prev = JSON.stringify((C['p:' + p.id] || {}).campos || {});
        if (Object.keys(campos).length) C['p:' + p.id] = { t: 'proyecto', pid: p.id, campos, antes, en: ahoraIso() }; else delete C['p:' + p.id];
        if (JSON.stringify(campos) !== prev) n++;
      }
      // Homologación con la meta del PDM + transcripción
      p.productos.forEach((x) => {
        const sel = $m.querySelector('[data-hk="' + x.id + '"]'), ta = $m.querySelector('[data-ht="' + x.id + '"]');
        const k0 = (x.homologacion && x.homologacion.key) || '', t0 = (x.homologacion && x.homologacion.transcripcion) || '';
        const k = sel.value; let tr = ta.value.trim();
        const m = D.pdm && D.pdm.metas.find((y) => y.k === k);
        const prev = C['h:' + x.id];
        if (k !== (prev ? prev.metaKey || '' : k0) && m && (!tr || tr === t0 || (prev && tr === prev.transcripcion))) tr = m.m;   // al cambiar la meta, la transcripción toma su texto literal
        if (k === k0 && tr === t0) { if (prev) { delete C['h:' + x.id]; n++; } return; }
        if (!prev || prev.metaKey !== (k || null) || prev.transcripcion !== tr) { C['h:' + x.id] = { t: 'homologar', pid: p.id, prodId: x.id, metaKey: k || null, metaTexto: m ? m.m : '', transcripcion: tr, antes: { metaKey: k0 || null, transcripcion: t0 }, en: ahoraIso() }; n++; }
      });
      // Definitivo y seguimiento del mes por registro actividad × fuente
      const porRef = {};
      $m.querySelectorAll('input[data-ref]').forEach((el) => { (porRef[el.dataset.ref] = porRef[el.dataset.ref] || {})[el.dataset.k] = el.value; });
      const todas = regs(p);
      Object.entries(porRef).forEach(([ref, v]) => {
        const f = todas.find((y) => refDe(y) === ref); if (!f) return;
        const vals = {};
        for (const k of ['definitivo', 'compromisos', 'obligaciones', 'pagos']) { vals[k] = leerNum(v[k]); if (Number.isNaN(vals[k])) { err.push('Valor inválido (' + k + ') en ' + (f.nombre || f.codigo) + '; no se guardó esa fila.'); return; } }
        if (f.nueva) { const cn = C['n:' + f.tmp]; if (cn.definitivo !== vals.definitivo) { cn.definitivo = vals.definitivo; n++; } }
        else {
          const prevD = C['d:' + ref];
          if ((f.definitivo ?? null) === vals.definitivo) { if (prevD) { delete C['d:' + ref]; n++; } }
          else if (vals.definitivo == null) err.push('El definitivo de ' + (f.nombre || f.codigo) + ' no puede quedar vacío.');
          else if (!prevD || prevD.valor !== vals.definitivo) { C['d:' + ref] = { t: 'definitivo', pid: p.id, fid: f.id, vigencia: D.vigencia, valor: vals.definitivo, antes: f.definitivo ?? null, en: ahoraIso() }; n++; }
        }
        const b = segBase(f, SV, SM) || {}, ks = 's:' + ref + ':' + SV + ':' + SM, prevS = C[ks];
        if (['compromisos', 'obligaciones', 'pagos'].every((k) => (b[k] ?? null) === vals[k])) { if (prevS) { delete C[ks]; n++; } }
        else if (!prevS || ['compromisos', 'obligaciones', 'pagos'].some((k) => prevS[k] !== vals[k])) {
          if (vals.pagos != null && vals.obligaciones != null && vals.pagos > vals.obligaciones) err.push('Aviso: pagos mayores que obligaciones en ' + (f.nombre || f.codigo) + ' (se guardó igual).');
          C[ks] = { t: 'seguimiento', pid: p.id, fid: f.nueva ? null : f.id, tmp: f.nueva ? f.tmp : null, vigencia: SV, mes: SM, compromisos: vals.compromisos, obligaciones: vals.obligaciones, pagos: vals.pagos, antes: { compromisos: b.compromisos ?? null, obligaciones: b.obligaciones ?? null, pagos: b.pagos ?? null }, en: ahoraIso() }; n++;
        }
      });
      guardarLocal(); nav(ACT);
      return { n, err };
    };
    document.getElementById('guardar').onclick = () => {
      const r = recoger();
      ficha(p, r.n ? r.n + ' cambio(s) guardados en este equipo. ' + nCambios() + ' pendientes de cargar al banco.' : 'No había cambios nuevos.');
      if (r.err.length) alert(r.err.join('\n'));
    };
  }

  // ---------- Cambios pendientes → archivo .json para cargar al banco ----------
  const DESC = { proyecto: 'Datos básicos', homologar: 'Homologación', fuente_nueva: 'Fuente nueva', definitivo: 'Definitivo', seguimiento: 'Seguimiento' };
  function cambios() {
    const L = Object.entries(C).sort((a, b) => String(a[1].en).localeCompare(String(b[1].en)));
    const nom = (pid) => { const p = D.proyectos.find((x) => x.id === pid); return p ? p.pi + ' · ' + p.nombre : '—'; };
    const det = (c) => c.t === 'proyecto' ? Object.entries(c.campos).map(([k, v]) => k + ': ' + v).join(' · ').slice(0, 200)
      : c.t === 'homologar' ? (c.metaTexto || 'Sin meta') + ' — ' + (c.transcripcion || '').slice(0, 120)
      : c.t === 'fuente_nueva' ? [c.codigo, c.nombre].filter(Boolean).join(' · ') + ' — definitivo ' + money(c.definitivo)
      : c.t === 'definitivo' ? money(c.antes) + ' → ' + money(c.valor)
      : D.meses[c.mes - 1] + ' ' + c.vigencia + ': compromisos ' + money(c.compromisos) + ', obligaciones ' + money(c.obligaciones) + ', pagos ' + money(c.pagos);
    $m.innerHTML = banda() + head('Formulador sin conexión', 'Cambios para cargar (' + L.length + ')', 'Descarga el archivo de cambios y súbelo en la plataforma: <b>Cargar datos → Cambios del archivo HTML</b>. Verás una vista previa antes de guardar.') +
      '<div class="row"><button type="button" class="b pri" id="desc"' + (L.length ? '' : ' disabled') + '>Descargar cambios (.json)</button><button type="button" class="b" id="borrar"' + (L.length ? '' : ' disabled') + '>Descartar todos</button></div>' +
      (L.length ? '<div class="tw"><table><thead><tr><th>Proyecto</th><th>Cambio</th><th>Detalle</th><th></th></tr></thead><tbody>' +
        L.map(([k, c]) => '<tr><td class="small">' + esc(nom(c.pid)) + '</td><td>' + DESC[c.t] + '</td><td class="small">' + esc(det(c)) + '</td><td><button type="button" class="b ghost sm" data-del="' + esc(k) + '">Quitar</button></td></tr>').join('') + '</tbody></table></div>' : '<p class="help">No hay cambios pendientes.</p>');
    $m.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => { const c = C[b.dataset.del]; delete C[b.dataset.del]; if (c && c.t === 'fuente_nueva') Object.keys(C).forEach((k) => { if (C[k].tmp === c.tmp) delete C[k]; }); guardarLocal(); ir('cambios'); }; });
    document.getElementById('borrar').onclick = () => { if (confirm('¿Descartar todos los cambios guardados en este equipo? No se puede deshacer.')) { C = {}; guardarLocal(); ir('cambios'); } };
    document.getElementById('desc').onclick = () => {
      const out = { tipo: D.tipoCambios, version: 1, entidad: { codigo_dane: D.entidad.codigo_dane, nombre: D.entidad.nombre }, generado: D.generado, exportado: ahoraIso(), cambios: L.map(([, c]) => c) };
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1)], { type: 'application/json' }));
      a.download = 'Cambios_banco_' + D.entidad.codigo_dane + '_' + ahoraIso().slice(0, 16).replace(/[:T]/g, '-') + '.json';
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    };
  }

  let QM = '';
  function pdm() {
    if (!D.pdm) { $m.innerHTML = banda() + head('Plan de desarrollo', 'Metas', 'No hay un plan de desarrollo cargado.'); return; }
    const q = QM.toLowerCase();
    const M = D.pdm.metas.filter((m) => !q || (m.m + ' ' + m.s + ' ' + m.r + ' ' + m.c).toLowerCase().includes(q));
    $m.innerHTML = banda() + head('Plan de desarrollo', 'Metas de producto (' + D.pdm.metas.length + ')', esc(D.pdm.titulo || '') + (D.pdm.corte ? ' · Corte ' + esc(D.pdm.corte) : '')) +
      '<div class="filters"><input type="search" id="qm" placeholder="Buscar meta, sector o responsable" value="' + esc(QM) + '"></div>' +
      '<div class="tw"><table><thead><tr><th>Línea</th><th>Código</th><th>Meta</th><th>Sector</th><th>Responsable</th><th class="n">Avance cuatrienio</th><th>BPIN</th></tr></thead><tbody>' +
      M.map((m) => '<tr><td>' + esc(m.l) + '</td><td class="small">' + esc(m.c) + '</td><td>' + esc(m.m) + '<br><small class="mut">' + esc(m.i) + '</small>' + (m.rez ? ' <span class="pill bad">Rezagada</span>' : '') + '</td><td>' + esc(m.s) + '</td><td class="small">' + esc(m.r) + '</td><td class="n">' + pct(m.avC) + '</td><td class="small">' + (m.b || []).map(esc).join('<br>') + '</td></tr>').join('') + '</tbody></table></div>';
    const qi = document.getElementById('qm'); qi.oninput = () => { QM = qi.value; pdm(); const n = document.getElementById('qm'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  }
  ir('inicio');
})();
`;
