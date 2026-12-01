// Registro de proyectos: ficha, árbol de problemas, estado y bitácora.
// Mismos campos y estados que el prototipo (vFicha / treeView / saveBasic).
import { ErrorUsuario } from './servicios.js';
import { puede } from './permisos.js';
import { vistaPiip, CORE } from './importar.js';
import { tx } from './db.js';
import * as CAD from './cadena.js';
import * as VB from './vobo.js';
const registradoP = (db, id) => !!db.prepare("SELECT 1 FROM vobos WHERE proyecto_id = ? AND tipo = 'registro' AND decision = 'aprobado' LIMIT 1").get(Number(id));
const BLOQ = 'El proyecto ya fue registrado: lo registrado no se modifica. Solo se pueden adicionar actividades o fuentes nuevas.';
import { cuatrienio, vigenciaValida, vigenciaPorDefecto, programado, invertido } from './vigencias.js';

export const ESTADOS = ['En formulación', 'Registrado', 'Viabilizado', 'Aprobado', 'En ejecución', 'Terminado'];
const ESTADOS_SECRETARIA = ['En formulación', 'Registrado'];
export const TERRITORIOS = ['Urbano', 'Rural', 'Urbano y rural', 'Municipal'];

// Campo del formulario → [columna, largo máximo]
const CAMPOS = {
  nombre: ['nombre', 300], bpin: ['bpin', 15], sector: ['sector', 120], linea: ['linea', 10], dependencia: ['dependencia', 120],
  responsable: ['responsable', 160], territorio: ['territorio', 40], costoTotal: ['costo_total', 0], objetivo: ['objetivo', 2000],
  pobAfectada: ['pob_afectada', 300], pobObjetivo: ['pob_objetivo', 300], codigoPi: ['codigo_pi', 40],
};

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase();
const total = (roles) => puede(roles, 'proyecto.alcance_total');   // admin, planeación, formulador, viabilizador: todo el municipio

// ¿Puede este usuario modificar este proyecto?
export function puedeEditar(ctx, p) {
  if (!puede(ctx.roles, 'proyecto.editar')) return false;
  if (total(ctx.roles)) return true;
  return !!ctx.user.dependencia && norm(p.dependencia) === norm(ctx.user.dependencia);
}

function aFila(r) {
  if (!r) return null;
  return { id: r.id, bpin: r.bpin, nombre: r.nombre, estado: r.estado, sector: r.sector, linea: r.linea, dependencia: r.dependencia,
    responsable: r.responsable, territorio: r.territorio, costoTotal: r.costo_total, objetivo: r.objetivo, pobAfectada: r.pob_afectada,
    pobObjetivo: r.pob_objetivo, codigoBanco: r.codigo_banco || '', codigoPi: r.codigo_pi || '', arbol: r.arbol_json ? JSON.parse(r.arbol_json) : null, productos: r.productos_json ? JSON.parse(r.productos_json) : [], bitacora: r.bitacora, origen: r.origen,
    creadoEn: r.creado_en, actualizadoEn: r.actualizado_en, actualizadoPor: r.actualizado_por_nombre || null };
}

function obtener(db, tenantId, id) {
  const r = db.prepare(`SELECT p.*, u.nombre AS actualizado_por_nombre FROM proyectos p LEFT JOIN users u ON u.id = p.actualizado_por
    WHERE p.id = ? AND p.tenant_id = ?`).get(Number(id), tenantId);
  if (!r) throw new ErrorUsuario('Proyecto no encontrado.', 404);
  return aFila(r);
}

