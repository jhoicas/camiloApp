// Flujo del municipio con datos FICTICIOS: PIIP (CSV con BPIN dañado) → fichas, egresos de inversión por rubro, PDT → homologación
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { buildApp } from '../src/server.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed-demo.js';
import { catalogoDe } from '../src/pdt.js';

const XLSX = createRequire(import.meta.url)('xlsx');
const xlsx = (hojas) => { const wb = XLSX.utils.book_new(); for (const [n, rows] of Object.entries(hojas)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), n); return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }); };

const BPIN = '202699990333';
const HEAD_PIIP = ['ProyectoId', 'ObjetivoEspecificoId', 'ProductoId', 'ActividadId', 'ActividadSeguimientoId', 'CodigoSector', 'Sector', 'CodigoEntidadResponsable', 'CodigoEntidad', 'EntidadProyecto', 'Bpin', 'NombreProyecto',
  'ObjetivoEspecifico', 'CodigoProducto', 'Producto', 'Etapa', 'UMP', 'CodigoIndicador', 'Indicador', 'UMI', 'TipoIndicador', 'Acumula', 'MetaTotalIndicador', 'Vigencia', 'Periodo', 'MetaVigencia', 'AvanceEjecutado',
  'EntregableActividad', 'NombreEntregableActividad', 'CostoSolicitado', 'CostoVigente', 'ObligadoVigente', 'ObligadoReserva', 'fechaCorte', 'fechaReporte'];
const filaPiip = (bpin, act, nombreAct, vig, obl, prod = '9901001', prodId = '501') => ['7001', '601', prodId, act, '', '22', 'Educación', '1', '00000', 'MUNICIPIO DEMO', bpin, 'Proyecto educativo demo (ficticio)',
  'Mejorar el acceso (demo)', prod, 'Servicio de apoyo demo', 'Inversión', 'Número', '990100100', 'Personas atendidas demo', 'Número', 'Principal', 'No', '10', '2026', '10', '10,00', '4,00',
  'Actividad', nombreAct, vig, vig, obl, '0,00', 'Oct 31 2026', '10/31/2026'];
