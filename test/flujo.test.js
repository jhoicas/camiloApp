// Flujo completo: formulador registra → viabilizador da visto bueno (idóneo) → matriz de indicadores actualizada,
// contratación y Plan de Acción.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { buildApp } from '../src/server.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed-demo.js';
import { anexoDemo, mgaDemoXml } from '../scripts/demo-files.js';
import { crearTenant } from '../src/servicios.js';

const XLSX = createRequire(import.meta.url)('xlsx');

function multipart(nombre, buf) {
  const b = '----bpf' + Math.random().toString(16).slice(2);
  return { payload: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]),
    headers: { 'content-type': 'multipart/form-data; boundary=' + b } };
}

async function entorno() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-flujo-'));
  const app = buildApp({ dbFile: join(dir, 'banco.db'), uploadsDir: join(dir, 'uploads') });
  await app.ready();
  seed(app.db);
  const sesion = async (email) => {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { email, password: DEMO_PASSWORD } });
    assert.equal(r.statusCode, 200, email + ' ' + r.body);
    const cookie = r.headers['set-cookie'].split(';')[0];
    const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
    const h = { cookie, 'x-csrf': yo.csrf };
    await app.inject({ method: 'POST', url: '/api/consentimiento', headers: h });
    return { yo, get: (url) => app.inject({ url, headers: { cookie } }), post: (url, payload) => app.inject({ method: 'POST', url, headers: h, payload }),
      subir: (url, nombre, buf) => { const m = multipart(nombre, buf); return app.inject({ method: 'POST', url, headers: { ...h, ...m.headers }, payload: m.payload }); } };
  };
  const auditoria = (accion) => app.db.prepare('SELECT * FROM audit_log WHERE accion = ? ORDER BY id').all(accion);
  return { app, sesion, auditoria, fin: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}

// El formulador carga el Anexo, importa la MGA, homologa el producto 1 y registra ejecución de septiembre
async function registrar(e) {
  const fo = await e.sesion('formulador@demo.test');
  const a = (await fo.subir('/api/imports/anexo', 'a.xlsx', anexoDemo())).json();
  assert.equal((await fo.post('/api/imports/' + a.id + '/confirmar')).statusCode, 200);
  const v = (await fo.subir('/api/proyectos/mga/leer', 'ProjectSummary.xml', mgaDemoXml())).json();
  const p = (await fo.post('/api/proyectos/mga/aplicar', { datos: { ...v.datos, dependencia: 'Secretaría de Infraestructura' }, arbol: v.arbol, productos: v.productos })).json();
  const f = (await fo.get('/api/proyectos/' + p.id)).json();
  const prod = f.cadena.productos[0], meta = f.metasPdm[0];
  await fo.post(`/api/proyectos/${p.id}/productos/${prod.id}/homologar`, { metaKey: meta.k });
  const fu = (await fo.post(`/api/proyectos/${p.id}/actividades/${prod.actividades[0].id}/fuentes`, { codigo: 'F-01', nombre: 'Propios' })).json().cadena.productos[0].actividades[0].fuentes[0];
  await fo.post(`/api/proyectos/${p.id}/fuentes/${fu.id}/ejecucion`, { vigencia: 2026, meses: { 9: { definitivo: '200000000', obligaciones: '80000000', pagos: '50000000' } } });
  return { fo, p, prod, meta, fu };
}

test('formulador actualiza cualquier proyecto; no da visto bueno ni viabiliza', async () => {
  const e = await entorno();
  const { fo, p } = await registrar(e);
  assert.equal((await fo.post('/api/proyectos/' + p.id, { objetivo: 'Ajuste manual del formulador' })).statusCode, 200);
  assert.equal((await fo.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'registro', decision: 'idoneo' })).statusCode, 403);
  assert.equal((await fo.post('/api/proyectos/' + p.id + '/estado', { estado: 'Viabilizado' })).statusCode, 403);
  await e.fin();
});