// Limpia y valida los datos básicos. Devuelve {columna: valor}
function limpiar(body, parcial) {
  const out = {};
  for (const [k, [col, max]] of Object.entries(CAMPOS)) {
    if (!(k in body)) continue;
    let v = body[k];
    if (k === 'costoTotal') {
      v = v === '' || v == null ? null : CORE.num(v);
      if (v != null && (v < 0 || v > 1e15)) throw new ErrorUsuario('El costo total no es válido.');
    } else {
      v = String(v ?? '').replace(/\s+/g, k === 'objetivo' ? ' ' : ' ').trim();
      if (v.length > max) throw new ErrorUsuario('El campo "' + k + '" es demasiado largo (máximo ' + max + ' caracteres).');
    }
    if (k === 'bpin') { v = v.replace(/\D/g, ''); if (v && !/^\d{8,15}$/.test(v)) throw new ErrorUsuario('El BPIN debe tener entre 8 y 15 dígitos.'); }
    if (k === 'territorio' && v && !TERRITORIOS.includes(v)) throw new ErrorUsuario('Territorio inválido.');
    out[col] = v;
  }
  if (!parcial || 'nombre' in out) { if (!out.nombre) throw new ErrorUsuario('Escribe el nombre del proyecto.'); }
  return out;
}

function bpinLibre(db, tenantId, bpin, idActual) {
  if (!bpin) return;
  const r = db.prepare('SELECT id, nombre FROM proyectos WHERE tenant_id = ? AND bpin = ? AND id <> ?').get(tenantId, bpin, idActual || 0);
  if (r) throw new ErrorUsuario('Ya existe un proyecto con el BPIN ' + bpin + ': ' + r.nombre + '.', 409);
}

// Proyectos que vienen en la hoja "Proyectos" del Anexo 1 vigente y aún no tienen ficha
export function delAnexo(db, tenantId) {
  const v = db.prepare(`SELECT i.data_json FROM pdm_vigente p JOIN imports i ON i.id = p.import_id WHERE p.tenant_id = ? AND i.tenant_id = ?`).get(tenantId, tenantId);
  if (!v) return { metas: [], lineas: {}, proyectos: [] };
  const a = JSON.parse(v.data_json);
  return { metas: a.metas || [], lineas: a.lineas || {}, proyectos: a.proyectos || [], formato: a.formato || 'anexo' };
}

export function listar(db, ctx) {
  const tenantId = ctx.tenant.id;
  const filas = db.prepare(`SELECT p.*, u.nombre AS actualizado_por_nombre FROM proyectos p LEFT JOIN users u ON u.id = p.actualizado_por
    WHERE p.tenant_id = ? ORDER BY p.actualizado_en DESC`).all(tenantId).map(aFila);
  const anexo = delAnexo(db, tenantId);
  const registrados = new Set(filas.map((p) => p.bpin).filter(Boolean));
  const pendientes = anexo.proyectos.filter((x) => !registrados.has(x.bpin))
    .map((x) => ({ bpin: x.bpin, nombre: x.n, sector: x.sec, linea: x.l, responsable: x.resp, territorio: x.terr, estado: x.est }));
  return {
    proyectos: filas.map((p) => ({ ...p, arbol: undefined, tieneArbol: !!(p.arbol && p.arbol.problema), puedeEditar: puedeEditar(ctx, p) })),
    pendientes, lineas: anexo.lineas, estados: ESTADOS, territorios: TERRITORIOS,
    puedeCrear: puede(ctx.roles, 'proyecto.crear'), alcance: total(ctx.roles) ? 'municipio' : (ctx.user.dependencia || ''),
  };
}

