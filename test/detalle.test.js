// Presupuesto detallado del proyecto (FO-M1-P1-24): actividad × fuente con valor definitivo y CCPET
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed-demo.js';
import { mgaDemoXml, presupuestoDetalladoDemo } from '../scripts/demo-files.js';
import { partirFuente, corteDesdeFecha } from '../src/presupuesto.js';

function multipart(nombre, buf) {
  const b = '----bpd' + Math.random().toString(16).slice(2);
  return { payload: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]),
    headers: { 'content-type': 'multipart/form-data; boundary=' + b } };
}
async function entorno() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-det-'));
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

test('partir fuente y fecha de corte', () => {
  assert.deepEqual(partirFuente('1.2.3.2.29.05.01 Destinacion preferente monop'), { codigo: '1.2.3.2.29.05.01', nombre: 'Destinacion preferente monop' });
  assert.deepEqual(partirFuente('1.2.3.1.06.01Impuesto de Registro 20%'), { codigo: '1.2.3.1.06.01', nombre: 'Impuesto de Registro 20%' });
  assert.deepEqual(partirFuente('Por asignar'), { codigo: '', nombre: 'Por asignar' });
  assert.deepEqual(corteDesdeFecha('PRESUPUESTO BUSQUEDA 2026 18-11-2026.xlsx'), { vigencia: 2026, mes: 11 });
});

test('presupuesto detallado: crea un registro por actividad × fuente con definitivo y CCPET; repetir actualiza sin duplicar', async () => {
  const e = await entorno();
  const fo = await e.sesion('formulador@demo.test');

  // sin la ficha en el banco: aviso y no deja guardar
  const r0 = (await fo.subir('/api/imports/presupuesto', 'ppto 18-11-2026.xlsx', presupuestoDetalladoDemo())).json();
  assert.ok(r0.resumen.avisos.some((a) => /no está en el banco/.test(a)));
  assert.equal((await fo.post('/api/imports/' + r0.id + '/confirmar', {})).statusCode, 400);

  const v = (await fo.subir('/api/proyectos/mga/leer', 'x.xml', mgaDemoXml())).json();
  const p = (await fo.post('/api/proyectos/mga/aplicar', { datos: v.datos, arbol: v.arbol, productos: v.productos })).json();

  const r = (await fo.subir('/api/imports/presupuesto', 'ppto 18-11-2026.xlsx', presupuestoDetalladoDemo())).json();
  const s = r.resumen;
  assert.equal(s.formato, 'detalle');
  assert.deepEqual(s.corte, { vigencia: 2026, mes: 11 });
  assert.equal(s.meta.bpin, '202699990009');
  assert.equal(s.emparejadas, 3);
  assert.equal(s.sinPareja.length, 2, 'la actividad que no está en la MGA y la de «Por asignar»');
  assert.equal(s.porGestionar, 40000000);
  const c = (await fo.post('/api/imports/' + r.id + '/confirmar', {})).json();
  // La actividad que no estaba en la MGA ahora se crea en su producto con la vigencia del presupuesto (la de «Por asignar» sin valor no)
  assert.equal(c.aplicado.registros, 5, 'actividad 1 con dos fuentes + actividad 2 + drenaje + actividad nueva');
  assert.equal(c.aplicado.creadas, 5);
  assert.deepEqual(c.actividadesCreadas, { actividades: 1, productos: 0, vigencia: 2026 });

  let f = (await fo.get('/api/proyectos/' + p.id)).json();
  const a1 = f.cadena.productos[0].actividades[0];
  assert.equal(a1.fuentes.length, 2, 'la actividad queda repetida por fuente');
  const icld = a1.fuentes.find((x) => x.codigo === '1.2.1.0.00');
  assert.equal(icld.definitivo, 100000000, 'el definitivo es del proyecto (registro actividad × fuente)');
  assert.match(icld.elemento, /^PI-\d{4}-\d{4}\/1\/1\/01\/0[12]$/, 'código de elemento sobre el PI propio del banco');
  assert.match(f.proyecto.codigoBanco, /^PI-\d{4}-\d{4}$/, 'cada proyecto tiene su PI del banco');
  assert.equal(f.proyecto.codigoPi, 'PD-0001', 'el PI externo (SAP) queda como referencia');
  assert.equal(icld.meses[2026], undefined, 'el presupuesto no crea seguimiento mensual');
  assert.equal(icld.ccpet.codigo, '2.3.2.02.02.005');
  assert.equal(icld.cantidad, 20);
  const reg = a1.fuentes.find((x) => x.codigo === '1.2.3.1.06.01');
  assert.equal(reg.ccpet.codigo, '2.3.2.02.02.005', 'la fila de fuente adicional hereda la cuenta CCPET');
  assert.equal(f.vobo.registro.estado, 'pendiente', 'el definitivo es del registro del proyecto: queda pendiente el VoBo del registro');

  // compromisos/obligaciones registrados se conservan al recargar; el definitivo se actualiza
  await fo.post(`/api/proyectos/${p.id}/fuentes/${icld.id}/ejecucion`, { vigencia: 2026, meses: { 11: { definitivo: '100000000', compromisos: '60000000', obligaciones: '40000000', pagos: '20000000' } } });
  const r2 = (await fo.subir('/api/imports/presupuesto', 'ppto 18-11-2026.xlsx', presupuestoDetalladoDemo({ valor1: 120000000 }))).json();
  const c2 = (await fo.post('/api/imports/' + r2.id + '/confirmar', {})).json();
  assert.equal(c2.aplicado.creadas, 0);
  f = (await fo.get('/api/proyectos/' + p.id)).json();
  const fu11 = f.cadena.productos[0].actividades[0].fuentes.find((x) => x.codigo === '1.2.1.0.00');
  assert.equal(fu11.definitivo, 120000000, 'el definitivo del proyecto se actualiza');
  assert.equal(fu11.meses[2026][11].obligaciones, 40000000, 'el seguimiento se conserva');
  assert.equal(fu11.elemento, icld.elemento, 'el código de elemento es permanente');
  assert.equal(f.cadena.productos[0].actividades[0].fuentes.length, 2, 'no duplica');

  // Plan de Acción: CCPET, unidad y cantidad por registro
  const pa = (await fo.get('/api/informes/plan-accion?vigencia=2026')).json();
  const fila = pa.filas.find((x) => x[51].startsWith('1.2.1.0.00') && x[16] === a1.nombre);
  assert.equal(fila[22], '2.3.2.02.02.005');
  assert.equal(fila[18], 20);
  assert.equal(fila[19], 'Kilómetros');
  await e.fin();
});