test('viabilizador: registro y mes idóneos; devolver exige observación; cambio posterior reabre; no aprueba lo propio', async () => {
  const e = await entorno();
  const { fo, p, fu } = await registrar(e);
  const vi = await e.sesion('viabilizador@demo.test');
  let f = (await vi.get('/api/proyectos/' + p.id)).json();
  assert.equal(f.vobo.registro.estado, 'pendiente');
  assert.equal(f.vobo.meses[0].estado, 'pendiente');
  assert.equal(f.permisos.editar, false, 'el viabilizador no edita datos');
  assert.equal((await vi.post('/api/proyectos/' + p.id, { nombre: 'X' })).statusCode, 403);

  assert.equal((await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'mes', vigencia: 2026, mes: 9, decision: 'devuelto' })).statusCode, 400);
  let vb = (await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'registro', decision: 'idoneo' })).json();
  assert.equal(vb.registro.estado, 'aprobado');
  vb = (await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'mes', vigencia: 2026, mes: 9, decision: 'idoneo' })).json();
  assert.equal(vb.meses[0].estado, 'aprobado');
  assert.equal((await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'mes', vigencia: 2026, mes: 3, decision: 'idoneo' })).statusCode, 400, 'mes sin datos');
  // el viabilizador puede viabilizar el estado sin reabrir el VoBo
  assert.equal((await vi.post('/api/proyectos/' + p.id + '/estado', { estado: 'Viabilizado' })).statusCode, 200);
  assert.equal((await vi.get('/api/proyectos/' + p.id)).json().vobo.registro.estado, 'aprobado');

  // el formulador corrige el mes → vuelve a pendiente; la ficha también
  await new Promise((r) => setTimeout(r, 5));
  await fo.post(`/api/proyectos/${p.id}/fuentes/${fu.id}/ejecucion`, { vigencia: 2026, meses: { 9: { definitivo: '200000000', obligaciones: '90000000', pagos: '50000000' } } });
  // registrado: los datos ya no se editan (409); lo único que se puede es adicionar una actividad o fuente nueva, que reabre el VoBo
  assert.equal((await fo.post('/api/proyectos/' + p.id, { objetivo: 'Cambio posterior' })).statusCode, 409);
  const act = (await fo.get('/api/proyectos/' + p.id)).json().cadena.productos[0].actividades[0];
  assert.equal((await fo.post(`/api/proyectos/${p.id}/actividades/${act.id}/fuentes`, { codigo: 'F-02', nombre: 'SGP' })).statusCode, 200);
  f = (await vi.get('/api/proyectos/' + p.id)).json();
  assert.equal(f.vobo.meses[0].estado, 'pendiente');
  assert.equal(f.vobo.registro.estado, 'pendiente');
  const band = (await vi.get('/api/vobo/pendientes')).json();
  assert.equal(band.pendientes.length, 1);

  // el administrador (que también da VoBo) no puede aprobar lo que él mismo registró
  const ad = await e.sesion('admin@demo.test');
  assert.equal((await ad.post(`/api/proyectos/${p.id}/actividades/${act.id}/fuentes`, { codigo: 'F-03', nombre: 'Crédito' })).statusCode, 200);
  assert.equal((await ad.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'registro', decision: 'idoneo' })).statusCode, 403);
  assert.ok(e.auditoria('vobo.aprobado').length >= 2);
  await e.fin();
});

test('matriz de indicadores: solo meses idóneos actualizan la meta; Excel del Anexo con los valores', async () => {
  const e = await entorno();
  const { p, meta } = await registrar(e);
  const vi = await e.sesion('viabilizador@demo.test');
  let rs = (await vi.get('/api/matriz/resumen?vigencia=2026')).json();
  assert.equal(rs.metasActualizadas, 0, 'sin idóneo no se actualiza nada');
  assert.equal(rs.pendientes.length, 1);

  await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'mes', vigencia: 2026, mes: 9, decision: 'idoneo' });
  rs = (await vi.get('/api/matriz/resumen?vigencia=2026')).json();
  assert.equal(rs.metasActualizadas, 1);
  assert.equal(rs.pendientes.length, 0);

  const x = await vi.get('/api/informes/matriz-indicadores?vigencia=2026');
  assert.equal(x.statusCode, 200, x.body);
  const wb = XLSX.read(x.rawPayload, { type: 'buffer' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Matriz indicadores'], { header: 1, defval: '' });
  const h = rows[0];
  const fila = rows[parseInt(meta.k.slice(1), 10) + 1];
  assert.equal(fila[h.indexOf('Obligaciones 2026')], 80000000);
  assert.equal(fila[h.indexOf('Pagos 2026')], 50000000);
  assert.equal(fila[h.indexOf('Presupuesto definitivo 2026')], 200000000);
  assert.match(String(fila[h.length - 1]), /Septiembre 2026/);
  assert.ok(wb.SheetNames.includes('Actualización banco'));
  assert.ok(wb.SheetNames.includes('Proyectos'), 'se conservan las demás hojas');
  await e.fin();
});