export function crear(db, ctx, body) {
  if (!puede(ctx.roles, 'proyecto.crear')) throw new ErrorUsuario('Su rol no puede registrar proyectos.', 403);
  const d = limpiar(body || {}, false);
  if (!total(ctx.roles)) {
    if (!ctx.user.dependencia) throw new ErrorUsuario('Su usuario no tiene dependencia asignada. Pida al administrador que la configure.', 403);
    d.dependencia = ctx.user.dependencia;     // la secretaría registra a nombre de su dependencia
  }
  bpinLibre(db, ctx.tenant.id, d.bpin, 0);
  const origen = ['Anexo 1', 'MGA (XML)'].includes(body && body.origen) ? body.origen : 'Manual';
  const cols = Object.keys(d);
  const r = db.prepare(`INSERT INTO proyectos (tenant_id, ${cols.join(', ')}, origen, creado_por, actualizado_por) VALUES (?, ${cols.map(() => '?').join(', ')}, ?, ?, ?)`)
    .run(ctx.tenant.id, ...cols.map((c) => d[c]), origen, ctx.user.id, ctx.user.id);
  return obtener(db, ctx.tenant.id, Number(r.lastInsertRowid));
}

function exigirEdicion(ctx, p) {
  if (!puedeEditar(ctx, p)) throw new ErrorUsuario(puede(ctx.roles, 'proyecto.editar')
    ? 'Solo puede modificar proyectos de su dependencia (' + (ctx.user.dependencia || 'sin dependencia') + ').'
    : 'Su rol no puede modificar proyectos.', 403);
}

function guardar(db, ctx, id, cambios) {
  const cols = Object.keys(cambios);
  db.prepare(`UPDATE proyectos SET ${cols.map((c) => c + ' = ?').join(', ')}, actualizado_por = ?, actualizado_en = ? WHERE id = ? AND tenant_id = ?`)
    .run(...cols.map((c) => cambios[c]), ctx.user.id, new Date().toISOString(), Number(id), ctx.tenant.id);
}

// Devuelve {proyecto, diff} — diff = {campo: [antes, después]} para la bitácora de auditoría
export function editar(db, ctx, id, body) {
  const p = obtener(db, ctx.tenant.id, id);
  exigirEdicion(ctx, p);
  if (registradoP(db, p.id)) throw new ErrorUsuario(BLOQ, 409);
  const d = limpiar(body || {}, true);
  if (!total(ctx.roles)) delete d.dependencia;             // la secretaría no puede pasar el proyecto a otra dependencia
  if ('bpin' in d) bpinLibre(db, ctx.tenant.id, d.bpin, p.id);
  const actual = db.prepare('SELECT * FROM proyectos WHERE id = ?').get(p.id);
  const diff = {};
  for (const c of Object.keys(d)) if ((actual[c] ?? '') !== (d[c] ?? '')) diff[c] = [actual[c], d[c]];
  if (Object.keys(diff).length) guardar(db, ctx, p.id, Object.fromEntries(Object.keys(diff).map((c) => [c, d[c]])));
  return { proyecto: obtener(db, ctx.tenant.id, p.id), diff };
}

export function cambiarEstado(db, ctx, id, estado) {
  const p = obtener(db, ctx.tenant.id, id);
  if (!puede(ctx.roles, 'proyecto.viabilizar')) exigirEdicion(ctx, p);   // el viabilizador cambia el estado sin editar datos
  if (!ESTADOS.includes(estado)) throw new ErrorUsuario('Estado inválido.');
  if (!puede(ctx.roles, 'proyecto.viabilizar') && (!ESTADOS_SECRETARIA.includes(estado) || !ESTADOS_SECRETARIA.includes(p.estado)))
    throw new ErrorUsuario('Solo Planeación puede viabilizar, aprobar o cambiar proyectos ya viabilizados.', 403);
  // El cambio de estado no reabre el VoBo del registro (no toca actualizado_en)
  if (estado !== p.estado) db.prepare('UPDATE proyectos SET estado = ? WHERE id = ? AND tenant_id = ?').run(estado, p.id, ctx.tenant.id);
  return { proyecto: obtener(db, ctx.tenant.id, p.id), antes: p.estado };
}

