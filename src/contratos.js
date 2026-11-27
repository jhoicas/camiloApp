// Contratación: contratos de cada proyecto (y opcionalmente de una actividad), con enlace SECOP.
// Mismos campos, modalidades y estados que el prototipo (contratosBlock / saveCont).
import { ErrorUsuario } from './servicios.js';
import { puede } from './permisos.js';
import { puedeEditar } from './proyectos.js';
import { CORE } from './importar.js';

export const MODALIDADES = ['Licitación pública', 'Selección abreviada', 'Concurso de méritos', 'Mínima cuantía', 'Contratación directa', 'Convenio interadministrativo', 'Régimen especial'];
export const ESTADOS_CONTRATO = ['En preparación', 'En proceso', 'Suscrito', 'En ejecución', 'Suspendido', 'Terminado', 'Liquidado'];

const txt = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const verNit = (ctx) => !(ctx.roles.length === 1 && ctx.roles[0] === 'consulta');   // la cédula/NIT es dato personal

function proyecto(db, tenantId, id) {
  const p = db.prepare('SELECT id, nombre, bpin, dependencia FROM proyectos WHERE id = ? AND tenant_id = ?').get(Number(id), tenantId);
  if (!p) throw new ErrorUsuario('Proyecto no encontrado.', 404);
  return p;
}

function aFila(r, ctx) {
  return { id: r.id, proyectoId: r.proyecto_id, proyecto: r.proyecto_nombre, bpin: r.bpin, dependencia: r.dependencia, actividadId: r.actividad_id, actividad: r.actividad_nombre,
    numero: r.numero, modalidad: r.modalidad, estado: r.estado, objeto: r.objeto, contratista: r.contratista, nit: verNit(ctx) ? r.nit : (r.nit ? 'reservado' : ''),
    valor: r.valor, pagado: r.pagado, inicio: r.inicio, plazo: r.plazo_meses, avance: r.avance, supervisor: r.supervisor, fuente: r.fuente, secop: r.secop,
    actualizadoEn: r.actualizado_en, actualizadoPor: r.actualizado_por_nombre, puedeEditar: puedeEditar(ctx, { dependencia: r.dependencia }) && puede(ctx.roles, 'contrato.registrar') };
}

const SELECT = `SELECT c.*, p.nombre proyecto_nombre, p.bpin, p.dependencia, a.nombre actividad_nombre, u.nombre actualizado_por_nombre
  FROM contratos c JOIN proyectos p ON p.id = c.proyecto_id LEFT JOIN proyecto_actividades a ON a.id = c.actividad_id LEFT JOIN users u ON u.id = c.actualizado_por`;

export function listar(db, ctx, proyectoId) {
  const filas = proyectoId
    ? db.prepare(SELECT + ' WHERE c.tenant_id = ? AND c.proyecto_id = ? ORDER BY c.inicio DESC, c.id DESC').all(ctx.tenant.id, Number(proyectoId))
    : db.prepare(SELECT + ' WHERE c.tenant_id = ? ORDER BY c.inicio DESC, c.id DESC').all(ctx.tenant.id);
  return filas.map((r) => aFila(r, ctx));
}

export function obtener(db, ctx, id) {
  const r = db.prepare(SELECT + ' WHERE c.id = ? AND c.tenant_id = ?').get(Number(id), ctx.tenant.id);
  if (!r) throw new ErrorUsuario('Contrato no encontrado.', 404);
  return aFila(r, ctx);
}

