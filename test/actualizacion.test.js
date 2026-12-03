// Módulo «Actualizar proyectos»: objetivo general → objetivos específicos → productos (metas) → actividades × fuente
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../src/server.js';
import { seed, DEMO_PASSWORD } from '../scripts/seed-demo.js';
import { mgaDemoXml } from '../scripts/demo-files.js';

function multipart(nombre, buf) {
  const b = '----bpa' + Math.random().toString(16).slice(2);
  return { payload: Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]),
    headers: { 'content-type': 'multipart/form-data; boundary=' + b } };
}
async function entorno() {
  const dir = mkdtempSync(join(tmpdir(), 'bp-act-'));
  const app = buildApp({ dbFile: join(dir, 'banco.db'), uploadsDir: join(dir, 'uploads') });
  await app.ready();
  seed(app.db);
  const sesion = async (email) => {
    const r = await app.inject({ method: 'POST', url: '/api/login', payload: { email, password: DEMO_PASSWORD } });
    const cookie = r.headers['set-cookie'].split(';')[0];
    const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
    const h = { cookie, 'x-csrf': yo.csrf };
    await app.inject({ method: 'POST', url: '/api/consentimiento', headers: h });
    return { get: (url) => app.inject({ url, headers: { cookie } }), post: (url, payload) => app.inject({ method: 'POST', url, headers: h, payload: payload || {} }),
      subir: (url, nombre, buf) => { const m = multipart(nombre, buf); return app.inject({ method: 'POST', url, headers: { ...h, ...m.headers }, payload: m.payload }); } };
  };
  return { app, sesion, fin: async () => { await app.close(); rmSync(dir, { recursive: true, force: true }); } };
}
async function proyectoMga(s, dependencia) {
  const v = (await s.subir('/api/proyectos/mga/leer', 'ProjectSummary.xml', mgaDemoXml())).json();
  return (await s.post('/api/proyectos/mga/aplicar', { datos: { ...v.datos, ...(dependencia ? { dependencia } : {}) }, arbol: v.arbol, productos: v.productos })).json();
}

