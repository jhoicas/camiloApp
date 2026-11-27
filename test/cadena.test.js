import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed-demo.js';
import { anexoDemo, mgaDemoXml, sapDemo } from '../scripts/demo-files.js';
import { corteDesdeNombre } from '../src/ejecucion.js';

function multipart(nombre, buf, campos = {}) {
  const b = '----bpc' + Math.random().toString(16).slice(2);
  const partes = Object.entries(campos).map(([k, v]) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  return { payload: Buffer.concat([...partes, Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]),
    headers: { 'content-type': 'multipart/form-data; boundary=' + b } };
}

async function entorno() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-cad-'));
  const app = buildApp({ dbFile: join(dir, 'banco.db'), uploadsDir: join(dir, 'uploads') });
  await app.ready();
  seed(app.db);
  const sesion = async (email) => {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { email, password: DEMO_PASSWORD } });
    const cookie = r.headers['set-cookie'].split(';')[0];
    const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
    const h = { cookie, 'x-csrf': yo.csrf };
    await app.inject({ method: 'POST', url: '/api/consentimiento', headers: h });
    const subir = (url, nombre, buf, campos) => { const m = multipart(nombre, buf, campos); return app.inject({ method: 'POST', url, headers: { ...h, ...m.headers }, payload: m.payload }); };
    return { get: (url) => app.inject({ url, headers: { cookie } }), post: (url, payload) => app.inject({ method: 'POST', url, headers: h, payload }), subir };
  };
  const auditoria = (accion) => app.db.prepare('SELECT * FROM audit_log WHERE accion = ? ORDER BY id').all(accion);
  return { app, sesion, auditoria, fin: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

// Crea la ficha desde el XML demo (con el Anexo cargado)
async function preparar(e) {
  const s = await e.sesion('planeacion@demo.test');
  const a = (await s.subir('/api/imports/anexo', 'a.xlsx', anexoDemo())).json(); await s.post('/api/imports/' + a.id + '/confirmar');
  const v = (await s.subir('/api/proyectos/mga/leer', 'ProjectSummary.xml', mgaDemoXml())).json();
  const p = (await s.post('/api/proyectos/mga/aplicar', { datos: { ...v.datos, dependencia: 'Secretaría de Infraestructura' }, arbol: v.arbol, productos: v.productos })).json();
  const ficha = (await s.get('/api/proyectos/' + p.id)).json();
  return { s, p, ficha };
}

test('corte desde el nombre del archivo', () => {
  assert.deepEqual(corteDesdeNombre('20261103 Transaccion Z080 a Octubre 2026 (2).XLSX'), { vigencia: 2026, mes: 10 });
  assert.deepEqual(corteDesdeNombre('ejecucion_septiembre_2025.xlsx'), { vigencia: 2025, mes: 9 });
  assert.equal(corteDesdeNombre('reporte.xlsx'), null);
});

test('la ficha trae productos con meta, objetivo y actividades de la MGA', async () => {
  const e = await entorno();
  const { ficha } = await preparar(e);
  const P = ficha.cadena.productos;
  assert.equal(P.length, 2);
  assert.equal(P[0].meta, 20);
  assert.equal(P[0].unidad, 'Kilómetros');
  assert.equal(P[0].actividades.length, 2);
  assert.equal(P[0].actividades[0].costo, 150000000);
  assert.ok(ficha.metasPdm.length > 0);
  await e.fin();
});

test('homologar producto con meta del PDM y transcripción; auditado', async () => {
  const e = await entorno();
  const { s, p, ficha } = await preparar(e);
  const prod = ficha.cadena.productos[0], meta = ficha.metasPdm[0];
  let cad = (await s.post(`/api/proyectos/${p.id}/productos/${prod.id}/homologar`, { metaKey: meta.k, transcripcion: '' })).json();
  assert.equal(cad.productos[0].homologacion.texto, meta.m);
  assert.equal(cad.productos[0].homologacion.transcripcion, meta.m, 'por defecto se transcribe el texto de la meta');
  cad = (await s.post(`/api/proyectos/${p.id}/productos/${prod.id}/homologar`, { metaKey: meta.k, transcripcion: 'Mejorar 20 km de vías terciarias' })).json();
  assert.equal(cad.productos[0].homologacion.transcripcion, 'Mejorar 20 km de vías terciarias');
  assert.equal((await s.post(`/api/proyectos/${p.id}/productos/${prod.id}/homologar`, { metaKey: 'no-existe' })).statusCode, 400);
  assert.equal(e.auditoria('proyecto.homologacion').length, 2);
  await e.fin();
});

test('reporte SAP: importar corte, vincular fuente por PEP y llenarse solo; nuevo corte actualiza', async () => {
  const e = await entorno();
  const { s, p, ficha } = await preparar(e);
  const act = ficha.cadena.productos[0].actividades[0];

  const r = await s.subir('/api/imports/ejecucion', 'Z080 a Septiembre 2026.xlsx', sapDemo({ factor: 0.5 }));
  assert.equal(r.statusCode, 200, r.body);
  const res = r.json().resumen;
  assert.equal(res.filas, 3, 'ignora la fila de totales');
  assert.deepEqual(res.corte, { vigencia: 2026, mes: 9 });
  assert.equal(res.columnas.obligaciones, 'Total Oblig.');
  assert.equal(res.proyectosEnBanco, 1);
  const c = (await s.post('/api/imports/' + r.json().id + '/confirmar', {})).json();
  assert.equal(c.periodo, '2026-09');

  let f2 = (await s.get('/api/proyectos/' + p.id)).json();
  assert.equal(f2.cadena.sap.peps.length, 3);
  assert.match(f2.cadena.sap.corte.nombre, /Septiembre 2026/);

  // vincular la fuente F-01 al PEP: se llena con el corte ya cargado
  const add = (await s.post(`/api/proyectos/${p.id}/actividades/${act.id}/fuentes`, { codigo: 'F-01', nombre: 'Recursos propios', pep: 'PD-0001/1/1/01/01' })).json();
  assert.equal(add.llenados, 1);
  let fu = add.cadena.productos[0].actividades[0].fuentes[0];
  assert.equal(fu.meses[2026][9].definitivo, 120000000);
  assert.equal(fu.meses[2026][9].obligaciones, 48000000);
  assert.equal(fu.meses[2026][9].pagos, 36000000);
  assert.match(fu.meses[2026][9].origen, /^sap:/);
  assert.equal(add.cadena.productos[0].transcripcionSap[0].codigo, 'MP-DEMO-1', 'transcripción sugerida desde la Meta Producto SAP');

  // nuevo corte (octubre, indicado a mano) se aplica solo a la fuente vinculada
  const r2 = (await s.subir('/api/imports/ejecucion', 'reporte.xlsx', sapDemo({ factor: 0.75 }), { vigencia: '2026', mes: '10' })).json();
  const c2 = (await s.post('/api/imports/' + r2.id + '/confirmar', { vigencia: 2026, mes: 10 })).json();
  assert.ok(c2.aplicado.actualizadas >= 1, 'la fuente vinculada (y las que se vinculan solas) se actualizan');
  f2 = (await s.get('/api/proyectos/' + p.id)).json();
  fu = f2.cadena.productos[0].actividades[0].fuentes[0];
  assert.equal(fu.meses[2026][10].obligaciones, 72000000);
  assert.equal(fu.meses[2026][9].obligaciones, 48000000, 'el corte anterior se conserva');

  // corte sin mes: no deja guardar
  const r3 = (await s.subir('/api/imports/ejecucion', 'reporte.xlsx', sapDemo())).json();
  assert.equal((await s.post('/api/imports/' + r3.id + '/confirmar', {})).statusCode, 400);
  await e.fin();
});

test('ejecución manual por mes con avisos; hacienda registra; secretaría ajena y consulta no', async () => {
  const e = await entorno();
  const { s, p, ficha } = await preparar(e);
  const act = ficha.cadena.productos[1].actividades[0];
  const fu = (await s.post(`/api/proyectos/${p.id}/actividades/${act.id}/fuentes`, { nombre: 'SGP demo' })).json().cadena.productos[1].actividades[0].fuentes[0];
  const g = await s.post(`/api/proyectos/${p.id}/fuentes/${fu.id}/ejecucion`, { vigencia: 2026, meses: { 1: { definitivo: '40000000', obligaciones: '10000000', pagos: '12000000' }, 2: { definitivo: '40000000', obligaciones: '8000000', pagos: '' } } });
  assert.equal(g.statusCode, 200, g.body);
  const out = g.json();
  assert.equal(out.cambios, 2);
  assert.ok(out.avisos.some((a) => /pagos superan/.test(a)));
  assert.ok(out.avisos.some((a) => /acumulado es menor/.test(a)));
  assert.equal((await s.post(`/api/proyectos/${p.id}/fuentes/${fu.id}/ejecucion`, { vigencia: 2026, meses: { 3: { definitivo: '-5' } } })).statusCode, 400);

  const hac = await e.sesion('hacienda@demo.test');
  assert.equal((await hac.post(`/api/proyectos/${p.id}/fuentes/${fu.id}/ejecucion`, { vigencia: 2026, meses: { 3: { definitivo: '40000000' } } })).statusCode, 200);
  assert.equal((await hac.post(`/api/proyectos/${p.id}`, { nombre: 'No' })).statusCode, 403, 'hacienda no edita la ficha');
  const sec = await e.sesion('educacion@demo.test');
  assert.equal((await sec.post(`/api/proyectos/${p.id}/fuentes/${fu.id}/ejecucion`, { vigencia: 2026, meses: { 4: { definitivo: '1' } } })).statusCode, 403);
  assert.equal((await sec.post(`/api/proyectos/${p.id}/productos/${ficha.cadena.productos[0].id}/homologar`, { transcripcion: 'x' })).statusCode, 403);
  const con = await e.sesion('concejo@demo.test');
  assert.equal((await con.post(`/api/proyectos/${p.id}/actividades/${act.id}/fuentes`, { nombre: 'X' })).statusCode, 403);
  assert.ok(e.auditoria('proyecto.ejecucion').length >= 2);
  await e.fin();
});

test('volver a subir el XML conserva homologación, fuentes y meses', async () => {
  const e = await entorno();
  const { s, p, ficha } = await preparar(e);
  const prod = ficha.cadena.productos[0], act = prod.actividades[0];
  await s.post(`/api/proyectos/${p.id}/productos/${prod.id}/homologar`, { transcripcion: 'Transcripción manual' });
  const fu = (await s.post(`/api/proyectos/${p.id}/actividades/${act.id}/fuentes`, { nombre: 'Propios' })).json().cadena.productos[0].actividades[0].fuentes[0];
  await s.post(`/api/proyectos/${p.id}/fuentes/${fu.id}/ejecucion`, { vigencia: 2026, meses: { 1: { definitivo: '100' } } });
  const v = (await s.subir('/api/proyectos/mga/leer', 'ProjectSummary.xml', mgaDemoXml())).json();
  assert.equal((await s.post('/api/proyectos/mga/aplicar', { id: p.id, datos: v.datos, arbol: v.arbol, productos: v.productos })).statusCode, 200);
  const f2 = (await s.get('/api/proyectos/' + p.id)).json();
  assert.equal(f2.cadena.productos[0].id, prod.id);
  assert.equal(f2.cadena.productos[0].homologacion.transcripcion, 'Transcripción manual');
  assert.equal(f2.cadena.productos[0].actividades[0].fuentes[0].meses[2026][1].definitivo, 100);
  await e.fin();
});
