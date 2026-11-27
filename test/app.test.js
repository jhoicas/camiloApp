import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { buildApp } from '../src/server.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed-demo.js';
import { anexoDemo, piipDemo } from '../scripts/demo-files.js';
import { crearTenant } from '../src/servicios.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function multipart(nombre, buf) {
  const b = '----bp' + Math.random().toString(16).slice(2);
  const body = Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\nContent-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\r\n\r\n`),
    buf, Buffer.from(`\r\n--${b}--\r\n`)]);
  return { payload: body, headers: { 'content-type': 'multipart/form-data; boundary=' + b } };
}

async function entorno() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-test-'));
  const app = buildApp({ dbFile: join(dir, 'banco.db'), uploadsDir: join(dir, 'uploads') });
  await app.ready();
  seed(app.db);
  const sesion = async (email, { aceptar = true } = {}) => {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { email, password: DEMO_PASSWORD } });
    assert.equal(r.statusCode, 200, r.body);
    const cookie = r.headers['set-cookie'].split(';')[0];
    const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
    const h = { cookie, 'x-csrf': yo.csrf };
    if (aceptar) await app.inject({ method: 'POST', url: '/api/consentimiento', headers: h });
    return { h, yo, get: (url) => app.inject({ url, headers: { cookie } }),
      post: (url, payload) => app.inject({ method: 'POST', url, headers: h, payload }),
      subir: (tipo, nombre, buf) => { const m = multipart(nombre, buf); return app.inject({ method: 'POST', url: '/api/imports/' + tipo, headers: { ...h, ...m.headers }, payload: m.payload }); } };
  };
  return { app, sesion, fin: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('el núcleo del servidor es copia exacta del bloque CORE del prototipo', () => {
  const html = readFileSync(join(ROOT, 'prototype/banco-proyectos.html'), 'utf8');
  const block = html.slice(html.indexOf('/*CORE-START*/'), html.indexOf('/*CORE-END*/') + '/*CORE-END*/'.length);
  const gen = readFileSync(join(ROOT, 'src/core/core.cjs'), 'utf8');
  assert.ok(gen.includes(createHash('sha256').update(block).digest('hex')), 'Ejecute: npm run sync-core');
});

test('login: credenciales malas se rechazan y quedan en la bitácora', async () => {
  const e = await entorno();
  const r = await e.app.inject({ method: 'POST', url: '/api/login', payload: { email: 'admin@demo.test', password: 'incorrecta-123' } });
  assert.equal(r.statusCode, 401);
  const n = e.app.db.prepare("SELECT COUNT(*) n FROM audit_log WHERE accion = 'login.fallido'").get().n;
  assert.equal(n, 1);
  await e.fin();
});

test('bloqueo tras 5 intentos fallidos', async () => {
  const e = await entorno();
  for (let i = 0; i < 5; i++) await e.app.inject({ method: 'POST', url: '/api/login', payload: { email: 'admin@demo.test', password: 'mala-clave-0000' } });
  const r = await e.app.inject({ method: 'POST', url: '/api/login', payload: { email: 'admin@demo.test', password: DEMO_PASSWORD } });
  assert.equal(r.statusCode, 401);
  assert.match(r.json().error, /bloqueado/);
  await e.fin();
});

test('sin token CSRF no se aceptan escrituras; sin consentimiento no se ven datos', async () => {
  const e = await entorno();
  const s = await e.sesion('planeacion@demo.test', { aceptar: false });
  assert.equal((await s.get('/api/pdm')).json().codigo, 'consentimiento');
  const sinCsrf = await e.app.inject({ method: 'POST', url: '/api/consentimiento', headers: { cookie: s.h.cookie } });
  assert.equal(sinCsrf.statusCode, 403);
  await s.post('/api/consentimiento');
  assert.equal((await s.get('/api/pdm')).statusCode, 200);
  await e.fin();
});

test('importar Anexo 1 y PIIP (dos meses) y ver tableros', async () => {
  const e = await entorno();
  const s = await e.sesion('planeacion@demo.test');
  const a = await s.subir('anexo', 'anexo.xlsx', anexoDemo());
  assert.equal(a.statusCode, 200, a.body);
  assert.equal(a.json().resumen.metas, 24);
  assert.equal((await s.get('/api/pdm')).json().pdm, null, 'pendiente no se publica');
  assert.equal((await s.post('/api/imports/' + a.json().id + '/confirmar')).statusCode, 200);
  const pdm = (await s.get('/api/pdm')).json().pdm;
  assert.equal(pdm.metas.length, 24);
  assert.equal(pdm.lineas.length, 4);
  assert.ok(pdm.ods.length > 0);

  for (const mes of [9, 10]) {
    const p = await s.subir('piip', 'piip.xlsx', piipDemo(mes));
    assert.equal(p.statusCode, 200, p.body);
    assert.deepEqual(p.json().resumen.avisos, []);
    await s.post('/api/imports/' + p.json().id + '/confirmar');
  }
  const piip = (await s.get('/api/piip')).json().piip;
  assert.equal(piip.periodo, '2026-10');
  assert.equal(piip.bpins.length, 8);
  assert.equal(piip.mesAnterior, true);
  assert.ok(piip.bpins.every((b) => typeof b.mes === 'number'));
  await e.fin();
});

test('archivo equivocado da un mensaje claro y no guarda nada', async () => {
  const e = await entorno();
  const s = await e.sesion('planeacion@demo.test');
  const r = await s.subir('piip', 'anexo.xlsx', anexoDemo());
  assert.equal(r.statusCode, 400);
  assert.match(r.json().error, /Faltan columnas/);
  assert.equal(e.app.db.prepare('SELECT COUNT(*) n FROM imports').get().n, 0);
  await e.fin();
});

test('roles: consulta y secretaría no importan; control interno ve la bitácora', async () => {
  const e = await entorno();
  const c = await e.sesion('concejo@demo.test');
  assert.equal((await c.subir('anexo', 'a.xlsx', anexoDemo())).statusCode, 403);
  assert.equal((await c.get('/api/auditoria')).statusCode, 403);
  assert.equal((await c.get('/api/pdm')).statusCode, 200);
  const sec = await e.sesion('educacion@demo.test');
  assert.equal((await sec.subir('piip', 'p.xlsx', piipDemo(10))).statusCode, 403);
  const ci = await e.sesion('control@demo.test');
  assert.equal((await ci.get('/api/auditoria')).statusCode, 200);
  assert.equal((await ci.get('/api/usuarios')).statusCode, 403);
  await e.fin();
});

test('aislamiento: un municipio no ve ni confirma datos de otro', async () => {
  const e = await entorno();
  crearTenant(e.app.db, { codigo_dane: '00001', nombre: 'Otro Municipio Demo', admin_email: 'admin@otro.test', admin_nombre: 'Admin otro', admin_password: DEMO_PASSWORD });
  e.app.db.prepare("UPDATE users SET debe_cambiar = 0 WHERE email = 'admin@otro.test'").run();
  const s = await e.sesion('planeacion@demo.test');
  const a = await s.subir('anexo', 'anexo.xlsx', anexoDemo());
  await s.post('/api/imports/' + a.json().id + '/confirmar');
  const p = await s.subir('piip', 'p.xlsx', piipDemo(10));   // queda pendiente

  const o = await e.sesion('admin@otro.test');
  assert.equal((await o.get('/api/pdm')).json().pdm, null);
  assert.deepEqual((await o.get('/api/imports')).json(), []);
  assert.equal((await o.post('/api/imports/' + p.json().id + '/confirmar')).statusCode, 404);
  assert.ok(!(await o.get('/api/usuarios')).json().usuarios.some((u) => u.email.endsWith('@demo.test')));
  assert.equal((await o.get('/api/auditoria')).json().filter((x) => x.user_email && x.user_email.endsWith('@demo.test')).length, 0);
  await e.fin();
});

test('PIIP de otra entidad genera aviso de código DANE', async () => {
  const e = await entorno();
  crearTenant(e.app.db, { codigo_dane: '00001', nombre: 'Otro Municipio Demo', admin_email: 'admin@otro.test', admin_nombre: 'Admin otro', admin_password: DEMO_PASSWORD });
  e.app.db.prepare("UPDATE users SET debe_cambiar = 0 WHERE email = 'admin@otro.test'").run();
  const o = await e.sesion('admin@otro.test');
  const r = await o.subir('piip', 'p.xlsx', piipDemo(10));
  assert.ok(r.json().resumen.avisos.some((a) => /código DANE/.test(a)));
  await e.fin();
});

test('plataforma crea municipio con administrador y contraseña temporal obligatoria de cambiar', async () => {
  const e = await entorno();
  const p = await e.sesion('plataforma@demo.test');
  const r = await p.post('/api/plataforma/tenants', { codigo_dane: '00002', nombre: 'Municipio Prueba', categoria: '6', plan: 'esencial', admin_nombre: 'Jefe', admin_email: 'jefe@prueba.test' });
  assert.equal(r.statusCode, 201, r.body);
  const tmp = r.json().admin.passwordTemporal;
  const l = await e.app.inject({ method: 'POST', url: '/api/login', payload: { email: 'jefe@prueba.test', password: tmp } });
  const cookie = l.headers['set-cookie'].split(';')[0];
  assert.equal((await e.app.inject({ url: '/api/pdm', headers: { cookie } })).json().codigo, 'debe_cambiar');
  // un usuario de municipio no puede crear municipios
  const m = await e.sesion('admin@demo.test');
  assert.equal((await m.post('/api/plataforma/tenants', { codigo_dane: '00003', nombre: 'X', admin_nombre: 'Y', admin_email: 'y@x.test' })).statusCode, 403);
  await e.fin();
});

test('la bitácora no se puede modificar ni borrar', async () => {
  const e = await entorno();
  await e.sesion('admin@demo.test');
  assert.throws(() => e.app.db.prepare('UPDATE audit_log SET accion = ?').run('x'), /no se puede modificar/);
  assert.throws(() => e.app.db.prepare('DELETE FROM audit_log').run(), /no se puede borrar/);
  await e.fin();
});