test('estructura: objetivo general, objetivos específicos, productos y actividades con sus fuentes', async () => {
  const { app, sesion, fin } = await entorno();
  try {
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo);
    const lista = (await fo.get('/api/actualizacion')).json();
    const fila = lista.proyectos.find((x) => x.id === p.id);
    assert.ok(fila && fila.productos > 0 && fila.actividades > 0 && fila.editable);

    const v = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    assert.equal(v.vigencia, 2026);
    assert.equal(v.proyecto.nombre, p.nombre);
    assert.ok(v.objetivos.length >= 1);
    const prod = v.objetivos[0].productos[0];
    assert.ok(prod.actividades.length >= 1);
    assert.deepEqual(prod.actividades[0].fuentes, []);
    assert.equal(v.resumen.actividadesSinFuente, v.resumen.actividades);

    // Objetivo general y nombre
    let r = await fo.post('/api/actualizacion/' + p.id + '/proyecto', { objetivo: 'Mejorar la calidad educativa' });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json().cambios.objetivo[1], 'Mejorar la calidad educativa');
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/proyecto', { nombre: '  ' })).statusCode, 400);

    // Renombrar un objetivo específico cambia todos sus productos
    const antes = v.objetivos[0].texto;
    r = await fo.post('/api/actualizacion/' + p.id + '/objetivo', { antes, despues: 'Objetivo específico ajustado' });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json().productos, v.objetivos[0].productos.length);

    // Producto (meta) nuevo, editar su meta y agregarle actividad
    r = await fo.post('/api/actualizacion/' + p.id + '/productos', { nombre: 'Sedes dotadas', objetivoEspecifico: 'Objetivo específico ajustado', meta: '12', unidad: 'Número', indicador: 'Sedes dotadas' });
    assert.equal(r.statusCode, 201);
    const pid = r.json().id;
    r = await fo.post('/api/actualizacion/' + p.id + '/productos/' + pid, { meta: 15 });
    assert.deepEqual(r.json().cambios.meta, [12, 15]);
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/productos/' + pid, { meta: -1 })).statusCode, 400);
    // Meta de la vigencia: lo que se debe alcanzar ese año
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/productos/' + pid + '/meta-vigencia', { vigencia: 2026, meta: '4' })).statusCode, 200);
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/productos/' + pid + '/meta-vigencia', { vigencia: 2026, meta: 'mucho' })).statusCode, 400);
    r = await fo.post('/api/actualizacion/' + p.id + '/productos/' + pid + '/actividades', { nombre: 'Adquirir dotación', etapa: 'Inversión', costo: '1.500.000' });
    assert.equal(r.statusCode, 201);
    const aid = r.json().id;
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/actividades/' + aid, { etapa: 'Otra' })).statusCode, 400);
    // Ficha de la tarea en SAP («Datos Plan de Desarrollo»): lo que falta se reporta
    let va = (await fo.get('/api/actualizacion/' + p.id)).json();
    let aa = va.objetivos.flatMap((o) => o.productos).flatMap((y) => y.actividades).find((y) => y.id === aid);
    assert.ok(aa.faltantes.includes('Tipo de gasto CCPET') && aa.faltantes.includes('Gasto social') && aa.faltantes.includes('Gasto FBK/GO') && aa.faltantes.includes('Fuente'));
    r = await fo.post('/api/actualizacion/' + p.id + '/actividades/' + aid, { numeroTarea: '00000000000000043882', clasificacion: '00030', ccpet: '2320202009', tipoGasto: 'go', politicaPublica: 'si',
      gastoSocial: 'SI', tipoInversion: 'Inversión', presupuestoParticipativo: 'N/A', pasivoExigible: 'No aplica', trazador01: 'No aplica', fechaInicio: '2026-07-28', fechaFin: '2027-12-31', estadoTarea: 'Creado' });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json().cambios.tipo_gasto, ['', 'GO']);
    for (const malo of [{ tipoGasto: 'XX' }, { ccpet: 'abc' }, { politicaPublica: 'tal vez' }, { fechaInicio: '28/07/2026' }, { fechaInicio: '2028-01-01', fechaFin: '2027-01-01' }])
      assert.equal((await fo.post('/api/actualizacion/' + p.id + '/actividades/' + aid, malo)).statusCode, 400, JSON.stringify(malo));
    va = (await fo.get('/api/actualizacion/' + p.id)).json();
    aa = va.objetivos.flatMap((o) => o.productos).flatMap((y) => y.actividades).find((y) => y.id === aid);
    assert.equal(aa.ficha.numeroTarea, '00000000000000043882');
    assert.equal(aa.ficha.ccpet, '2320202009');
    // Elemento PEP de la actividad: editable; pasa a sus fuentes sin PEP
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/actividades/' + aid, { pep: 'PI32-102500/1/2/01' })).statusCode, 200);
    assert.equal(aa.ficha.politicaPublica, 'SI');
    assert.deepEqual(aa.faltantes, ['Meta del plan', 'Fuente']);

    // La misma actividad con dos fuentes = dos filas (se repite la actividad por fuente), con definitivo de la vigencia
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + aid + '/fuentes', { codigo: '1.2.3', nombre: 'SGP Educación', definitivo: 1000000, vigencia: 2026 })).statusCode, 200);
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + aid + '/fuentes', { codigo: '1.2.4', nombre: 'Recursos propios', definitivo: 500000, vigencia: 2026 })).statusCode, 200);
    // Misma fuente otra vez: se rechaza como fuente, pero se acepta como adición (más dinero), con su explicación
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + aid + '/fuentes', { codigo: '1.2.3', nombre: 'SGP Educación', definitivo: 1, vigencia: 2026 })).statusCode, 409);
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + aid + '/fuentes', { codigo: '1.2.3', nombre: 'SGP Educación', definitivo: 250000, vigencia: 2026, adicion: true, observacion: 'Adición por mayor cobertura' })).statusCode, 200);
    // Adición con otra fuente: nueva fila (nuevo elemento)
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + aid + '/fuentes', { codigo: '9.9', nombre: 'Crédito', definitivo: 100000, vigencia: 2026, adicion: true })).statusCode, 200);
    const v2 = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    const obj = v2.objetivos.find((o) => o.texto === 'Objetivo específico ajustado');
    const nuevo = obj.productos.find((x) => x.id === pid);
    assert.equal(nuevo.meta, 15);
    assert.equal(nuevo.metaVigencia, 4);
    assert.equal(nuevo.enMga, false);
    const act = nuevo.actividades.find((a) => a.id === aid);
    // Misma fuente: se suma al registro existente (no crea elemento nuevo); otra fuente: fila nueva
    assert.equal(act.fuentes.length, 3);
    const sgp = act.fuentes.find((f) => f.nombre === 'SGP Educación');
    assert.equal(sgp.definitivo, 1250000);
    assert.equal(sgp.adiciones[0].valor, 250000);
    assert.equal(sgp.adiciones[0].observacion, 'Adición por mayor cobertura');
    assert.ok(act.fuentes.find((f) => f.nombre === 'Crédito').adicion);
    assert.equal(sgp.origen, 'adicion');   // el definitivo quedó marcado como adición
    assert.equal(act.fuentes.find((f) => f.nombre === 'Recursos propios').origen, 'manual');
    assert.equal(nuevo.definitivo, 1850000);
    assert.equal(v2.proyecto.objetivo, 'Mejorar la calidad educativa');
    // En otra vigencia el definitivo está vacío
    const v27 = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2027')).json();
    assert.equal(v27.definitivo, 0);
    assert.equal(v27.objetivos.flatMap((o) => o.productos).find((y) => y.id === pid).metaVigencia, null);
    // Como en SAP, la actividad pertenece a la vigencia de su valor: en 2027 queda fuera
    assert.deepEqual(act.vigencias, [2026]);
    assert.equal(act.enVigencia, true);
    const a27 = v27.objetivos.flatMap((o) => o.productos).flatMap((y) => y.actividades).find((y) => y.id === aid);
    assert.equal(a27.enVigencia, false);

    // No se puede quitar lo que tiene fuentes; sí lo que no tiene
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/actividades/' + aid + '/quitar')).statusCode, 409);
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/productos/' + pid + '/quitar')).statusCode, 409);
    const sinFuente = v2.objetivos.flatMap((o) => o.productos).flatMap((x) => x.actividades).find((a) => !a.fuentes.length);
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/actividades/' + sinFuente.id + '/quitar')).statusCode, 200);

    // Auditoría con valor anterior y nuevo
    const acciones = app.db.prepare("SELECT accion FROM audit_log WHERE accion LIKE 'actualizacion.%'").all().map((x) => x.accion);
    for (const a of ['actualizacion.proyecto', 'actualizacion.objetivo_especifico', 'actualizacion.producto_creado', 'actualizacion.producto', 'actualizacion.actividad_creada', 'actualizacion.actividad_quitada'])
      assert.ok(acciones.includes(a), 'falta ' + a);
  } finally { await fin(); }
});