// CSV en Windows-1252 (como lo exporta PIIP), con números con coma decimal
function csvPiip(bpin) {
  const linea = (r) => r.map((v) => (/[,"]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : v)).join(',');
  const txt = [HEAD_PIIP, filaPiip(bpin, '8001', 'Realizar talleres con docentes (demo)', '300.000.000,00', '100.000.000,00'),
    filaPiip(bpin, '8002', 'Entregar material pedagógico (demo)', '100.000.000,00', '50.000.000,00'),
    filaPiip(bpin, '8003', 'Dotar aulas (demo)', '80.000.000,00', '0,00', '9901002', '502')].map(linea).join('\r\n');
  const bytes = new Uint8Array(txt.length);
  for (let i = 0; i < txt.length; i++) bytes[i] = txt.charCodeAt(i) > 255 ? 63 : txt.charCodeAt(i);   // latin-1 ≈ windows-1252 para estos caracteres
  return Buffer.from(bytes);
}
const rubrosDemo = () => xlsx({ Hoja1: [
  ['FUENTE', 'SECTOR', 'NOMBRE SECTOR', 'PROGRAMA', 'NOMBRE PROGRAMA', 'PRODUCTO', 'NOMBRE PRODUCTO', 'CODIGO', 'FUENTE', 'NOM. FUENTE', 'PROYECTO', 'NOM PROYECTO', 'C. COSTOS', 'RESUM', 'NOMBRE',
    'INICIAL', 'ADICIONES', 'REBAJAS', 'CREDITOS', 'CONTRACREDITOS', 'APLAZAMIENTO', 'PTO DEFINITIVO', 'DISPONIBILIDADES MES', 'DISPONIBILIDADES ACUMULADO', 'COMPROMISOS MES', 'COMPROMISOS ACUMULADO',
    'OBLIGACIONES MES', 'OBLIGACIONES ACUMULADO', 'PAGOS MES', 'PAGOS', 'PTO DISPONIBLE'],
  ['SGP', '22', 'EDUCACIÓN', '9901', 'Programa demo', '9901001', 'Servicio de apoyo demo', '2.3.2.02.02.009.9901001.1', '1.2.4.1.03', 'SGP EDUCACION DEMO', BPIN, 'Proyecto educativo demo', '1', '1', 'x',
    0, 0, 0, 0, 0, 0, 200000000, 0, 0, 0, 160000000, 0, 120000000, 0, 80000000, 0],
  ['PROPIOS', '22', 'EDUCACIÓN', '9901', 'Programa demo', '9901001', 'Servicio de apoyo demo', '2.3.2.02.02.009.9901001.2', '1.2.1.0.00', 'INGRESOS CORRIENTES DEMO', BPIN, 'Proyecto educativo demo', '1', '2', 'x',
    0, 0, 0, 0, 0, 0, 200000000, 0, 0, 0, 100000000, 0, 40000000, 0, 40000000, 0],
  ['PROPIOS', '22', 'EDUCACIÓN', '9901', 'Programa demo', '9901002', 'Dotación demo', '2.3.2.02.01.003.9901002.1', '1.2.1.0.00', 'INGRESOS CORRIENTES DEMO', BPIN, 'Proyecto educativo demo', '1', '3', 'x',
    0, 0, 0, 0, 0, 0, 80000000, 0, 0, 0, 80000000, 0, 0, 0, 0, 0],
] });
const anexoDemoMun = () => xlsx({
  'Matriz indicadores': [['Cód. línea', 'Línea estratégica', 'Sector', 'Cód. programa', 'Programa', 'Cód. producto', 'Meta de producto', 'Indicador', 'Responsable', 'Proyectos BPPIM', 'Línea base', 'Meta cuatrienio', 'Prog. 2026'],
    ['1', 'Línea demo', 'Educación', '9901', 'Programa demo', '1.22.9901.9901001.1', 'ATENDER 400 PERSONAS (DEMO)', 'Personas atendidas', 'Secretaría demo', BPIN, 0, 400, 100],
    ['1', 'Línea demo', 'Educación', '9901', 'Programa demo', '1.22.9901.9901002.1', 'DOTAR 10 AULAS (DEMO)', 'Aulas dotadas', 'Secretaría demo', BPIN, 0, 10, 3]],
  Instrucciones: [['Anexo 1 demo'], ['Fecha de corte: 31 de octubre de 2026.']] });
const pdtDemo = () => xlsx({ 'BASE GENERAL PDT': [
  ['No. LÍNEA ESTRATÉGICA', 'LÍNEAS ESTRATÉGICAS', 'OBJETIVOS ESPECÍFICOS', 'Cod. Sector', 'SECTOR', 'Cod. Programa', 'PROGRAMAS ', 'ODS ASOCIADO', 'Cod. Producto', 'PRODUCTO', 'Cod. Indicador', 'INDICADOR DE PRODUCTO', 'UNIDAD DE MEDIDA', 'META PRODUCTO ', 'META PRODUCTO CUATRIENAL', 'RESPONSABLES'],
  ['1', 'Línea demo', 'Objetivo demo', '22', 'EDUCACIÓN', '9901', 'Programa demo', '4', '9901001', 'Servicio de apoyo demo', '990100100', 'Personas atendidas', 'Número', '1.1.1.9901.001', '400 personas atendidas con el programa (demo)', 'Secretaría demo'],
  ['1', '', '', '22', 'EDUCACIÓN', '9901', 'Programa demo', '4', '9901002', 'Dotación demo', '990100200', 'Aulas dotadas', 'Número', '1.1.1.9901.002', '10 aulas dotadas (demo)', 'Secretaría demo']] });

function multipart(nombre, buf, campos = {}) {
  const b = '----bpm' + Math.random().toString(16).slice(2);
  const partes = Object.entries(campos).map(([k, v]) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  return { payload: Buffer.concat([...partes, Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]), headers: { 'content-type': 'multipart/form-data; boundary=' + b } };
}
async function entorno() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-mun-'));
  const app = buildApp({ dbFile: join(dir, 'banco.db'), uploadsDir: join(dir, 'uploads') });
  await app.ready(); seed(app.db);
  const r = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'formulador@demo.test', password: DEMO_PASSWORD } });
  const cookie = r.headers['set-cookie'].split(';')[0];
  const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
  const h = { cookie, 'x-csrf': yo.csrf };
  await app.inject({ method: 'POST', url: '/api/consentimiento', headers: h });
  const s = { get: (url) => app.inject({ url, headers: { cookie } }), post: (url, payload) => app.inject({ method: 'POST', url, headers: h, payload }),
    subir: (url, n, buf, c) => { const m = multipart(n, buf, c); return app.inject({ method: 'POST', url, headers: { ...h, ...m.headers }, payload: m.payload }); } };
  return { app, s, fin: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('código de catálogo dentro del código del Anexo', () => {
  assert.equal(catalogoDe('1.12.1202.1202007.1'), '1202007');
  assert.equal(catalogoDe('4599002'), '4599002');
});

test('municipio: PIIP CSV con BPIN dañado → fichas; egresos por rubro → definitivo y seguimiento; PDT → homologación', async () => {
  const { s, fin } = await entorno();
  // 1) PIIP en Excel (BPIN completo) y luego el mismo en CSV con el BPIN en notación científica
  const x = (await s.subir('/api/imports/piip', 'piip.xlsx', xlsx({ R: [HEAD_PIIP, filaPiip(BPIN, '8001', 'Realizar talleres con docentes (demo)', 300000000, 100000000)] }))).json();
  await s.post('/api/imports/' + x.id + '/confirmar', {});
  const c = await s.subir('/api/imports/piip', 'Reporte PIIP.csv', csvPiip('2.02699E+11'));
  assert.equal(c.statusCode, 200, c.body);
  const rc = c.json().resumen;
  assert.equal(rc.bpinReparados, 1, 'BPIN recuperado por el ProyectoId');
  assert.equal(rc.fichasNuevas, 1);
  const cc = (await s.post('/api/imports/' + c.json().id + '/confirmar', { crearFichas: true })).json();
  assert.equal(cc.fichas.creadas, 1);
  assert.equal(cc.fichas.actividadesNuevas, 3);
  const L = (await s.get('/api/proyectos')).json().proyectos;
  const p = L.find((x) => x.bpin === BPIN);
  assert.ok(p && p.codigoBanco, 'ficha creada con su PI del banco');
  let f = (await s.get('/api/proyectos/' + p.id)).json();
  assert.equal(f.cadena.productos.length, 2);
  assert.equal(f.cadena.productos[0].codigoCatalogo, '9901001');
  assert.equal(f.cadena.productos[0].actividades.length, 2);

  // 2) Egresos de inversión por rubro
  const e = (await s.subir('/api/imports/ejecucion', 'Ejecucion_Presupuestal_de_Egresos_Inversion_20261031.xlsx', rubrosDemo())).json();
  assert.equal(e.resumen.formato, 'rubro');
  assert.deepEqual(e.resumen.corte, { vigencia: 2026, mes: 10 });
  assert.equal(e.resumen.fuentesVinculadas, 2);
  const ec = (await s.post('/api/imports/' + e.id + '/confirmar', {})).json();
  assert.equal(ec.aplicado.formato, 'rubro');
  assert.equal(ec.aplicado.registros, 5, 'producto 1: 2 actividades × 2 fuentes; producto 2: 1 actividad × 1 fuente');
  f = (await s.get('/api/proyectos/' + p.id)).json();
  const [a1, a2] = f.cadena.productos[0].actividades;   // costo vigente PIIP 300 M y 100 M → 75 % / 25 %
  const sgp1 = a1.fuentes.find((x) => x.codigo === '1.2.4.1.03');
  assert.equal(sgp1.definitivo, 150000000, 'definitivo del proyecto repartido por costo vigente');
  assert.equal(sgp1.ccpet.codigo, '2.3.2.02.02.009');
  assert.equal(sgp1.meses[2026][10].compromisos, 120000000);
  assert.equal(sgp1.meses[2026][10].obligaciones, 90000000);
  assert.match(sgp1.meses[2026][10].origen, /^prorrateo:/);
  assert.equal(a2.fuentes.find((x) => x.codigo === '1.2.4.1.03').definitivo, 50000000);
  const unica = f.cadena.productos[1].actividades[0].fuentes[0];
  assert.equal(unica.definitivo, 80000000, 'una sola actividad: valor exacto');
  assert.match(unica.meses[2026][10].origen, /^egresos:/);
  const total = f.cadena.productos.flatMap((x) => x.actividades.flatMap((a) => a.fuentes)).reduce((t, x) => t + x.definitivo, 0);
  assert.equal(total, 480000000, 'la suma de definitivos da el total del reporte');

  // 3) Anexo 1 y PDT → homologación automática con la transcripción del PDT
  const an = (await s.subir('/api/imports/anexo', 'anexo.xlsx', anexoDemoMun())).json();
  await s.post('/api/imports/' + an.id + '/confirmar', {});
  const pd = (await s.subir('/api/imports/pdt', 'PDT.xlsx', pdtDemo())).json();
  assert.equal(pd.resumen.metas, 2);
  const pc = (await s.post('/api/imports/' + pd.id + '/confirmar', {})).json();
  assert.equal(pc.aplicado.homologados, 2);
  f = (await s.get('/api/proyectos/' + p.id)).json();
  assert.equal(f.cadena.productos[0].homologacion.texto, 'ATENDER 400 PERSONAS (DEMO)');
  assert.equal(f.cadena.productos[0].homologacion.transcripcion, '400 personas atendidas con el programa (demo)');
  await fin();
});

// Plan de Desarrollo Departamental FICTICIO con la forma del de la gobernación (hojas «Catálogo MP» y «DATA»)
const HEAD_CAT = ['CENTRO GESTOR', 'linea_estrategica', 'cod LE', 'programa', 'Cod Prog', 'Meta_Resultado', 'Cod MR', 'indicador_resultado', 'periodicidad_meta', 'comportamiento_indicador', 'valor_linea_base', 'año_linea_base',
  'unidad_medida', 'mp_cantidad', 'sol_mprod_valorunitario', 'total', 'mp_sujeto', 'mp_frase_calificativa', 'LLAVE', 'META DE PRODUCTO FINAL - ARREGLADA', 'producto', 'indicador_productos', 'Cod Indicador Prod', 'DEPENDENCIA', 'COD MP', 'OBSERVACIÓN'];
const filaCat = (llave, meta, prod, dep, codMp, le = '2') => ['1105', le + '-Línea social demo', le, '24-Programa educativo demo', '24', '24009-AUMENTAR COBERTURA (DEMO)', '24009', 'Cobertura', 'ANUAL', 'Incremento', '0', '2023', 'Número', '400', '', '', '', '', llave, meta, prod + '-Producto demo', prod + '00-Indicador demo', prod + '00', dep, codMp, ''];
const HEAD_DATA = ['enti_codigo', 'Dependencia', 'linea_codigo_estrategia', 'cat_sector', 'cat_nombre_sector', 'LLAVE SODR', 'COD MP', 'Cod Meta ODS', 'TOTAL 2024', 'TOTAL 2025', 'TOTAL 2026', 'TOTAL 2027'];
const pddDemo = () => xlsx({
  'Catálogo MP': [HEAD_CAT,
    filaCat('L1', 'BENEFICIAR A 400 NIÑOS CON BÚSQUEDA ACTIVA (DEMO)', '9901001', 'SECRETARÍA DE EDUCACIÓN', 'MP001'),
    filaCat('L2', 'ATENDER 50 PERSONAS EN CULTURA (DEMO)', '9901001', 'SECRETARÍA DE CULTURA', 'MP002'),
    filaCat('L3', 'DOTAR 10 AULAS (DEMO)', '9901002', 'SECRETARÍA DE EDUCACIÓN', 'MP003', '3')],
  DATA: [HEAD_DATA, ['1105', 'EDUCACIÓN', '2', '22', 'EDUCACIÓN', 'L1', 'MP001', '4.1', 100, 200, 300, 400], ['1105', 'CULTURA', '2', '33', 'CULTURA', 'L2', 'MP002', '4.7', 10, 10, 10, 10],
    ['1105', 'EDUCACIÓN', '3', '22', 'EDUCACIÓN', 'L3', 'MP003', '', 5, 5, 5, 5], ['1105', 'OTRA', '2', '22', 'EDUCACIÓN', 'L1', '', '', 1, 1, 1, 1]] });

test('gobernación: Plan de Desarrollo Departamental (Catálogo MP + DATA) como plan vigente y homologación por producto y dependencia', async () => {
  const { s, fin } = await entorno();
  const x = (await s.subir('/api/imports/piip', 'piip.xlsx', xlsx({ R: [HEAD_PIIP, filaPiip(BPIN, '8001', 'Realizar talleres con docentes (demo)', 300000000, 100000000), filaPiip(BPIN, '8003', 'Dotar aulas (demo)', 80000000, 0, '9901002', '502')] }))).json();
  await s.post('/api/imports/' + x.id + '/confirmar', { crearFichas: true });
  const p = (await s.get('/api/proyectos')).json().proyectos.find((y) => y.bpin === BPIN);
  await s.post('/api/proyectos/' + p.id, { dependencia: 'Secretaría de Educación del Valle del Cauca' });
  const r = await s.subir('/api/imports/anexo', 'PDD 2024-2027.xlsx', pddDemo());
  assert.equal(r.statusCode, 200, r.body);
  const v = r.json().resumen;
  assert.equal(v.formato, 'pdd');
  assert.equal(v.metas, 3);
  assert.equal(v.lineas, 2);
  assert.equal(v.inversion, 1000 + 40 + 20 + 4, 'inversión por LLAVE, sumando filas repetidas');
  const c = (await s.post('/api/imports/' + r.json().id + '/confirmar', {})).json();
  assert.equal(c.homologacion.homologados, 2, JSON.stringify(c.homologacion));
  const pdm = (await s.get('/api/pdm')).json().pdm;
  assert.equal(pdm.metas.length, 3);
  assert.equal(pdm.lineas.find((l) => l.l === '2').n, 'Línea social demo');
  assert.equal(pdm.metas.find((m) => m.c === '9901002').s, 'EDUCACIÓN');
  const f = (await s.get('/api/proyectos/' + p.id)).json();
  const prod1 = f.cadena.productos.find((y) => y.codigoCatalogo === '9901001');
  assert.equal(prod1.homologacion.texto, 'BENEFICIAR A 400 NIÑOS CON BÚSQUEDA ACTIVA (DEMO)', 'dos metas con el mismo producto: gana la de la dependencia del proyecto');
  assert.equal(f.cadena.productos.find((y) => y.codigoCatalogo === '9901002').homologacion.texto, 'DOTAR 10 AULAS (DEMO)');
  assert.equal(f.metas.length, 2, 'la ficha muestra las metas homologadas aunque el plan no traiga BPIN');
  assert.match(f.metas[0].vinculo, /^Homologada/);
  // Ejecución del banco (egresos por rubro) → llega a la meta del plan departamental y a la ficha
  const e = (await s.subir('/api/imports/ejecucion', 'Ejecucion_Presupuestal_de_Egresos_Inversion_20261031.xlsx', rubrosDemo())).json();
  await s.post('/api/imports/' + e.id + '/confirmar', {});
  const pdm2 = (await s.get('/api/pdm')).json().pdm;
  const m1 = pdm2.metas.find((m) => m.m.startsWith('BENEFICIAR A 400'));
  assert.equal(m1.ej.definitivo, 400000000);
  assert.equal(m1.ej.compromisos, 260000000);
  assert.equal(pdm2.lineas.find((l) => l.l === '2').comp, 260000000, 'avance financiero por línea con la ejecución del banco');
  const f2 = (await s.get('/api/proyectos/' + p.id)).json();
  assert.equal(f2.ejecucionBanco.corte, 'Octubre 2026');
  assert.equal(f2.ejecucionBanco.obligaciones, 160000000);
  await fin();
});

test('cuatrienio: definitivo y seguimiento por vigencia (2025, 2026, 2027) sin mezclarse; ficha, plan y Plan de Acción por vigencia', async () => {
  const { s, fin } = await entorno();
  const x = (await s.subir('/api/imports/piip', 'piip.xlsx', xlsx({ R: [HEAD_PIIP, filaPiip(BPIN, '8001', 'Realizar talleres con docentes (demo)', 300000000, 100000000), filaPiip(BPIN, '8002', 'Entregar material pedagógico (demo)', 100000000, 50000000), filaPiip(BPIN, '8003', 'Dotar aulas (demo)', 80000000, 0, '9901002', '502')] }))).json();
  await s.post('/api/imports/' + x.id + '/confirmar', { crearFichas: true });
  const an = (await s.subir('/api/imports/anexo', 'anexo.xlsx', anexoDemoMun())).json();
  await s.post('/api/imports/' + an.id + '/confirmar', {});
  // Egresos 2026 (definitivo 480 M) y egresos 2025 con la mitad de valores
  for (const [nombre, factor] of [['Ejecucion_Presupuestal_de_Egresos_Inversion_20261031.xlsx', 1], ['Ejecucion_Presupuestal_de_Egresos_Inversion_20251231.xlsx', 0.5]]) {
    const wb = XLSX.read(rubrosDemo(), { type: 'buffer' }); const rows = XLSX.utils.sheet_to_json(wb.Sheets.Hoja1, { header: 1 });
    const mod = rows.map((r, i) => (i === 0 ? r : r.map((v, j) => (j >= 15 && typeof v === 'number' ? v * factor : v))));
    const e = (await s.subir('/api/imports/ejecucion', nombre, xlsx({ Hoja1: mod }))).json();
    assert.equal(e.resumen.corte.vigencia, factor === 1 ? 2026 : 2025);
    await s.post('/api/imports/' + e.id + '/confirmar', {});
  }
  const p = (await s.get('/api/proyectos')).json().proyectos.find((y) => y.bpin === BPIN);
  const total = (f) => f.cadena.productos.flatMap((y) => y.actividades.flatMap((a) => a.fuentes)).reduce((t, y) => t + (y.definitivo || 0), 0);
  const f26 = (await s.get('/api/proyectos/' + p.id + '?vigencia=2026')).json(), f25 = (await s.get('/api/proyectos/' + p.id + '?vigencia=2025')).json();
  assert.equal(total(f26), 480000000, 'definitivo 2026');
  assert.equal(total(f25), 240000000, 'definitivo 2025, sin pisar el de 2026');
  assert.equal(f25.ejecucionBanco.corte, 'Diciembre 2025');
  assert.equal(f26.ejecucionBanco.corte, 'Octubre 2026');
  assert.deepEqual(f26.vigencias, [2024, 2025, 2026, 2027]);
  // Definitivo 2027 a mano en un registro: 2026 queda igual
  const reg = f26.cadena.productos[0].actividades[0].fuentes[0];
  const r = await s.post('/api/proyectos/' + p.id + '/fuentes/' + reg.id, { codigo: reg.codigo, nombre: reg.nombre, pep: reg.pep, definitivo: 999, vigencia: 2027 });
  assert.equal(r.statusCode, 200, r.body);
  const f27 = (await s.get('/api/proyectos/' + p.id + '?vigencia=2027')).json();
  assert.equal(total(f27), 999);
  assert.equal(total((await s.get('/api/proyectos/' + p.id + '?vigencia=2026')).json()), 480000000);
  // Plan de desarrollo y Plan de Acción por vigencia
  const pdm25 = (await s.get('/api/pdm?vigencia=2025')).json().pdm, pdm26 = (await s.get('/api/pdm?vigencia=2026')).json().pdm;
  assert.equal(pdm25.vigencia, 2025);
  assert.equal(pdm26.vigencia, 2026);
  assert.ok(pdm25.metas.find((m) => m.ej) && pdm25.metas.find((m) => m.ej).ej.definitivo < pdm26.metas.find((m) => m.ej).ej.definitivo, 'ejecución del banco por vigencia');
  const pa25 = (await s.get('/api/informes/plan-accion?vigencia=2025')).json(), pa26 = (await s.get('/api/informes/plan-accion?vigencia=2026')).json();
  const sumDef = (pa) => pa.filas.reduce((t, f) => t + (typeof f[50] === 'number' ? f[50] : 0), 0);
  assert.ok(sumDef(pa25) > 0 && Math.abs(sumDef(pa26) - 2 * sumDef(pa25)) < 1, 'Plan de Acción toma el definitivo de su vigencia');
  await fin();
});

test('HTML de formulador: editar sin conexión → archivo de cambios → vista previa y carga al banco con permisos y auditoría', async () => {
  const { app, s, fin } = await entorno();
  const x = (await s.subir('/api/imports/piip', 'piip.xlsx', xlsx({ R: [HEAD_PIIP, filaPiip(BPIN, '8001', 'Realizar talleres con docentes (demo)', 300000000, 100000000), filaPiip(BPIN, '8002', 'Entregar material pedagógico (demo)', 100000000, 50000000), filaPiip(BPIN, '8003', 'Dotar aulas (demo)', 80000000, 0, '9901002', '502')] }))).json();
  await s.post('/api/imports/' + x.id + '/confirmar', { crearFichas: true });
  const e = (await s.subir('/api/imports/ejecucion', 'Ejecucion_Presupuestal_de_Egresos_Inversion_20261031.xlsx', rubrosDemo())).json();
  await s.post('/api/imports/' + e.id + '/confirmar', {});
  const an = (await s.subir('/api/imports/anexo', 'anexo.xlsx', anexoDemoMun())).json();
  await s.post('/api/imports/' + an.id + '/confirmar', {});

  // Consulta no puede descargar el modo formulador; el de consulta no lleva identificadores internos
  const lc = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'concejo@demo.test', password: DEMO_PASSWORD } });
  const ck = lc.headers['set-cookie'].split(';')[0];
  assert.equal((await app.inject({ url: '/api/exportar/html?modo=formulador', headers: { cookie: ck } })).statusCode, 403);
  const datos = (html) => JSON.parse(html.match(/<script>const D = ([\s\S]*?);<\/script>/)[1]);
  const dc = datos((await s.get('/api/exportar/html')).body);
  assert.equal(dc.modo, 'consulta');
  assert.equal(dc.proyectos[0].id, undefined);

  const r = await s.get('/api/exportar/html?modo=formulador');
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-disposition'], /_formulador\.html/);
  const D = datos(r.body);
  assert.equal(D.modo, 'formulador');
  assert.deepEqual(D.corte, { vigencia: 2026, mes: 10 });
  const p = D.proyectos.find((y) => y.bpin === BPIN);
  const [pr1, pr2] = p.productos;
  const sgp = pr1.actividades[0].fuentes.find((f) => f.codigo === '1.2.4.1.03');
  const meta2 = D.pdm.metas.find((m) => m.m === 'DOTAR 10 AULAS (DEMO)');
  // Lo que arma el HTML al guardar en el equipo (mismo formato)
  const cambios = [
    { t: 'proyecto', pid: p.id, campos: { nombre: 'Proyecto educativo demo (editado sin conexión)' }, antes: { nombre: p.nombre } },
    { t: 'homologar', pid: p.id, prodId: pr2.id, metaKey: meta2.k, metaTexto: meta2.m, transcripcion: 'Dotar 10 aulas (transcripción del formulador)', antes: { metaKey: pr2.homologacion ? pr2.homologacion.key : null, transcripcion: pr2.homologacion ? pr2.homologacion.transcripcion : '' } },
    { t: 'definitivo', pid: p.id, fid: sgp.id, valor: 155000000, antes: sgp.definitivo },
    { t: 'seguimiento', pid: p.id, fid: sgp.id, tmp: null, vigencia: 2026, mes: 11, compromisos: 130000000, obligaciones: 100000000, pagos: 90000000, antes: { compromisos: null, obligaciones: null, pagos: null } },
    { t: 'fuente_nueva', pid: p.id, aid: pr1.actividades[1].id, tmp: 'n1', codigo: '1.3.2.2', nombre: 'Regalías demo', definitivo: 20000000 },
    { t: 'seguimiento', pid: p.id, fid: null, tmp: 'n1', vigencia: 2026, mes: 11, compromisos: 10000000, obligaciones: 5000000, pagos: null, antes: {} },
  ];
  const archivo = (c, dane = D.entidad.codigo_dane) => Buffer.from(JSON.stringify({ tipo: D.tipoCambios, version: 1, entidad: { codigo_dane: dane }, generado: D.generado, exportado: new Date().toISOString(), cambios: c }));

  // Mientras tanto, alguien cambia el definitivo en el banco → la vista previa lo marca
  await s.post('/api/proyectos/' + p.id + '/fuentes/' + sgp.id, { codigo: sgp.codigo, nombre: sgp.nombre, pep: sgp.pep, definitivo: 151000000 });
  assert.equal((await s.subir('/api/exportar/cambios/leer', 'cambios.json', archivo(cambios, '99999'))).statusCode, 400, 'otra entidad');
  const v = (await s.subir('/api/exportar/cambios/leer', 'cambios.json', archivo(cambios))).json();
  assert.equal(v.total, 6);
  assert.equal(v.errores, 0);
  assert.equal(v.conflictos, 1);
  assert.equal(v.filas.find((f) => f.t === 'definitivo').actual, 151000000);

  const a = (await s.subir('/api/exportar/cambios/aplicar', 'cambios.json', archivo(cambios))).json();
  assert.equal(a.aplicados, 6, JSON.stringify(a));
  assert.equal(a.errores.length, 0);
  const f = (await s.get('/api/proyectos/' + p.id)).json();
  assert.equal(f.proyecto.nombre, 'Proyecto educativo demo (editado sin conexión)');
  const q1 = f.cadena.productos[0], q2 = f.cadena.productos[1];
  assert.equal(q2.homologacion.texto, 'DOTAR 10 AULAS (DEMO)');
  assert.equal(q2.homologacion.transcripcion, 'Dotar 10 aulas (transcripción del formulador)');
  const s2 = q1.actividades[0].fuentes.find((y) => y.id === sgp.id);
  assert.equal(s2.definitivo, 155000000);
  assert.equal(s2.meses[2026][11].obligaciones, 100000000);
  assert.equal(s2.meses[2026][11].origen, 'manual');
  assert.equal(s2.meses[2026][10].obligaciones, sgp.meses[2026][10].obligaciones, 'octubre intacto');
  const nueva = q1.actividades[1].fuentes.find((y) => y.nombre === 'Regalías demo');
  assert.ok(nueva && nueva.elemento, 'la fuente nueva recibe su código de elemento del banco');
  assert.equal(nueva.definitivo, 20000000);
  assert.equal(nueva.meses[2026][11].compromisos, 10000000);
  const au = app.db.prepare("SELECT accion, detalle_json FROM audit_log WHERE detalle_json LIKE '%archivo-html%'").all();
  assert.equal(au.length, 6, 'cada cambio queda en la auditoría con su origen');
  // Volver a cargar el mismo archivo: no duplica (la fuente nueva ya existe → error controlado; lo demás sin cambio)
  const b = (await s.subir('/api/exportar/cambios/aplicar', 'cambios.json', archivo(cambios))).json();
  assert.equal(b.aplicados <= 1, true, JSON.stringify(b));
  assert.equal(b.errores.length, 2, 'fuente repetida y su seguimiento');
  const f2 = (await s.get('/api/proyectos/' + p.id)).json();
  assert.equal(f2.cadena.productos[0].actividades[1].fuentes.filter((y) => y.nombre === 'Regalías demo').length, 1);
  await fin();
});
