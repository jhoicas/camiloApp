import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed-demo.js';
import { anexoDemo, piipDemo } from '../scripts/demo-files.js';
import { crearTenant } from '../src/servicios.js';

function multipart(nombre, buf) {
  const b = '----bp' + Math.random().toString(16).slice(2);
  return { payload: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]),
    headers: { 'content-type': 'multipart/form-data; boundary=' + b } };
}

async function entorno() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-proy-'));
  const app = buildApp({ dbFile: join(dir, 'banco.db'), uploadsDir: join(dir, 'uploads') });
  await app.ready();
  seed(app.db);
  const sesion = async (email) => {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { email, password: DEMO_PASSWORD } });
    assert.equal(r.statusCode, 200, r.body);
    const cookie = r.headers['set-cookie'].split(';')[0];
    const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
    const h = { cookie, 'x-csrf': yo.csrf };
    await app.inject({ method: 'POST', url: '/api/consentimiento', headers: h });
    return { raw: (o) => app.inject({ ...o, headers: { ...h, ...(o.headers || {}) } }), get: (url) => app.inject({ url, headers: { cookie } }), post: (url, payload) => app.inject({ method: 'POST', url, headers: h, payload }),
      subir: (tipo, buf) => { const m = multipart('x.xlsx', buf); return app.inject({ method: 'POST', url: '/api/imports/' + tipo, headers: { ...h, ...m.headers }, payload: m.payload }); } };
  };
  const auditoria = (accion) => app.db.prepare('SELECT * FROM audit_log WHERE accion = ? ORDER BY id').all(accion);
  return { app, sesion, auditoria, fin: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('planeación registra, edita, construye el árbol, viabiliza y queda todo auditado', async () => {
  const e = await entorno();
  const s = await e.sesion('planeacion@demo.test');
  const c = await s.post('/api/proyectos', { nombre: 'Construcción de placa huella vereda demo', bpin: '2026-0000-0001', dependencia: 'Secretaría de Infraestructura' });
  assert.equal(c.statusCode, 201, c.body);
  const p = c.json();
  assert.equal(p.bpin, '202600000001');
  assert.equal(p.estado, 'En formulación');

  const ed = await s.post('/api/proyectos/' + p.id, { objetivo: 'Mejorar la movilidad rural', costoTotal: '350000000', territorio: 'Rural' });
  assert.equal(ed.statusCode, 200, ed.body);
  assert.equal(ed.json().costoTotal, 350000000);
  const aud = e.auditoria('proyecto.editado').at(-1);
  assert.deepEqual(JSON.parse(aud.detalle_json).cambios.objetivo, ['', 'Mejorar la movilidad rural']);

  assert.equal((await s.post('/api/proyectos/' + p.id + '/arbol', { arbol: { problema: '  ' } })).statusCode, 400);
  const ar = await s.post('/api/proyectos/' + p.id + '/arbol', { arbol: { problema: 'Baja transitabilidad de vías terciarias', descripcion: 'x',
    causas: [{ t: 'Vías sin mantenimiento', ind: ['Falta de recursos', ''] }, { t: '', ind: [] }], efectos: [{ t: 'Altos costos de transporte', ind: [] }] } });
  assert.equal(ar.statusCode, 200, ar.body);
  assert.equal(ar.json().arbol.causas.length, 1);
  assert.deepEqual(ar.json().arbol.causas[0].ind, ['Falta de recursos']);

  const st = await s.post('/api/proyectos/' + p.id + '/estado', { estado: 'Viabilizado' });
  assert.equal(st.json().estado, 'Viabilizado');
  assert.equal(e.auditoria('proyecto.estado').length, 1);
  assert.equal((await s.post('/api/proyectos/' + p.id + '/estado', { estado: 'Inventado' })).statusCode, 400);

  const L = (await s.get('/api/proyectos')).json();
  assert.equal(L.proyectos.length, 1);
  assert.equal(L.proyectos[0].tieneArbol, true);
  await e.fin();
});

test('BPIN repetido y datos inválidos se rechazan', async () => {
  const e = await entorno();
  const s = await e.sesion('planeacion@demo.test');
  await s.post('/api/proyectos', { nombre: 'Uno', bpin: '202600000001' });
  assert.equal((await s.post('/api/proyectos', { nombre: 'Dos', bpin: '202600000001' })).statusCode, 409);
  assert.equal((await s.post('/api/proyectos', { nombre: '' })).statusCode, 400);
  assert.equal((await s.post('/api/proyectos', { nombre: 'X', bpin: '123' })).statusCode, 400);
  assert.equal((await s.post('/api/proyectos', { nombre: 'X', territorio: 'Marte' })).statusCode, 400);
  await e.fin();
});

test('secretaría: registra a nombre de su dependencia, no toca otras, no viabiliza ni elimina', async () => {
  const e = await entorno();
  const sec = await e.sesion('educacion@demo.test');
  const c = await sec.post('/api/proyectos', { nombre: 'Dotación de sedes educativas demo', dependencia: 'Secretaría de Hacienda' });
  assert.equal(c.statusCode, 201, c.body);
  const mio = c.json();
  assert.equal(mio.dependencia, 'Secretaría de Educación', 'se fuerza su propia dependencia');
  assert.equal((await sec.post('/api/proyectos/' + mio.id, { objetivo: 'ok', dependencia: 'Otra' })).json().dependencia, 'Secretaría de Educación');
  assert.equal((await sec.post('/api/proyectos/' + mio.id + '/estado', { estado: 'Registrado' })).statusCode, 200);
  assert.equal((await sec.post('/api/proyectos/' + mio.id + '/estado', { estado: 'Viabilizado' })).statusCode, 403);
  assert.equal((await sec.post('/api/proyectos/' + mio.id + '/eliminar')).statusCode, 403);

  const pl = await e.sesion('planeacion@demo.test');
  const otro = (await pl.post('/api/proyectos', { nombre: 'Proyecto de salud demo', dependencia: 'Secretaría de Salud' })).json();
  assert.equal((await sec.get('/api/proyectos/' + otro.id)).statusCode, 200, 'puede consultar');
  assert.equal((await sec.get('/api/proyectos/' + otro.id)).json().permisos.editar, false);
  assert.equal((await sec.post('/api/proyectos/' + otro.id, { nombre: 'Hackeado' })).statusCode, 403);
  assert.equal((await sec.post('/api/proyectos/' + otro.id + '/arbol', { arbol: { problema: 'x' } })).statusCode, 403);

  // planeación sí puede viabilizar el de la secretaría y luego la secretaría ya no lo cambia
  await pl.post('/api/proyectos/' + mio.id + '/estado', { estado: 'Viabilizado' });
  assert.equal((await sec.post('/api/proyectos/' + mio.id + '/estado', { estado: 'En formulación' })).statusCode, 403);
  await e.fin();
});

test('consulta, control interno y hacienda solo leen proyectos', async () => {
  const e = await entorno();
  const pl = await e.sesion('planeacion@demo.test');
  const p = (await pl.post('/api/proyectos', { nombre: 'Proyecto demo' })).json();
  for (const u of ['concejo@demo.test', 'control@demo.test', 'hacienda@demo.test']) {
    const s = await e.sesion(u);
    assert.equal((await s.get('/api/proyectos/' + p.id)).statusCode, 200, u);
    assert.equal((await s.post('/api/proyectos', { nombre: 'Intento' })).statusCode, 403, u);
    assert.equal((await s.post('/api/proyectos/' + p.id, { nombre: 'Intento' })).statusCode, 403, u);
  }
  await e.fin();
});

test('ficha vincula metas del Anexo 1 y seguimiento PIIP por BPIN; pendientes del Anexo', async () => {
  const e = await entorno();
  const s = await e.sesion('planeacion@demo.test');
  const a = (await s.subir('anexo', anexoDemo())).json(); await s.post('/api/imports/' + a.id + '/confirmar');
  const p = (await s.subir('piip', piipDemo(10))).json(); await s.post('/api/imports/' + p.id + '/confirmar');
  let L = (await s.get('/api/proyectos')).json();
  assert.equal(L.pendientes.length, 8);
  const x = L.pendientes[0];
  const c = (await s.post('/api/proyectos', { nombre: x.nombre, bpin: x.bpin, origen: 'Anexo 1' })).json();
  assert.equal(c.origen, 'Anexo 1');
  L = (await s.get('/api/proyectos')).json();
  assert.equal(L.pendientes.length, 7);
  const f = (await s.get('/api/proyectos/' + c.id)).json();
  assert.ok(f.metas.length > 0, 'metas vinculadas por BPIN');
  assert.ok(f.piip && f.piip.acts.length === 3, 'seguimiento PIIP');
  assert.ok(f.banco && f.banco.pd > 0);
  await e.fin();
});

test('aislamiento: otro municipio no ve ni edita proyectos ajenos', async () => {
  const e = await entorno();
  crearTenant(e.app.db, { codigo_dane: '00001', nombre: 'Otro Municipio Demo', admin_email: 'admin@otro.test', admin_nombre: 'Admin otro', admin_password: DEMO_PASSWORD });
  e.app.db.prepare("UPDATE users SET debe_cambiar = 0 WHERE email = 'admin@otro.test'").run();
  const s = await e.sesion('planeacion@demo.test');
  const p = (await s.post('/api/proyectos', { nombre: 'Proyecto demo', bpin: '202600000009' })).json();
  const o = await e.sesion('admin@otro.test');
  assert.deepEqual((await o.get('/api/proyectos')).json().proyectos, []);
  assert.equal((await o.get('/api/proyectos/' + p.id)).statusCode, 404);
  assert.equal((await o.post('/api/proyectos/' + p.id, { nombre: 'X' })).statusCode, 404);
  assert.equal((await o.post('/api/proyectos/' + p.id + '/eliminar')).statusCode, 404);
  // el mismo BPIN puede existir en otro municipio
  assert.equal((await o.post('/api/proyectos', { nombre: 'Suyo', bpin: '202600000009' })).statusCode, 201);
  await e.fin();
});

test('eliminar deja copia completa en la bitácora', async () => {
  const e = await entorno();
  const s = await e.sesion('planeacion@demo.test');
  const p = (await s.post('/api/proyectos', { nombre: 'Para borrar' })).json();
  await s.post('/api/proyectos/' + p.id + '/arbol', { arbol: { problema: 'Problema demo' } });
  assert.equal((await s.post('/api/proyectos/' + p.id + '/eliminar')).statusCode, 200);
  assert.equal((await s.get('/api/proyectos/' + p.id)).statusCode, 404);
  const copia = JSON.parse(e.auditoria('proyecto.eliminado')[0].detalle_json).copia;
  assert.equal(copia.arbol.problema, 'Problema demo');
  await e.fin();
});

// ---- Importar ficha desde el XML de la MGA ----
import { mgaDemoXml } from '../scripts/demo-files.js';
import { leerMgaXml } from '../src/mga.js';

function subirXml(app, s, buf, nombre = 'ProjectSummary.xml') {
  const b = '----bpx' + Math.random().toString(16).slice(2);
  const payload = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\nContent-Type: text/xml\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]);
  return s.raw({ method: 'POST', url: '/api/proyectos/mga/leer', payload, headers: { 'content-type': 'multipart/form-data; boundary=' + b } });
}