test('sin XML de la MGA: crea la ficha desde el presupuesto detallado y carga los registros', async () => {
  const e = await entorno();
  const fo = await e.sesion('formulador@demo.test');
  const r = (await fo.subir('/api/imports/presupuesto', 'ppto 18-11-2026.xlsx', presupuestoDetalladoDemo({ bpin: '202699990077' }))).json();
  assert.equal(r.resumen.puedeCrearFicha, true);
  assert.equal((await fo.post('/api/imports/' + r.id + '/confirmar', {})).statusCode, 400, 'sin pedir crear la ficha no guarda');
  const c = (await fo.post('/api/imports/' + r.id + '/confirmar', { crearFicha: true })).json();
  assert.ok(c.fichaCreada);
  assert.equal(c.aplicado.registros, 5, 'todas las actividades con valor quedan cargadas');
  const f = (await fo.get('/api/proyectos/' + c.fichaCreada)).json();
  assert.equal(f.proyecto.bpin, '202699990077');
  assert.equal(f.proyecto.origen, 'Presupuesto detallado');
  assert.equal(f.cadena.productos.length, 2);
  assert.equal(f.cadena.productos[0].objetivoEspecifico, 'Mejorar vías (demo)');
  assert.equal(f.cadena.productos[0].actividades[0].fuentes.length, 2);
  // un segundo archivo del mismo BPIN ya no crea otra ficha
  const r2 = (await fo.subir('/api/imports/presupuesto', 'ppto 18-11-2026.xlsx', presupuestoDetalladoDemo({ bpin: '202699990077' }))).json();
  assert.ok(!r2.resumen.puedeCrearFicha);
  assert.equal((await fo.post('/api/imports/' + r2.id + '/confirmar', {})).json().aplicado.creadas, 0);
  await e.fin();
});