test('radicación inicial: crea las actividades de la vigencia siguiente, como las tareas nuevas en SAP', async () => {
  const { sesion, fin } = await entorno();
  try {
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo);
    let v = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    const a = v.objetivos[0].productos[0].actividades[0];
    await fo.post('/api/actualizacion/' + p.id + '/actividades/' + a.id, { gastoSocial: 'SI', numeroTarea: '43882', tipoGasto: 'GO' });
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + a.id + '/fuentes', { codigo: '1', nombre: 'SGP', definitivo: 100, vigencia: 2026 })).statusCode, 200);
    const total = v.resumen.actividades;
    let r = await fo.post('/api/actualizacion/' + p.id + '/radicacion-inicial', { desde: 2026, hacia: 2027 });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().actividades, total);
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/radicacion-inicial', { desde: 2026, hacia: 2027 })).statusCode, 409);
    const v27 = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2027')).json();
    const en27 = v27.objetivos.flatMap((o) => o.productos).flatMap((x) => x.actividades).filter((y) => y.enVigencia);
    assert.equal(en27.length, total);
    const copia = en27.find((y) => y.nombre === a.nombre);
    assert.equal(copia.vigencia, 2027);
    assert.deepEqual(copia.fuentes, []);                 // sin fondos ni valores
    assert.equal(copia.ficha.gastoSocial, 'SI');         // conserva los datos del plan de desarrollo
    assert.equal(copia.ficha.numeroTarea, '');               // la tarea nueva tiene su propio número en SAP
    v = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    assert.equal(v.objetivos.flatMap((o) => o.productos).flatMap((x) => x.actividades).filter((y) => y.enVigencia).length, total);
    // Una actividad nueva queda en la vigencia indicada
    r = await fo.post('/api/actualizacion/' + p.id + '/productos/' + v.objetivos[0].productos[0].id + '/actividades', { nombre: 'Solo 2028', vigencia: 2028 });
    assert.equal(r.statusCode, 201);
    const v28 = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2028')).json();
    assert.deepEqual(v28.objetivos.flatMap((o) => o.productos).flatMap((x) => x.actividades).filter((y) => y.enVigencia).map((y) => y.nombre), ['Solo 2028']);
  } finally { await fin(); }
});