test('lector MGA: ficha, árbol con indirectos, productos y sin identificadores de personas', () => {
  const r = leerMgaXml(mgaDemoXml());
  assert.equal(r.datos.bpin, '202699990009');
  assert.equal(r.datos.sector, 'Transporte');
  assert.equal(r.datos.territorio, 'Rural');
  assert.equal(r.datos.costoTotal, 240000000);
  assert.equal(r.info.estadoMga, 'Viable');
  assert.equal(r.arbol.causas.length, 2);
  assert.deepEqual(r.arbol.causas[0].ind, ['Recursos limitados para maquinaria']);
  assert.deepEqual(r.arbol.efectos[0].ind, ['Pérdida de cosechas']);
  assert.match(r.arbol.descripcion, /ficticia & de ejemplo/);
  assert.equal(r.productos.length, 2);
  assert.ok(!JSON.stringify(r).includes('itcert'), 'no se leen formuladores');
  assert.throws(() => leerMgaXml(Buffer.from('<?xml version="1.0"?><!DOCTYPE x [<!ENTITY a "b">]><Project/>')), /DOCTYPE/);
  assert.throws(() => leerMgaXml(Buffer.from('<Otro><A>1</A></Otro>')), /ProjectSummary/);
});

test('importar XML MGA: vista previa, crear ficha y luego actualizarla; auditado', async () => {
  const e = await entorno();
  const s = await e.sesion('planeacion@demo.test');
  const v = await subirXml(e.app, s, mgaDemoXml());
  assert.equal(v.statusCode, 200, v.body);
  const prev = v.json();
  assert.equal(prev.existente, null);
  assert.ok(prev.avisos.some((a) => /Viable/.test(a)));
  assert.equal(e.app.db.prepare('SELECT COUNT(*) n FROM proyectos').get().n, 0, 'leer no guarda');

  const c = await s.post('/api/proyectos/mga/aplicar', { datos: prev.datos, arbol: prev.arbol, productos: prev.productos });
  assert.equal(c.statusCode, 201, c.body);
  const p = c.json();
  assert.equal(p.origen, 'MGA (XML)');
  p.productos = (await s.get('/api/proyectos/' + p.id)).json().cadena.productos;
  assert.equal(p.arbol.causas.length, 2);
  assert.equal(p.productos.length, 2);
  assert.equal(p.costoTotal, 240000000);

  const v2 = (await subirXml(e.app, s, mgaDemoXml())).json();
  assert.equal(v2.existente.id, p.id);
  const u = await s.post('/api/proyectos/mga/aplicar', { id: p.id, datos: { ...v2.datos, objetivo: 'Objetivo ajustado' }, arbol: v2.arbol, productos: v2.productos });
  assert.equal(u.statusCode, 200, u.body);
  assert.equal(u.json().objetivo, 'Objetivo ajustado');
  assert.ok(e.auditoria('proyecto.mga_leido').length === 2);
  await e.fin();
});

test('importar XML MGA: aviso de otra entidad; consulta no puede; secretaría crea en su dependencia', async () => {
  const e = await entorno();
  const sec = await e.sesion('educacion@demo.test');
  const prev = (await subirXml(e.app, sec, mgaDemoXml({ dane: '76318' }))).json();
  assert.ok(prev.avisos.some((a) => /código DANE/.test(a)));
  const c = (await sec.post('/api/proyectos/mga/aplicar', { datos: prev.datos, arbol: prev.arbol, productos: prev.productos })).json();
  assert.equal(c.dependencia, 'Secretaría de Educación');
  const con = await e.sesion('concejo@demo.test');
  assert.equal((await subirXml(e.app, con, mgaDemoXml())).statusCode, 403);
  assert.equal((await subirXml(e.app, sec, Buffer.from('no xml'), 'x.txt')).statusCode, 400);
  await e.fin();
});