function limpiar(db, ctx, b, p) {
  const num = (v, campo, max) => {
    if (v === '' || v == null) return null;
    const x = typeof v === 'number' ? v : CORE.num(String(v).replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(x) || x < 0 || x > max) throw new ErrorUsuario('Valor inválido en ' + campo + '.');
    return x;
  };
  const d = {
    numero: txt(b.numero, 60), modalidad: txt(b.modalidad, 60), estado: txt(b.estado, 40), objeto: txt(b.objeto, 2000),
    contratista: txt(b.contratista, 200), nit: txt(b.nit, 30).replace(/[^\dA-Za-z.\-]/g, ''), supervisor: txt(b.supervisor, 200), fuente: txt(b.fuente, 200),
    secop: txt(b.secop, 500), inicio: txt(b.inicio, 10),
    valor: num(b.valor, 'el valor del contrato', 1e15), pagado: num(b.pagado, 'el valor pagado', 1e15),
    plazo_meses: num(b.plazo, 'el plazo', 600), avance: num(b.avance, 'el avance físico', 100),
    actividad_id: b.actividadId ? Number(b.actividadId) : null,
  };
  if (!d.objeto) throw new ErrorUsuario('Escribe el objeto del contrato.');
  if (!MODALIDADES.includes(d.modalidad)) throw new ErrorUsuario('Modalidad inválida.');
  if (!ESTADOS_CONTRATO.includes(d.estado)) throw new ErrorUsuario('Estado inválido.');
  if (d.secop && !/^https:\/\/[^\s]+$/i.test(d.secop)) throw new ErrorUsuario('El enlace SECOP debe empezar por https://');
  if (d.inicio && !/^\d{4}-\d{2}-\d{2}$/.test(d.inicio)) throw new ErrorUsuario('Fecha de inicio inválida.');
  if (d.valor != null && d.pagado != null && d.pagado > d.valor) throw new ErrorUsuario('El valor pagado no puede superar el valor del contrato.');
  if (d.actividad_id && !db.prepare('SELECT 1 FROM proyecto_actividades WHERE id = ? AND tenant_id = ? AND proyecto_id = ?').get(d.actividad_id, ctx.tenant.id, p.id))
    throw new ErrorUsuario('La actividad no pertenece a este proyecto.');
  return d;
}

function exigir(ctx, p) {
  if (!puede(ctx.roles, 'contrato.registrar')) throw new ErrorUsuario('Su rol no puede registrar contratos.', 403);
  if (!puedeEditar(ctx, p)) throw new ErrorUsuario('Solo puede registrar contratos de proyectos de su dependencia.', 403);
}

export function crear(db, ctx, b) {
  const p = proyecto(db, ctx.tenant.id, b && b.proyectoId);
  exigir(ctx, p);
  const d = limpiar(db, ctx, b, p);
  if (d.numero && db.prepare('SELECT 1 FROM contratos WHERE tenant_id = ? AND numero = ?').get(ctx.tenant.id, d.numero)) throw new ErrorUsuario('Ya existe un contrato con el número ' + d.numero + '.', 409);
  const cols = Object.keys(d);
  const r = db.prepare(`INSERT INTO contratos (tenant_id, proyecto_id, ${cols.join(', ')}, creado_por, actualizado_por) VALUES (?, ?, ${cols.map(() => '?').join(', ')}, ?, ?)`)
    .run(ctx.tenant.id, p.id, ...cols.map((c) => d[c]), ctx.user.id, ctx.user.id);
  return obtener(db, ctx, Number(r.lastInsertRowid));
}

export function editar(db, ctx, id, b) {
  const actual = db.prepare('SELECT * FROM contratos WHERE id = ? AND tenant_id = ?').get(Number(id), ctx.tenant.id);
  if (!actual) throw new ErrorUsuario('Contrato no encontrado.', 404);
  const p = proyecto(db, ctx.tenant.id, actual.proyecto_id);
  exigir(ctx, p);
  const d = limpiar(db, ctx, { ...b }, p);
  if (!verNit(ctx)) delete d.nit;
  if (d.numero && db.prepare('SELECT 1 FROM contratos WHERE tenant_id = ? AND numero = ? AND id <> ?').get(ctx.tenant.id, d.numero, actual.id)) throw new ErrorUsuario('Ya existe un contrato con el número ' + d.numero + '.', 409);
  const diff = {};
  for (const c of Object.keys(d)) if ((actual[c] ?? null) !== (d[c] ?? null) && !(actual[c] === '' && d[c] == null)) diff[c] = [actual[c], d[c]];
  if (Object.keys(diff).length) {
    const cols = Object.keys(diff);
    db.prepare(`UPDATE contratos SET ${cols.map((c) => c + ' = ?').join(', ')}, actualizado_por = ?, actualizado_en = ? WHERE id = ?`)
      .run(...cols.map((c) => d[c]), ctx.user.id, new Date().toISOString(), actual.id);
  }
  return { contrato: obtener(db, ctx, actual.id), diff };
}

export function eliminar(db, ctx, id) {
  if (!puede(ctx.roles, 'contrato.eliminar')) throw new ErrorUsuario('Solo Planeación puede eliminar contratos.', 403);
  const actual = db.prepare('SELECT * FROM contratos WHERE id = ? AND tenant_id = ?').get(Number(id), ctx.tenant.id);
  if (!actual) throw new ErrorUsuario('Contrato no encontrado.', 404);
  db.prepare('DELETE FROM contratos WHERE id = ?').run(actual.id);
  return actual;   // copia para la bitácora
}