// ---- Ejecución por proyecto × fuente: prorrateo por definitivo ----
import { createRequire } from 'node:module';
const XLSX = createRequire(import.meta.url)('xlsx');
import { repartir } from '../src/cadena.js';
function anexoFuentesDemo(bpin) {
  const rows = [['BPIN', 'Proyecto', 'Nombre corto', 'Código fondo', 'Máscara fondo', 'Fuente', 'Presupuesto', 'Compromisos', 'Obligaciones', 'Pagos', 'Obligaciones por pagar'],
    [bpin, 'PD-0001', 'DEMO', '121000', '1.2.1.0.00', 'Ingresos corrientes de libre destinación', 150000000, 90000000, 60000000, 30000000, 30000000],
    [bpin, 'PD-0001', 'DEMO', '123106', '1.2.3.1.06.01', 'Impuesto de Registro 20%', 80000000, 40000000, 20000000, 10000000, 10000000],
    [bpin, 'PD-0001', 'DEMO', '999', '9.9.9', 'Fuente que no está en el banco', 1000, 0, 0, 0, 0]];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['BPIN', 'Proyecto', 'Presupuesto', 'Compromisos', 'Obligaciones', 'Pagos'], [bpin, 'PD-0001', 1, 1, 1, 1]]), 'Proyecto Z080 vs PIIP');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Proyecto x Fuente');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

test('proyecto × fuente: prorratea compromisos, obligaciones y pagos por el definitivo de cada actividad; suma exacta', async () => {
  const e = await entorno();
  const fo = await e.sesion('formulador@demo.test');
  const r = (await fo.subir('/api/imports/presupuesto', 'ppto 18-11-2026.xlsx', presupuestoDetalladoDemo({ bpin: '202699990088' }))).json();
  const c = (await fo.post('/api/imports/' + r.id + '/confirmar', { crearFicha: true })).json();
  const pid = c.fichaCreada;

  const x = (await fo.subir('/api/imports/ejecucion', 'Anexo_Z080_vs_PIIP_Demo_Oct2026.xlsx', anexoFuentesDemo('202699990088'))).json();
  assert.equal(x.resumen.formato, 'fuente');
  assert.ok(x.resumen.avisos.some((a) => /prorrateo/.test(a)));
  // 1.2.1.0.00 está en tres actividades (100 M, 50 M y 5 M); 1.2.3.1.06.01 en una (80 M)
  assert.equal(x.resumen.fuentesVinculadas, 4);
  const k = (await fo.post('/api/imports/' + x.id + '/confirmar', { vigencia: 2026, mes: 11 })).json();
  assert.equal(k.aplicado.formato, 'fuente');
  assert.equal(k.aplicado.registros, 4);
  assert.equal(k.aplicado.sinRegistros.length, 1);

  const f = (await fo.get('/api/proyectos/' + pid)).json();
  const todas = f.cadena.productos.flatMap((p) => p.actividades.flatMap((a) => a.fuentes));
  const icldF = todas.filter((x) => x.codigo === '1.2.1.0.00');
  const icld = icldF.map((x) => ({ ...x.meses[2026][11], definitivo: x.definitivo }));
  assert.equal(icld.length, 3);
  assert.deepEqual(icld.map((m) => m.definitivo).sort((a, b) => b - a), [100000000, 50000000, 5000000], 'el definitivo de cada actividad (proyecto) se conserva');
  assert.ok(icldF.every((x) => x.meses[2026][11].definitivo == null), 'el prorrateo no escribe definitivo en el seguimiento');
  assert.equal(icld.reduce((s, m) => s + m.compromisos, 0), 90000000, 'la suma da exacto el total de la fuente');
  const mayor = icld.find((m) => m.definitivo === 100000000);
  assert.equal(mayor.compromisos, repartir(90000000, [100, 50, 5])[0]);
  assert.equal(icld.reduce((s, m) => s + m.obligaciones, 0), 60000000);
  assert.equal(icld.reduce((s, m) => Math.round((s + m.pagos) * 100) / 100, 0), 30000000);
  assert.match(mayor.origen, /^prorrateo:/);
  const reg = todas.find((x) => x.codigo === '1.2.3.1.06.01').meses[2026][11];
  assert.equal(reg.compromisos, 40000000);
  assert.equal(f.vobo.meses[0].estado, 'pendiente');

  // corte futuro en el nombre: pide confirmar mes y vigencia
  const y = (await fo.subir('/api/imports/ejecucion', 'Anexo_Oct2099.xlsx', anexoFuentesDemo('202699990088'))).json();
  assert.ok(y.resumen.corteFuturo);
  assert.equal((await fo.post('/api/imports/' + y.id + '/confirmar', {})).statusCode, 400);
  await e.fin();
});