test('permisos: la secretaría solo actualiza los proyectos de su dependencia y consulta solo ve', async () => {
  const { sesion, fin } = await entorno();
  try {
    const fo = await sesion('formulador@demo.test');
    const ajeno = await proyectoMga(fo, 'Secretaría de Infraestructura');
    const ed = await sesion('educacion@demo.test');
    assert.equal((await ed.get('/api/actualizacion/' + ajeno.id)).json().editable, false);
    assert.equal((await ed.post('/api/actualizacion/' + ajeno.id + '/proyecto', { objetivo: 'x' })).statusCode, 403);
    const co = await sesion('concejo@demo.test');
    assert.equal((await co.get('/api/actualizacion/' + ajeno.id)).statusCode, 200);
    assert.equal((await co.post('/api/actualizacion/' + ajeno.id + '/proyecto', { objetivo: 'x' })).statusCode, 403);
  } finally { await fin(); }
});

test('al lado de cada producto: la meta del plan que homologa, sugerencias por código de producto y homologar', async () => {
  const { sesion, fin } = await entorno();
  try {
    const { anexoDemo } = await import('../scripts/demo-files.js');
    const pl = await sesion('planeacion@demo.test');
    const r = (await pl.subir('/api/imports/anexo', 'anexo.xlsx', anexoDemo())).json();
    assert.equal((await pl.post('/api/imports/' + r.id + '/confirmar')).statusCode, 200);
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo);
    let v = (await fo.get('/api/actualizacion/' + p.id)).json();
    assert.ok(v.planCargado && v.homologable && v.metasPlan.length > 0);
    const x = v.objetivos[0].productos[0];
    assert.equal(x.metaPlan, null);
    assert.equal(v.resumen.productosSinHomologar, v.resumen.productos);
    // Sugeridas = metas del plan con el mismo código de producto del catálogo MGA
    for (const g of x.sugeridas) assert.equal(g.codigoProducto, x.codigoCatalogo);
    const meta = x.sugeridas[0] || v.metasPlan[0];
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/productos/' + x.id + '/homologar', { metaKey: meta.key })).statusCode, 200);
    v = (await fo.get('/api/actualizacion/' + p.id)).json();
    const h = v.objetivos.flatMap((o) => o.productos).find((y) => y.id === x.id).metaPlan;
    assert.equal(h.key, meta.key);
    assert.equal(h.texto, meta.texto);
    assert.equal(h.codigoProducto, meta.codigoProducto);
    assert.equal(h.coincideCatalogo, meta.codigoProducto === x.codigoCatalogo);
    assert.ok(h.enPlanVigente);
    assert.ok('metaCuatrienio' in h && 'programadaVigencia' in h && 'lineaBase' in h);
    // Consulta no recibe las opciones para homologar
    const co = await sesion('concejo@demo.test');
    const vc = (await co.get('/api/actualizacion/' + p.id)).json();
    assert.equal(vc.homologable, false);
    assert.deepEqual(vc.metasPlan, []);
  } finally { await fin(); }
});