// Igual que cleanTree() del prototipo, con límites de tamaño
function limpiarArbol(t) {
  const s = (x, max = 600) => String(x || '').replace(/\s+/g, ' ').trim().slice(0, max);
  const lista = (L) => (Array.isArray(L) ? L : []).slice(0, 15)
    .map((x) => ({ t: s(x && x.t), ind: (Array.isArray(x && x.ind) ? x.ind : []).slice(0, 10).map((y) => s(y)).filter(Boolean) }))
    .filter((x) => x.t || x.ind.length);
  return { problema: s(t && t.problema, 800), descripcion: String((t && t.descripcion) || '').trim().slice(0, 4000), causas: lista(t && t.causas), efectos: lista(t && t.efectos) };
}

export function guardarArbol(db, ctx, id, arbol) {
  const p = obtener(db, ctx.tenant.id, id);
  exigirEdicion(ctx, p);
  if (registradoP(db, p.id)) throw new ErrorUsuario(BLOQ, 409);
  const t = limpiarArbol(arbol);
  if (!t.problema) throw new ErrorUsuario('Escribe el problema central antes de guardar.');
  guardar(db, ctx, p.id, { arbol_json: JSON.stringify(t) });
  return { proyecto: obtener(db, ctx.tenant.id, p.id), resumen: { causas: t.causas.length, efectos: t.efectos.length } };
}

export function guardarBitacora(db, ctx, id, texto) {
  const p = obtener(db, ctx.tenant.id, id);
  exigirEdicion(ctx, p);
  const b = String(texto || '').slice(0, 10000);
  db.prepare('UPDATE proyectos SET bitacora = ? WHERE id = ? AND tenant_id = ?').run(b, p.id, ctx.tenant.id);   // notas de seguimiento: no reabren el VoBo
  return obtener(db, ctx.tenant.id, p.id);
}

export function eliminar(db, ctx, id) {
  if (!puede(ctx.roles, 'proyecto.eliminar')) throw new ErrorUsuario('Solo Planeación puede eliminar proyectos del banco.', 403);
  const p = obtener(db, ctx.tenant.id, id);
  db.prepare('DELETE FROM proyectos WHERE id = ? AND tenant_id = ?').run(p.id, ctx.tenant.id);
  return p;
}

// Ficha completa: datos + metas del PDM vinculadas por BPIN + seguimiento PIIP del último mes
// Suma de los registros actividad × fuente: definitivo de todos y compromisos/obligaciones/pagos del último mes con datos
function ultimoCorte(fuentes, vigencia) {
  if (!fuentes.length) return null;
  let k = 0;
  for (const f of fuentes) for (const [v, ms] of Object.entries(f.meses || {})) if (!vigencia || +v === vigencia) for (const [m, x] of Object.entries(ms)) if (['compromisos', 'obligaciones', 'pagos'].some((c) => x[c] != null)) k = Math.max(k, +v * 100 + +m);
  const out = { definitivo: fuentes.reduce((s, f) => s + (f.definitivo || 0), 0), registros: fuentes.length, compromisos: null, obligaciones: null, pagos: null, corte: null };
  if (k) {
    const v = Math.floor(k / 100), m = k % 100;
    out.corte = CORE.MESES[m - 1] + ' ' + v; out.compromisos = 0; out.obligaciones = 0; out.pagos = 0;
    for (const f of fuentes) { const x = f.meses && f.meses[v] && f.meses[v][m]; if (x) { out.compromisos += x.compromisos || 0; out.obligaciones += x.obligaciones || 0; out.pagos += x.pagos || 0; } }
  }
  return out;
}