test('contratación: registrar, editar, NIT reservado para consulta, secretaría ajena no, eliminar solo planeación', async () => {
  const e = await entorno();
  const { fo, p, prod } = await registrar(e);
  const base = { proyectoId: p.id, actividadId: prod.actividades[0].id, numero: 'CD-001-2026', modalidad: 'Mínima cuantía', estado: 'En ejecución', objeto: 'Mejoramiento vía demo', contratista: 'Contratista demo', nit: '900.000.000-1', valor: '150000000', pagado: '30000000', inicio: '2026-03-01', plazo: '6', avance: '20', secop: 'https://community.secop.gov.co/demo' };
  const c = await fo.post('/api/contratos', base);
  assert.equal(c.statusCode, 201, c.body);
  const id = c.json().id;
  assert.equal((await fo.post('/api/contratos', { ...base })).statusCode, 409, 'número repetido');
  assert.equal((await fo.post('/api/contratos', { ...base, numero: 'X2', pagado: '999999999' })).statusCode, 400);
  assert.equal((await fo.post('/api/contratos', { ...base, numero: 'X3', secop: 'http://inseguro' })).statusCode, 400);
  assert.equal((await fo.post('/api/contratos/' + id, { ...base, avance: '45' })).json().avance, 45);
  const con = await e.sesion('concejo@demo.test');
  const lista = (await con.get('/api/contratos')).json().contratos;
  assert.equal(lista[0].nit, 'reservado');
  assert.equal((await con.post('/api/contratos', { ...base, numero: 'X4' })).statusCode, 403);
  const sec = await e.sesion('educacion@demo.test');
  assert.equal((await sec.post('/api/contratos', { ...base, numero: 'X5' })).statusCode, 403, 'proyecto de otra dependencia');
  assert.equal((await fo.post('/api/contratos/' + id + '/eliminar')).statusCode, 403);
  const pl = await e.sesion('planeacion@demo.test');

  // Plan de Acción: 53 columnas, transcripción, requiere contrato y obligado del mes
  const pa = (await pl.get('/api/informes/plan-accion?vigencia=2026')).json();
  assert.equal(pa.columnas.length, 53);
  assert.ok(pa.filas.every((f) => f.length === 53));
  const f0 = pa.filas.find((f) => f[16] === prod.actividades[0].nombre);
  assert.equal(f0[21], 'SI');
  assert.ok(f0[6], 'nombre del producto PDT = transcripción');
  assert.equal(f0[26 + 8 * 2 + 1], 80000000, 'financiero septiembre');
  assert.equal(f0[51], 'F-01 - Propios');

  assert.equal((await pl.post('/api/contratos/' + id + '/eliminar')).statusCode, 200);
  assert.equal(JSON.parse(e.auditoria('contrato.eliminado')[0].detalle_json).copia.numero, 'CD-001-2026');
  await e.fin();
});

test('se puede crear una gobernación (código DANE de 2 dígitos)', async () => {
  const e = await entorno();
  const r = crearTenant(e.app.db, { codigo_dane: '99', nombre: 'Gobernación Demo', admin_email: 'admin@gob.test', admin_nombre: 'Admin gob', admin_password: DEMO_PASSWORD });
  assert.ok(r.tenantId);
  assert.throws(() => crearTenant(e.app.db, { codigo_dane: '123', nombre: 'X', admin_email: 'x@x.test', admin_nombre: 'X', admin_password: DEMO_PASSWORD }), /2 dígitos/);
  await e.fin();
});