test('comparativo con PIIP: lo rendido en PIIP frente a la ejecución presupuestal del banco, por actividad', async () => {
  const { app, sesion, fin } = await entorno();
  try {
    const { piipDemo } = await import('../scripts/demo-files.js');
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo);
    let v = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    assert.equal(v.resumen.piip.periodo, null);
    // Simula lo que deja la carga del reporte PIIP en una actividad y registra la misma actividad en el banco con otro valor
    const a = v.objetivos[0].productos[0].actividades[0];
    app.db.prepare("UPDATE proyecto_actividades SET piip_id = 'A-1', piip_vigente = 1000000, piip_obligado = 400000 WHERE id = ?").run(a.id);
    const pl = await sesion('planeacion@demo.test');
    const r = (await pl.subir('/api/imports/piip', 'piip.xlsx', piipDemo(10))).json();
    assert.equal((await pl.post('/api/imports/' + r.id + '/confirmar')).statusCode, 200);
    app.db.prepare("UPDATE proyecto_actividades SET piip_id = 'A-1', piip_vigente = 1000000, piip_obligado = 400000 WHERE id = ?").run(a.id);
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + a.id + '/fuentes', { codigo: '1.2.3', nombre: 'SGP', definitivo: 1000000, vigencia: 2026 })).statusCode, 200);
    v = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    const x = v.objetivos[0].productos[0].actividades.find((y) => y.id === a.id);
    assert.deepEqual(x.piip, { id: 'A-1', vigente: 1000000, obligado: 400000 });
    assert.equal(x.banco.definitivo, 1000000);
    assert.equal(x.comparativo.definitivo, 0);
    assert.equal(x.comparativo.obligaciones, -400000);   // el banco aún no tiene obligaciones: la diferencia es todo lo rendido en PIIP
    assert.equal(x.comparativo.cuadra, false);
    assert.ok(v.resumen.piip.conDiferencias >= 1);
    assert.ok(v.resumen.piip.periodo);
    assert.ok(v.resumen.piip.conPiip >= 1);
    // Módulo «Ejecución vs PIIP»: por proyecto y actividad
    const E = (await fo.get('/api/ejecucion-piip?vigencia=2026')).json();
    const ep = E.proyectos.find((y) => y.id === p.id);
    assert.equal(ep.estado, 'con_diferencias');
    assert.equal(ep.piipObligado >= 400000, true);
    const ea = ep.actividades.find((y) => y.id === a.id);
    assert.equal(ea.obligadoPiip, 400000);
    assert.equal(ea.diferencia, -400000);   // por actividad solo se comparan las obligaciones acumuladas
    // Avance físico del producto = obligado ÷ costo vigente de sus actividades, aplicado a la meta
    const prod = ep.productos.find((y) => y.id === v.objetivos[0].productos[0].id);
    assert.ok(prod.avanceFisicoPiip > 0 && prod.avanceFisicoPiip <= 1);
    assert.equal(prod.metaAvanzadaPiip, prod.avanceFisicoPiip * prod.meta);
    // Por fuente: acumulados mes a mes desde la ejecución presupuestal
    const fid = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json().objetivos[0].productos[0].actividades.find((y) => y.id === a.id).fuentes[0].id;
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/fuentes/' + fid + '/ejecucion', { vigencia: 2026, meses: { 9: { compromisos: 300000, obligaciones: 200000, pagos: 100000 }, 10: { compromisos: 500000, obligaciones: 400000, pagos: 250000 } } })).statusCode, 200);
    const E2 = (await fo.get('/api/ejecucion-piip?vigencia=2026')).json().proyectos.find((y) => y.id === p.id);
    const f1 = E2.fuentes.find((y) => y.nombre === 'SGP');
    assert.deepEqual(f1.meses[10], { compromisos: 500000, obligaciones: 400000, pagos: 250000 });
    assert.equal(E2.actividades.find((y) => y.id === a.id).diferencia, 0);
    assert.ok(E.periodoPiip && E.resumen.conDiferencias >= 1);
    const co = await sesion('concejo@demo.test');
    assert.equal((await co.get('/api/ejecucion-piip')).statusCode, 200);
  } finally { await fin(); }
});