test('XML de la MGA después del presupuesto: no duplica actividades aunque cambie la redacción; respeta el producto de la MGA', async () => {
  const e = await entorno();
  const fo = await e.sesion('formulador@demo.test');
  const r = (await fo.subir('/api/imports/presupuesto', 'ppto 18-11-2026.xlsx', presupuestoDetalladoDemo({ bpin: '202699990099' }))).json();
  const c = (await fo.post('/api/imports/' + r.id + '/confirmar', { crearFicha: true })).json();
  const antes = (await fo.get('/api/proyectos/' + c.fichaCreada)).json();
  const elementos = antes.cadena.productos.flatMap((p) => p.actividades.flatMap((a) => a.fuentes.map((f) => f.elemento))).sort();
  // la MGA redacta distinto la actividad 1 y ubica la actividad del drenaje en el producto 1
  let xml = mgaDemoXml({ bpin: '202699990099' }).toString('utf8')
    .replace('Vía terciaria mejorada: actividad 1 (demo)', 'Vía terciaria mejorada: actividad 1 del territorio rural (demo)');
  const v = (await fo.subir('/api/proyectos/mga/leer', 'x.xml', Buffer.from(xml))).json();
  assert.equal((await fo.post('/api/proyectos/mga/aplicar', { id: c.fichaCreada, datos: v.datos, arbol: v.arbol, productos: v.productos })).statusCode, 200);
  const f = (await fo.get('/api/proyectos/' + c.fichaCreada)).json();
  const a1 = f.cadena.productos[0].actividades.find((a) => /actividad 1 del territorio/.test(a.nombre));
  assert.ok(a1, 'queda el nombre de la MGA');
  assert.equal(a1.fuentes.length, 2, 'con las fuentes que traía del presupuesto');
  assert.equal(f.cadena.productos[0].actividades.filter((a) => /actividad 1/.test(a.nombre)).length, 1, 'sin duplicado');
  const despues = f.cadena.productos.flatMap((p) => p.actividades.flatMap((a) => a.fuentes.map((x) => x.elemento))).sort();
  assert.deepEqual(despues, elementos, 'los códigos de elemento se conservan');
  await e.fin();
});

test('PI del banco: consecutivo por municipio al crear (manual, XML de la MGA, presupuesto); no se reutiliza', async () => {
  const e = await entorno();
  const pl = await e.sesion('planeacion@demo.test');
  const anio = new Date().getFullYear();
  const p1 = (await pl.post('/api/proyectos', { nombre: 'Proyecto manual demo' })).json();
  const v = (await pl.subir('/api/proyectos/mga/leer', 'x.xml', mgaDemoXml({ bpin: '202699990111' }))).json();
  const p2 = (await pl.post('/api/proyectos/mga/aplicar', { datos: v.datos, arbol: v.arbol, productos: v.productos })).json();
  const r = (await pl.subir('/api/imports/presupuesto', 'ppto 18-11-2026.xlsx', presupuestoDetalladoDemo({ bpin: '202699990222' }))).json();
  const c = (await pl.post('/api/imports/' + r.id + '/confirmar', { crearFicha: true })).json();
  const p3 = (await pl.get('/api/proyectos/' + c.fichaCreada)).json().proyecto;
  assert.deepEqual([p1.codigoBanco, p2.codigoBanco, p3.codigoBanco], [1, 2, 3].map((n) => 'PI-' + anio + '-000' + n));
  // el XML de la MGA trae el código del proyecto en el banco
  assert.equal(p2.origen, 'MGA (XML)');
  // eliminar no libera el número
  assert.equal((await pl.post('/api/proyectos/' + p3.id + '/eliminar')).statusCode, 200);
  const p4 = (await pl.post('/api/proyectos', { nombre: 'Otro proyecto demo' })).json();
  assert.equal(p4.codigoBanco, 'PI-' + anio + '-0004');
  // otro municipio empieza su propio consecutivo
  const { crearTenant } = await import('../src/servicios.js');
  crearTenant(e.app.db, { codigo_dane: '00002', nombre: 'Otro Municipio Demo', admin_email: 'admin@otro2.test', admin_nombre: 'Admin', admin_password: DEMO_PASSWORD });
  e.app.db.prepare("UPDATE users SET debe_cambiar = 0 WHERE email = 'admin@otro2.test'").run();
  const o = await e.sesion('admin@otro2.test');
  assert.equal((await o.post('/api/proyectos', { nombre: 'Proyecto del otro municipio' })).json().codigoBanco, 'PI-' + anio + '-0001');
  await e.fin();
});