// vigencia: definitivo, seguimiento y programación de la meta de ESA vigencia (por defecto, la última con datos)
export function ficha(db, ctx, id, vigenciaPedida) {
  const p = obtener(db, ctx.tenant.id, id);
  const anexo = delAnexo(db, ctx.tenant.id);
  const vigencia = vigenciaValida(vigenciaPedida) || vigenciaPorDefecto(db, ctx.tenant.id);
  const cadena = CAD.leerCadena(db, ctx.tenant.id, p.id, p.bpin, vigencia);
  // Metas que atiende: las del plan que traen su BPIN (Anexo 1) y las homologadas con sus productos (plan departamental o a mano)
  const homol = {};
  cadena.productos.forEach((x) => { if (x.homologacion && x.homologacion.key) (homol[x.homologacion.key] = homol[x.homologacion.key] || []).push(x); });
  const metas = anexo.metas.filter((m) => (p.bpin && (m.b || []).includes(p.bpin)) || homol[m.k]).map((m) => {
    const c = CORE.metaCalc(m, {});
    const ej = ultimoCorte((homol[m.k] || []).flatMap((x) => x.actividades.flatMap((a) => a.fuentes)), vigencia);
    const propia = vigencia === 2026 && anexo.formato !== 'pdd';
    return { m: m.m, i: m.i, p: m.p, c: m.c, p26: programado(m, vigencia), a26: propia ? c.a26 : null, fis26: propia ? c.fis26 : null, fin26: propia ? c.fin26 : null, rez: c.rez, i26: invertido(m, vigencia), mc: m.mc, r: m.r,
      vinculo: homol[m.k] ? 'Homologada: ' + homol[m.k].map((x) => x.codigoCatalogo || x.nombre.slice(0, 40)).join(', ') : 'BPIN en el plan', ej, sinProgramacion: !(m.p24 || m.p25 || m.p26 || m.p27) };
  });
  const deAnexo = p.bpin ? anexo.proyectos.find((x) => x.bpin === p.bpin) : null;
  const propio = ultimoCorte(cadena.productos.flatMap((x) => x.actividades.flatMap((a) => a.fuentes)), vigencia);
  let piip = null;
  const v = p.bpin ? vistaPiip(db, ctx.tenant.id, '') : null;
  if (v) { const b = v.bpins.find((x) => x.b === p.bpin); if (b) piip = { periodoNombre: v.periodoNombre, ...b, inds: Object.values(b.inds) }; }
  return {
    proyecto: p, vigencia, vigencias: cuatrienio(vigencia), metas, piip, lineas: anexo.lineas, estados: ESTADOS, territorios: TERRITORIOS,
    cadena, metasPdm: CAD.metasOpciones(anexo, p.bpin), ejecucionBanco: propio,
    vobo: { registro: VB.estadoRegistro(db, ctx.tenant.id, p), meses: VB.estadoMeses(db, ctx.tenant.id, p.id), puedeDar: puede(ctx.roles, 'vobo.dar') },
    banco: deAnexo && vigencia === 2026 ? { pd: deAnexo.pd, comp: deAnexo.comp, pag: deAnexo.pag } : null,
    permisos: { editar: puedeEditar(ctx, p), homologar: CAD.puedeHomologar(ctx, p), ejecucion: CAD.puedeEjecucion(ctx, p), viabilizar: puede(ctx.roles, 'proyecto.viabilizar'), eliminar: puede(ctx.roles, 'proyecto.eliminar'),
      estadosPermitidos: puede(ctx.roles, 'proyecto.viabilizar') ? ESTADOS : (ESTADOS_SECRETARIA.includes(p.estado) ? ESTADOS_SECRETARIA : []) },
  };
}