test('documentos del trámite por vigencia en las carpetas de SAP (1 Carta … 7 Anexos)', async () => {
  const { app, sesion, fin } = await entorno();
  try {
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo, 'Secretaría de Infraestructura');
    let L = (await fo.get('/api/proyectos/' + p.id + '/documentos?vigencia=2027')).json();
    assert.equal(L.carpetas.length, 7);
    assert.equal(L.resumen.completas, 0);
    assert.equal(L.resumen.faltan.length, 6);   // Anexos no es obligatoria
    const pdf = Buffer.from('%PDF-1.4 carta de presentación demo');
    const subir = (s, nombre, buf, campos) => {
      const b = '----bpd' + Math.random().toString(16).slice(2);
      const partes = Object.entries(campos).map(([k, v]) => `--${b}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`).join('');
      return app.inject({ method: 'POST', url: '/api/proyectos/' + p.id + '/documentos', headers: { ...s.h, 'content-type': 'multipart/form-data; boundary=' + b },
        payload: Buffer.concat([Buffer.from(partes + `--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${nombre}"\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--\r\n`)]) });
    };
    // sesión con cabeceras para multipart a mano
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'formulador@demo.test', password: (await import('../scripts/seed-demo.js')).DEMO_PASSWORD } });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
    const s = { h: { cookie, 'x-csrf': yo.csrf } };
    let r = await subir(s, '1 CARTA 102500-2027.pdf', pdf, { vigencia: '2027', carpeta: '1' });
    assert.equal(r.statusCode, 201, r.body);
    const id = r.json().id;
    assert.equal((await subir(s, 'otra.pdf', pdf, { vigencia: '2027', carpeta: '1' })).statusCode, 409);     // mismo archivo, misma carpeta
    assert.equal((await subir(s, 'virus.exe', Buffer.from('MZ'), { vigencia: '2027', carpeta: '7' })).statusCode, 400);
    assert.equal((await subir(s, 'x.pdf', pdf, { vigencia: '2027', carpeta: '9' })).statusCode, 400);
    L = (await fo.get('/api/proyectos/' + p.id + '/documentos?vigencia=2027')).json();
    assert.equal(L.carpetas[0].documentos[0].nombre, '1 CARTA 102500-2027.pdf');
    assert.equal(L.resumen.completas, 1);
    assert.deepEqual(L.vigencias, [2027]);
    // Descarga como adjunto, sin que el navegador lo interprete
    const d = await fo.get('/api/documentos/' + id);
    assert.equal(d.statusCode, 200);
    assert.equal(d.headers['content-type'], 'application/pdf');
    assert.match(d.headers['content-disposition'], /^attachment/);
    assert.equal(d.rawPayload.toString(), pdf.toString());
    // La secretaría de otra dependencia ve pero no sube ni quita; consulta tampoco
    const ed = await sesion('educacion@demo.test');
    assert.equal((await ed.get('/api/documentos/' + id)).statusCode, 200);
    assert.equal((await ed.post('/api/documentos/' + id + '/quitar')).statusCode, 403);
    // Quitar: deja de listarse pero queda en la auditoría
    assert.equal((await fo.post('/api/documentos/' + id + '/quitar')).statusCode, 200);
    assert.equal((await fo.get('/api/documentos/' + id)).statusCode, 404);
    const acc = app.db.prepare("SELECT accion FROM audit_log WHERE accion LIKE 'documento.%' ORDER BY id").all().map((x) => x.accion);
    assert.deepEqual(acc, ['documento.cargado', 'documento.quitado']);
  } finally { await fin(); }
});

