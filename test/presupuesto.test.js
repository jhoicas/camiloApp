// Ejecución presupuestal por producto (formato del municipio con cruce SPI) y compromisos por actividad × fuente
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed-demo.js';
import { anexoDemo, mgaDemoXml, cruceProductoDemo, sapDemo } from '../scripts/demo-files.js';
import { corteDesdeNombre } from '../src/ejecucion.js';

function multipart(nombre, buf) {
  const b = '----bpp' + Math.random().toString(16).slice(2);
  return { payload: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]),
    headers: { 'content-type': 'multipart/form-data; boundary=' + b } };
}
async function entorno() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-ppto-'));
  const app = buildApp({ dbFile: join(dir, 'banco.db'), uploadsDir: join(dir, 'uploads') });
  await app.ready();
  seed(app.db);
  const sesion = async (email) => {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { email, password: DEMO_PASSWORD } });
    const cookie = r.headers['set-cookie'].split(';')[0];
    const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
    const h = { cookie, 'x-csrf': yo.csrf };
    await app.inject({ method: 'POST', url: '/api/consentimiento', headers: h });
    return { get: (url) => app.inject({ url, headers: { cookie } }), post: (url, payload) => app.inject({ method: 'POST', url, headers: h, payload }),
      subir: (url, nombre, buf) => { const m = multipart(nombre, buf); return app.inject({ method: 'POST', url, headers: { ...h, ...m.headers }, payload: m.payload }); } };
  };
  return { app, sesion, fin: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('corte con mes abreviado en el nombre', () => {
  assert.deepEqual(corteDesdeNombre('Cruce_Presupuesto_vs_SPI_Guacari_Oct2026.xlsx'), { vigencia: 2026, mes: 10 });
  assert.deepEqual(corteDesdeNombre('ejecucion-sep-2025.xlsx'), { vigencia: 2025, mes: 9 });
});

test('formato por producto: llena cada producto por BPIN + código, pasa por VoBo y actualiza la matriz con compromisos', async () => {
  const e = await entorno();
  const fo = await e.sesion('formulador@demo.test');
  const a = (await fo.subir('/api/imports/anexo', 'a.xlsx', anexoDemo())).json(); await fo.post('/api/imports/' + a.id + '/confirmar');
  const v = (await fo.subir('/api/proyectos/mga/leer', 'x.xml', mgaDemoXml())).json();
  assert.equal(v.productos[0].codigoCatalogo, '2402114');
  const p = (await fo.post('/api/proyectos/mga/aplicar', { datos: v.datos, arbol: v.arbol, productos: v.productos })).json();
  let f = (await fo.get('/api/proyectos/' + p.id)).json();
  await fo.post(`/api/proyectos/${p.id}/productos/${f.cadena.productos[0].id}/homologar`, { metaKey: f.metasPdm[0].k });

  const r = (await fo.subir('/api/imports/ejecucion', 'Cruce_Presupuesto_vs_SPI_Demo_Oct2026.xlsx', cruceProductoDemo())).json();
  assert.equal(r.resumen.formato, 'producto');
  assert.deepEqual(r.resumen.corte, { vigencia: 2026, mes: 10 });
  assert.equal(r.resumen.fuentesVinculadas, 2, 'dos productos del banco cruzan');
  const c = (await fo.post('/api/imports/' + r.id + '/confirmar', {})).json();
  assert.equal(c.aplicado.actualizadas, 2);

  f = (await fo.get('/api/proyectos/' + p.id)).json();
  const ej = f.cadena.productos[0].ejecucion[2026][10];
  assert.equal(ej.definitivo, 180000000);
  assert.equal(ej.compromisos, 108000000);
  assert.equal(ej.spiVigente, 180000000);
  assert.equal(ej.avanceFisico, 8);
  assert.match(ej.fuentes, /SGP/);
  assert.equal(f.vobo.meses[0].estado, 'pendiente');
  assert.match(f.vobo.meses[0].origen, /por producto/);

  const vi = await e.sesion('viabilizador@demo.test');
  assert.equal((await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'mes', vigencia: 2026, mes: 10, decision: 'idoneo' })).statusCode, 200);
  const rs = (await vi.get('/api/matriz/resumen?vigencia=2026')).json();
  assert.equal(rs.metasActualizadas, 1);
  await e.fin();
});

test('compromisos por actividad × fuente: misma actividad con dos fuentes = dos registros; Z080 trae RPC como compromisos', async () => {
  const e = await entorno();
  const fo = await e.sesion('formulador@demo.test');
  const v = (await fo.subir('/api/proyectos/mga/leer', 'x.xml', mgaDemoXml())).json();
  const p = (await fo.post('/api/proyectos/mga/aplicar', { datos: v.datos, arbol: v.arbol, productos: v.productos })).json();
  let f = (await fo.get('/api/proyectos/' + p.id)).json();
  const act = f.cadena.productos[0].actividades[0];
  await fo.post(`/api/proyectos/${p.id}/actividades/${act.id}/fuentes`, { codigo: 'F-01', nombre: 'Propios' });
  const out = (await fo.post(`/api/proyectos/${p.id}/actividades/${act.id}/fuentes`, { codigo: 'F-02', nombre: 'SGP' })).json();
  const fs2 = out.cadena.productos[0].actividades[0].fuentes;
  assert.equal(fs2.length, 2, 'la actividad queda repetida por fuente');
  const g = (await fo.post(`/api/proyectos/${p.id}/fuentes/${fs2[0].id}/ejecucion`, { vigencia: 2026, meses: { 5: { definitivo: '100', compromisos: '120', obligaciones: '90', pagos: '50' } } })).json();
  assert.ok(g.avisos.some((x) => /compromisos superan/.test(x)));
  f = (await fo.get('/api/proyectos/' + p.id)).json();
  assert.equal(f.cadena.productos[0].actividades[0].fuentes[0].meses[2026][5].compromisos, 120);

  // Z080: RPC Ejecutado → compromisos al vincular por PEP
  const r = (await fo.subir('/api/imports/ejecucion', 'Z080 a Septiembre 2026.xlsx', sapDemo({ factor: 0.5 }))).json();
  assert.equal(r.resumen.columnas.compromisos, 'RPC Ejecutado');
  await fo.post('/api/imports/' + r.id + '/confirmar', {});
  const o2 = (await fo.post(`/api/proyectos/${p.id}/fuentes/${fs2[1].id}`, { codigo: 'F-01', nombre: 'Propios SAP', pep: 'PD-0001/1/1/01/01' })).json();
  const m9 = o2.cadena.productos[0].actividades[0].fuentes[1].meses[2026][9];
  assert.equal(m9.compromisos, 60000000);
  await e.fin();
});