// ---- Importar ficha desde el XML de la MGA (ProjectSummary) ----
// Paso 1: leer el XML y mostrar qué se va a registrar (no guarda nada)
export function previsualizarMga(db, ctx, leido) {
  const { datos, arbol, productos, info } = leido;
  const avisos = [];
  if (info.entidadDane && info.entidadDane !== ctx.tenant.codigo_dane)
    avisos.push('El proyecto es de la entidad ' + (info.entidad || '') + ' (código ' + info.entidadDane + ') y este municipio tiene código DANE ' + ctx.tenant.codigo_dane + '. Verifica que sea el archivo correcto.');
  if (!datos.bpin) avisos.push('El XML no trae BPIN; la ficha quedará sin BPIN hasta que lo registres.');
  if (info.estadoMga) avisos.push('Estado en la MGA/PIIP: ' + info.estadoMga + '. El estado en el banco lo define Planeación.');
  let existente = null;
  if (datos.bpin) {
    const r = db.prepare('SELECT id, nombre, dependencia FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(ctx.tenant.id, datos.bpin);
    if (r) existente = { id: r.id, nombre: r.nombre, puedeEditar: puedeEditar(ctx, r) };
  }
  if (existente) avisos.push('Ya existe una ficha con el BPIN ' + datos.bpin + ' («' + existente.nombre + '»). Puedes actualizarla con los datos del XML.');
  return { datos, arbol, productos, info, avisos, existente };
}

// Paso 2: crear la ficha o actualizar la existente con lo que el usuario revisó
export function aplicarMga(db, ctx, body) {
  const datos = body && body.datos ? body.datos : {};
  const arbol = limpiarArbol(body && body.arbol);
  const productos = CAD.limpiarCadena(body && body.productos);
  return tx(db, () => {
    let p, diff = null, creado = false;
    if (body && body.id) {
      const r = editar(db, ctx, body.id, datos);        // valida permisos y dependencia
      p = r.proyecto; diff = r.diff;
    } else {
      p = crear(db, ctx, { ...datos, origen: 'MGA (XML)' });
      creado = true;
    }
    const extra = { productos_json: null };
    if (arbol.problema) extra.arbol_json = JSON.stringify(arbol);
    guardar(db, ctx, p.id, extra);
    CAD.guardarCadena(db, ctx.tenant.id, p.id, productos);
    const actividades = productos.reduce((s, x) => s + x.actividades.length, 0);
    return { proyecto: obtener(db, ctx.tenant.id, p.id), creado, diff, resumen: { causas: arbol.causas.length, efectos: arbol.efectos.length, productos: productos.length, actividades } };
  });
}

// ---- Cadena de valor: homologación de metas y ejecución mensual ----
export function homologarProducto(db, ctx, id, productoId, metaKey, transcripcion) {
  const p = obtener(db, ctx.tenant.id, id);
  return CAD.homologar(db, ctx, p, productoId, metaKey || null, delAnexo(db, ctx.tenant.id), transcripcion);
}
export function agregarFuente(db, ctx, id, actividadId, body) {
  const p = obtener(db, ctx.tenant.id, id);
  return tx(db, () => CAD.guardarFuente(db, ctx, p, actividadId, body || {}));
}
export function editarFuente(db, ctx, id, fuenteId, body) {
  const p = obtener(db, ctx.tenant.id, id);
  const f = db.prepare('SELECT actividad_id FROM actividad_fuentes WHERE id = ? AND tenant_id = ? AND proyecto_id = ?').get(Number(fuenteId), ctx.tenant.id, p.id);
  if (!f) throw new ErrorUsuario('Fuente no encontrada.', 404);
  return tx(db, () => {
    const r = CAD.guardarFuente(db, ctx, p, f.actividad_id, body || {}, fuenteId);
    r.llenados = CAD.aplicarSapAFuente(db, ctx.tenant.id, Number(fuenteId));   // si cambió el PEP, traer lo del sistema financiero
    return r;
  });
}
export function quitarFuente(db, ctx, id, fuenteId) {
  const p = obtener(db, ctx.tenant.id, id);
  return CAD.quitarFuente(db, ctx, p, fuenteId);
}
export function ejecucionFuente(db, ctx, id, fuenteId, vigencia, meses) {
  const p = obtener(db, ctx.tenant.id, id);
  return tx(db, () => CAD.guardarEjecucion(db, ctx, p, fuenteId, vigencia, meses));
}

export function darVobo(db, ctx, id, body) {
  const p = obtener(db, ctx.tenant.id, id);
  return VB.dar(db, ctx, p, body || {});
}