test('carga masiva de documentos: carpeta, proyecto (PI) y vigencia salen del nombre del archivo', async () => {
  const { app, sesion, fin } = await entorno();
  try {
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo);
    await fo.post('/api/proyectos/' + p.id, { codigoPi: 'PI32-102500' });
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { email: 'formulador@demo.test', password: (await import('../scripts/seed-demo.js')).DEMO_PASSWORD } });
    const cookie = login.headers['set-cookie'].split(';')[0];
    const yo = (await app.inject({ url: '/api/yo', headers: { cookie } })).json();
    const b = '----bpl' + Math.random().toString(16).slice(2);
    const parte = (n, txt) => Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="archivo"; filename="${n}"\r\n\r\n${txt}\r\n`);
    const payload = Buffer.concat([Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="vigencia"\r\n\r\n2026\r\n`),
      parte('1 CARTA 102500-2027.pdf', '%PDF carta'), parte('2 VERIF REQ 102500-2027.pdf', '%PDF verif'), parte('4. DOC TECNICO PI32-102500.pdf', '%PDF doc'),
      parte('6 MGA 999999-2027.pdf', '%PDF otro'), parte('notas.txt', 'sin PI'), Buffer.from(`--${b}--\r\n`)]);
    const r = await app.inject({ method: 'POST', url: '/api/documentos/lote', headers: { cookie, 'x-csrf': yo.csrf, 'content-type': 'multipart/form-data; boundary=' + b }, payload });
    assert.equal(r.statusCode, 200, r.body);
    const j = r.json();
    assert.equal(j.cargados, 3);
    assert.equal(j.rechazados, 2);
    const doc = j.resultados.find((x) => x.archivo.startsWith('4.'));
    assert.equal(doc.carpeta, 4);
    assert.equal(doc.vigencia, 2026);   // el nombre no trae vigencia: se usa la del formulario
    const L27 = (await fo.get('/api/proyectos/' + p.id + '/documentos?vigencia=2027')).json();
    assert.equal(L27.carpetas[0].documentos.length, 1);
    assert.equal(L27.carpetas[1].documentos.length, 1);
    assert.match(j.resultados.find((x) => x.archivo.startsWith('6')).error, /999999/);
  } finally { await fin(); }
});

test('elemento PEP: el código de cada actividad × fuente (PI/objetivo/producto/actividad/fuente) al aprobar el registro', async () => {
  const { sesion, fin } = await entorno();
  try {
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo);
    let v = (await fo.get('/api/actualizacion/' + p.id)).json();
    assert.equal(v.registroAprobado, false);
    const a0 = v.objetivos[0].productos[0].actividades[0];
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + a0.id + '/fuentes', { codigo: '1', nombre: 'SGP', definitivo: 10, vigencia: 2026 })).statusCode, 200);
    const vi = await sesion('viabilizador@demo.test');
    const r = await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'registro', decision: 'aprobado' });
    assert.equal(r.statusCode, 200, r.body);
    v = (await fo.get('/api/actualizacion/' + p.id)).json();
    assert.equal(v.registroAprobado, true);
    assert.ok(v.objetivos.flatMap((o) => o.productos).flatMap((x) => x.actividades).flatMap((a) => a.fuentes).every((f) => new RegExp('^' + v.proyecto.codigoBanco + '/\\d+/\\d+/\\d{2}/\\d{2}$').test(f.elemento)));
    // El visto bueno del registro sigue aprobado: asignar el PEP no reabre la revisión
    const f = (await fo.get('/api/proyectos/' + p.id)).json();
    assert.equal(f.vobo.registro.estado, 'aprobado');
  } finally { await fin(); }
});

test('registrado: queda bloqueado; solo se adicionan actividades y fuentes nuevas', async () => {
  const { sesion, fin } = await entorno();
  try {
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo);
    let v = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    const x = v.objetivos[0].productos[0], a = x.actividades[0];
    const f0 = (await fo.post('/api/proyectos/' + p.id + '/actividades/' + a.id + '/fuentes', { codigo: '1', nombre: 'SGP', definitivo: 100, vigencia: 2026 })).json();
    const vi = await sesion('viabilizador@demo.test');
    assert.equal((await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'registro', decision: 'aprobado' })).statusCode, 200);
    v = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    const fid = v.objetivos[0].productos[0].actividades.find((y) => y.id === a.id).fuentes[0].id;
    // Bloqueado: proyecto, objetivo, producto, meta, actividad registrada y su fuente
    for (const [url, body] of [['/proyecto', { objetivo: 'x' }], ['/objetivo', { antes: v.objetivos[0].texto, despues: 'otro' }], ['/productos', { nombre: 'Nuevo', meta: 1 }],
      ['/productos/' + x.id, { meta: 99 }], ['/productos/' + x.id + '/meta-vigencia', { vigencia: 2026, meta: 1 }], ['/actividades/' + a.id, { ccpet: '1' }], ['/actividades/' + a.id + '/quitar', {}]])
      assert.equal((await fo.post('/api/actualizacion/' + p.id + url, body)).statusCode, 409, url);
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/fuentes/' + fid, { codigo: '1', nombre: 'SGP', definitivo: 5, vigencia: 2026 })).statusCode, 409);
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/fuentes/' + fid + '/quitar')).statusCode, 409);
    // Permitido: actividad nueva (editable hasta la próxima aprobación), fuente nueva y adición
    const r = await fo.post('/api/actualizacion/' + p.id + '/productos/' + x.id + '/actividades', { nombre: 'Actividad adicional', vigencia: 2026 });
    assert.equal(r.statusCode, 201);
    assert.equal((await fo.post('/api/actualizacion/' + p.id + '/actividades/' + r.json().id, { ccpet: '2320202009' })).statusCode, 200);
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + a.id + '/fuentes', { codigo: '2', nombre: 'Propios', definitivo: 50, vigencia: 2026 })).statusCode, 200);
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + a.id + '/fuentes', { codigo: '1', nombre: 'SGP', definitivo: 25, vigencia: 2026, adicion: true })).statusCode, 200);
    const sum = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json().objetivos[0].productos[0].actividades.find((y) => y.id === a.id).fuentes.find((y) => y.id === fid);
    assert.equal(sum.definitivo, 125);   // registrada, misma fuente: la adición se suma al mismo registro
    assert.ok(f0);
  } finally { await fin(); }
});

test('concepto favorable: se genera al aprobar el registro y compara con la aprobación anterior', async () => {
  const { sesion, fin } = await entorno();
  try {
    const fo = await sesion('formulador@demo.test');
    const p = await proyectoMga(fo);
    const v = (await fo.get('/api/actualizacion/' + p.id + '?vigencia=2026')).json();
    const [a1, a2] = v.objetivos[0].productos[0].actividades;
    await fo.post('/api/proyectos/' + p.id + '/actividades/' + a1.id + '/fuentes', { codigo: '121000', nombre: 'SGP', definitivo: 8164800000, vigencia: 2026 });
    await fo.post('/api/proyectos/' + p.id + '/actividades/' + a2.id + '/fuentes', { codigo: '121000', nombre: 'SGP', definitivo: 276000000, vigencia: 2026 });
    const vi = await sesion('viabilizador@demo.test');
    assert.equal((await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'registro', decision: 'aprobado' })).statusCode, 200);
    let L = (await fo.get('/api/proyectos/' + p.id + '/conceptos')).json().conceptos;
    assert.equal(L.length, 1);
    assert.equal(L[0].tramite, 'REGISTRO INICIAL');
    // Modificación: adición con la misma fuente en la actividad 2 y aprobación → concepto de ADICIÓN con esa sola fila
    assert.equal((await fo.post('/api/proyectos/' + p.id + '/actividades/' + a2.id + '/fuentes', { codigo: '121000', nombre: 'SGP', definitivo: 273000000, vigencia: 2026, adicion: true })).statusCode, 200);
    assert.equal((await vi.post('/api/proyectos/' + p.id + '/vobo', { tipo: 'registro', decision: 'aprobado' })).statusCode, 200);
    L = (await fo.get('/api/proyectos/' + p.id + '/conceptos')).json().conceptos;
    assert.equal(L.length, 2);
    assert.equal(L[0].tramite, 'ADICIÓN');
    assert.equal(L[0].filas, 1);
    assert.equal(L[0].valor, 273000000);
    const html = (await fo.get('/api/proyectos/' + p.id + '/conceptos/' + L[0].id)).body;
    assert.match(html, /AUTORIZACIÓN CONCEPTO FAVORABLE MODIFICACIÓN PRESUPUESTAL/);
    assert.match(html, /\$276\.000\.000/);        // valor actual
    assert.match(html, /\(\+\) \$273\.000\.000/);  // modificación
    assert.match(html, /\$549\.000\.000/);        // valor definitivo
    assert.match(html, new RegExp(v.proyecto.codigoBanco || 'PI-'));
    assert.doesNotMatch(html, /CENTRO GESTOR/i);
  } finally { await fin(); }
});
