// Registro y actualización de proyectos: estructura de la cadena de valor para mantenerla al día.
//   Proyecto (nombre, objetivo general)
//     → objetivos específicos
//         → productos (= metas: cantidad, unidad, indicador)
//             → actividades (etapa, costo)
// Es el módulo «hermano» del seguimiento: el seguimiento muestra compromisos, obligaciones y pagos;
// este muestra y actualiza QUÉ es el proyecto. Cada cambio queda en la auditoría con su valor anterior
// y el nuevo, y reabre el visto bueno del registro (igual que cualquier edición de la ficha).
import { ErrorUsuario } from './servicios.js';
import { puede } from './permisos.js';
import { tx } from './db.js';
import { puedeEditar, delAnexo } from './proyectos.js';
import { CORE } from './importar.js';
import { vigenciaValida, vigenciaPorDefecto, cuatrienio, programado } from './vigencias.js';
import { puedeEjecucion, puedeHomologar } from './cadena.js';

const ahora = () => new Date().toISOString();
const txt = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const norm = (s) => txt(s, 2000).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const LARGO = { nombreProyecto: 300, objetivo: 2000, objetivoEspecifico: 600, nombre: 400, unidad: 160, indicador: 400, etapa: 60 };
const ETAPAS = ['Preinversión', 'Inversión', 'Operación'];
// Campos de la tarea en el sistema financiero PPM (pestaña «Datos Plan de Desarrollo» y «Datos básicos»): campo de la API → [columna, largo, valores permitidos]
export const CAMPOS_TAREA = {
  numeroTarea: ['sap_numero', 20], clasificacion: ['sap_clasificacion', 10], estadoTarea: ['sap_status', 40],
  fechaInicio: ['fecha_inicio', 10], fechaFin: ['fecha_fin', 10],
  pep: ['pep', 60], ccpet: ['ccpet', 40], politicaPublica: ['politica_publica', 2, ['SI', 'NO']], tipoGasto: ['tipo_gasto', 3, ['FBK', 'GO']],
  pasivoExigible: ['pasivo_exigible', 60], gastoSocial: ['gasto_social', 60], presupuestoParticipativo: ['presupuesto_participativo', 60],
  tipoInversion: ['tipo_inversion', 60], trazador01: ['trazador_01', 120], trazador02: ['trazador_02', 120], trazador03: ['trazador_03', 120],
  trazador04: ['trazador_04', 120], trazador05: ['trazador_05', 120],
};
// Lo que la revisión exige completar en el sistema financiero (hallazgo «Completar los campos de información»); la meta y la fuente/fondo se revisan aparte
const OBLIGATORIOS = [['costo', 'Costo actividad'], ['ccpet', 'Tipo de gasto CCPET'], ['tipo_gasto', 'Gasto FBK/GO'], ['gasto_social', 'Gasto social']];

function numero(v, campo) {
  if (v === '' || v == null) return null;
  if (typeof v === 'string' && !/^[\d\s$.,]+$/.test(v.trim())) throw new ErrorUsuario('El valor de «' + campo + '» no es válido.');
  const n = typeof v === 'number' ? v : CORE.num(String(v).replace(/\s/g, ''));
  if (!Number.isFinite(n) || n < 0 || n > 1e15) throw new ErrorUsuario('El valor de «' + campo + '» no es válido.');
  return n;
}

function proyecto(db, ctx, id) {
  const p = db.prepare('SELECT * FROM proyectos WHERE id = ? AND tenant_id = ?').get(Number(id), ctx.tenant.id);
  if (!p) throw new ErrorUsuario('Proyecto no encontrado.', 404);
  return p;
}
function exigir(ctx, p) {
  if (!puedeEditar(ctx, p)) throw new ErrorUsuario('Su rol no puede actualizar este proyecto.', 403);
}
// ¿El registro del proyecto ya fue aprobado (visto bueno del registro)? Desde entonces la estructura queda bloqueada
export const registrado = (db, proyectoId) => !!db.prepare("SELECT 1 FROM vobos WHERE proyecto_id = ? AND tipo = 'registro' AND decision = 'aprobado' LIMIT 1").get(Number(proyectoId));
const MSG_BLOQ = 'El proyecto ya fue registrado: lo registrado no se modifica. Solo se pueden adicionar actividades o fuentes nuevas.';
function exigirSinRegistro(db, p) { if (registrado(db, p.id)) throw new ErrorUsuario(MSG_BLOQ, 409); }
function tocar(db, ctx, p) {
  db.prepare('UPDATE proyectos SET actualizado_por = ?, actualizado_en = ? WHERE id = ?').run(ctx.user.id, ahora(), p.id);
}
function producto(db, p, pid) {
  const r = db.prepare('SELECT * FROM proyecto_productos WHERE id = ? AND proyecto_id = ?').get(Number(pid), p.id);
  if (!r) throw new ErrorUsuario('Producto no encontrado.', 404);
  return r;
}
function actividad(db, p, aid) {
  const r = db.prepare('SELECT * FROM proyecto_actividades WHERE id = ? AND proyecto_id = ?').get(Number(aid), p.id);
  if (!r) throw new ErrorUsuario('Actividad no encontrada.', 404);
  return r;
}
// Diferencias {campo: [antes, después]} entre una fila y los valores nuevos (solo campos presentes)
function diferencias(fila, nuevos) {
  const d = {};
  for (const [k, v] of Object.entries(nuevos)) if ((fila[k] ?? null) !== (v ?? null)) d[k] = [fila[k] ?? null, v ?? null];
  return d;
}
function actualizar(db, tabla, id, cambios) {
  const cols = Object.keys(cambios);
  if (!cols.length) return;
  db.prepare('UPDATE ' + tabla + ' SET ' + cols.map((c) => c + ' = ?').join(', ') + ' WHERE id = ?').run(...cols.map((c) => cambios[c][1]), id);
}

// ---- Lista: todos los proyectos con el tamaño de su cadena de valor ----
export function listar(db, ctx) {
  const filas = db.prepare(`SELECT p.id, p.bpin, p.codigo_pi, p.nombre, p.dependencia, p.estado, p.objetivo, p.actualizado_en,
      (SELECT COUNT(DISTINCT CASE WHEN TRIM(x.objetivo_especifico) <> '' THEN x.objetivo_especifico END) FROM proyecto_productos x WHERE x.proyecto_id = p.id) AS objetivos,
      (SELECT COUNT(*) FROM proyecto_productos x WHERE x.proyecto_id = p.id) AS productos,
      (SELECT COUNT(*) FROM proyecto_actividades x WHERE x.proyecto_id = p.id) AS actividades,
      (SELECT COALESCE(SUM(x.costo), 0) FROM proyecto_actividades x WHERE x.proyecto_id = p.id) AS costo
    FROM proyectos p WHERE p.tenant_id = ? ORDER BY p.nombre`).all(ctx.tenant.id);
  return {
    proyectos: filas.map((r) => ({ id: r.id, bpin: r.bpin, codigoPi: r.codigo_pi || '', nombre: r.nombre, dependencia: r.dependencia, estado: r.estado,
      tieneObjetivo: !!txt(r.objetivo, 1), objetivos: r.objetivos, productos: r.productos, actividades: r.actividades, costo: r.costo, actualizadoEn: r.actualizado_en,
      editable: puedeEditar(ctx, { dependencia: r.dependencia }) })),
  };
}

// ---- Estructura de un proyecto: objetivo general → objetivos específicos → productos (metas) → actividades ----
export function vista(db, ctx, id, vigenciaPedida) {
  const p = proyecto(db, ctx, id);
  const vigencia = vigenciaValida(vigenciaPedida) || vigenciaPorDefecto(db, ctx.tenant.id);
  // Fuentes de cada actividad: una fila por actividad × fuente (si la fuente cambia, la actividad se repite),
  // con el valor definitivo de la vigencia (presupuesto detallado, ejecución presupuestal o manual) y el último corte del año
  const fts = db.prepare(`SELECT f.*, d.definitivo AS def_vig, d.origen AS def_origen,
      (SELECT e.mes FROM fuente_ejecucion e WHERE e.fuente_id = f.id AND e.vigencia = ? ORDER BY e.mes DESC LIMIT 1) AS ult_mes
    FROM actividad_fuentes f LEFT JOIN fuente_definitivo d ON d.fuente_id = f.id AND d.vigencia = ?
    WHERE f.proyecto_id = ? ORDER BY f.id`).all(vigencia, vigencia, p.id);
  const corte = db.prepare('SELECT compromisos, obligaciones, pagos, origen FROM fuente_ejecucion WHERE fuente_id = ? AND vigencia = ? AND mes = ?');
  // Vigencias en que cada actividad tiene valor (definitivo o ejecución): como en el sistema financiero, cada tarea pertenece a una vigencia
  const vigsAct = new Map();
  db.prepare(`SELECT f.actividad_id AS a, d.vigencia AS v FROM fuente_definitivo d JOIN actividad_fuentes f ON f.id = d.fuente_id WHERE f.proyecto_id = ?
    UNION SELECT f.actividad_id, e.vigencia FROM fuente_ejecucion e JOIN actividad_fuentes f ON f.id = e.fuente_id WHERE f.proyecto_id = ?`).all(p.id, p.id)
    .forEach((r) => { if (!vigsAct.has(r.a)) vigsAct.set(r.a, new Set()); vigsAct.get(r.a).add(r.v); });
  const fuentesDe = (aid) => fts.filter((f) => f.actividad_id === aid).map((f) => {
    const c = f.ult_mes ? corte.get(f.id, vigencia, f.ult_mes) : null;
    return { id: f.id, elemento: f.codigo_elemento, codigo: f.fuente_codigo, nombre: f.fuente_nombre, pep: f.pep, adicion: f.tipo === 'adicion', observacion: f.observacion || '', ccpet: f.ccpet_codigo || '', bloqueada: !!f.bloqueada,
      definitivo: f.def_vig, origen: f.def_origen || '', mes: f.ult_mes || null,
      compromisos: c ? c.compromisos : null, obligaciones: c ? c.obligaciones : null, pagos: c ? c.pagos : null, origenEjecucion: c ? c.origen : '' };
  });
  const prods = db.prepare('SELECT * FROM proyecto_productos WHERE proyecto_id = ? ORDER BY en_mga DESC, orden, id').all(p.id);
  const acts = db.prepare(`SELECT a.*, (SELECT COUNT(*) FROM actividad_fuentes f WHERE f.actividad_id = a.id) AS fuentes
    FROM proyecto_actividades a WHERE a.proyecto_id = ? ORDER BY a.en_mga DESC, a.orden, a.id`).all(p.id);
  // Plan de desarrollo vigente: para mostrar al lado de cada producto la meta que homologa (y sugerir las que comparten código de producto)
  const anexo = delAnexo(db, ctx.tenant.id);
  const metaPorKey = new Map((anexo.metas || []).map((m) => [m.k, m]));
  const metaPlan = (x) => {
    if (!x.meta_key && !x.meta_texto && !x.meta_transcripcion) return null;
    const m = x.meta_key ? metaPorKey.get(x.meta_key) : null;
    const linea = x.meta_linea || (m && m.l) || '';
    return { key: x.meta_key || null, codigoProducto: x.meta_codigo || (m && m.c) || '', texto: x.meta_texto || '', transcripcion: x.meta_transcripcion || '',
      linea, lineaNombre: (anexo.lineas || {})[linea] || '', programa: m ? m.p : '', indicador: m ? m.i : '', enPlanVigente: !!m || !x.meta_key,
      // Cantidades de la meta en el plan: línea base, meta del cuatrienio y lo programado en la vigencia
      lineaBase: m && m.lb != null ? m.lb : null, metaCuatrienio: m && m.mc != null ? m.mc : null, programadaVigencia: m ? programado(m, vigencia) : null,
      coincideCatalogo: !!(x.codigo_catalogo && (x.meta_codigo || (m && m.c)) === x.codigo_catalogo) };
  };
  const sugeridas = (x) => x.meta_key || !x.codigo_catalogo ? [] : (anexo.metas || []).filter((m) => m.c === x.codigo_catalogo).slice(0, 5).map((m) => ({ key: m.k, codigoProducto: m.c, texto: m.m, linea: m.l }));
  // Comparativo con PIIP: lo rendido en PIIP (último reporte «Proyecto seguimiento actividades acumulado» cargado)
  // frente a lo que trae la ejecución presupuestal en el banco, por actividad
  const piipPer = db.prepare('SELECT periodo FROM piip_periodos WHERE tenant_id = ? ORDER BY periodo DESC LIMIT 1').get(ctx.tenant.id);
  // Si PIIP trae un valor y el banco no, la diferencia es todo lo rendido en PIIP (falta cargar la ejecución en el banco)
  const dif = (a, b) => (b == null ? null : Math.round(((a || 0) - b) * 100) / 100);
  const comparar = (banco, piip) => {
    if (!piip) return null;
    const d = { definitivo: dif(banco.definitivo, piip.vigente), obligaciones: dif(banco.obligaciones, piip.obligado) };
    return { ...d, cuadra: Math.abs(d.definitivo || 0) < 1 && Math.abs(d.obligaciones || 0) < 1 };
  };
  const metasVig = new Map(db.prepare('SELECT m.producto_id AS p, m.meta FROM producto_metas m JOIN proyecto_productos x ON x.id = m.producto_id WHERE x.proyecto_id = ? AND m.vigencia = ?').all(p.id, vigencia).map((r) => [r.p, r.meta]));
  // Elemento PEP sugerido: PI del proyecto (año de registro y consecutivo) + número del producto + orden de la actividad en su producto
  const basePi = p.codigo_banco || p.codigo_pi || (p.bpin ? 'BP-' + p.bpin : 'BP-' + p.id);
  const pepSugerido = (x, a) => basePi + '.' + (x.codigo_catalogo || 'P' + String(prods.indexOf(x) + 1).padStart(2, '0')) + '.' + String(acts.filter((y) => y.producto_id === x.id).indexOf(a) + 1).padStart(2, '0');
  // Lista desplegable de CCPET: los códigos que ya existen en la entidad (presupuestos cargados y actividades)
  const catalogoCcpet = db.prepare(`SELECT codigo, MAX(nombre) AS nombre FROM (
      SELECT ccpet_codigo AS codigo, ccpet_nombre AS nombre FROM actividad_fuentes WHERE tenant_id = ? AND ccpet_codigo <> ''
      UNION ALL SELECT ccpet, '' FROM proyecto_actividades WHERE tenant_id = ? AND ccpet <> '') GROUP BY codigo ORDER BY codigo`).all(ctx.tenant.id, ctx.tenant.id);
  const grupos = new Map();   // objetivo específico (texto) → productos, en el orden en que aparecen
  for (const x of prods) {
    const k = txt(x.objetivo_especifico, LARGO.objetivoEspecifico);
    if (!grupos.has(k)) grupos.set(k, []);
    const actividades = acts.filter((a) => a.producto_id === x.id).map((a) => ({
      id: a.id, nombre: a.nombre, etapa: a.etapa, costo: a.costo, enMga: !!a.en_mga, fuentes: fuentesDe(a.id), quitable: a.fuentes === 0,
      ficha: Object.fromEntries(Object.entries(CAMPOS_TAREA).map(([k, [col]]) => [k, a[col] || ''])),
      vigencia: a.vigencia || null, pepSugerido: pepSugerido(x, a), bloqueada: !!a.bloqueada,
      vigencias: a.vigencia ? [a.vigencia] : [...(vigsAct.get(a.id) || [])].sort(),
      enVigencia: a.vigencia ? a.vigencia === vigencia : (!vigsAct.has(a.id) || vigsAct.get(a.id).has(vigencia)),
      // Campos que faltan para tener la tarea completa en el sistema financiero (incluye la meta del plan, que se hereda del producto, y la fuente/fondo)
      faltantes: OBLIGATORIOS.filter(([col]) => col === 'costo' ? !(a.costo > 0) : !a[col]).map(([, t]) => t)
        .concat(x.meta_key || x.meta_transcripcion ? [] : ['Meta del plan']).concat(a.fuentes ? [] : ['Fuente']),
      piip: a.piip_id || a.piip_vigente != null ? { id: a.piip_id, vigente: a.piip_vigente, obligado: a.piip_obligado } : null }))
      .map((a) => {
        const suma = (k) => a.fuentes.some((f) => f[k] != null) ? a.fuentes.reduce((t, f) => t + (f[k] || 0), 0) : null;
        const banco = { definitivo: suma('definitivo'), compromisos: suma('compromisos'), obligaciones: suma('obligaciones'), pagos: suma('pagos') };
        return { ...a, banco, comparativo: comparar(banco, a.piip) };
      });
    grupos.get(k).push({
      id: x.id, nombre: x.nombre, meta: x.meta, unidad: x.unidad, indicador: x.indicador, costo: x.costo, codigoCatalogo: x.codigo_catalogo, enMga: !!x.en_mga,
      metaPlan: metaPlan(x), sugeridas: sugeridas(x), metaVigencia: metasVig.has(x.id) ? metasVig.get(x.id) : null,
      costoActividades: actividades.reduce((s, a) => s + (a.costo || 0), 0),
      definitivo: actividades.reduce((s, a) => s + a.fuentes.reduce((t, f) => t + (f.definitivo || 0), 0), 0),
      actividades, quitable: actividades.every((a) => a.quitable) && !x.meta_key });
  }
  const objetivos = [...grupos].map(([texto, productos], i) => ({ n: i + 1, texto, productos }));
  const costo = objetivos.reduce((s, o) => s + o.productos.reduce((t, x) => t + x.costoActividades, 0), 0);
  return {
    proyecto: { id: p.id, bpin: p.bpin, codigoPi: p.codigo_pi || '', codigoBanco: p.codigo_banco || '', nombre: p.nombre, objetivo: p.objetivo, dependencia: p.dependencia, estado: p.estado,
      sector: p.sector, territorio: p.territorio, responsable: p.responsable, pobAfectada: p.pob_afectada, pobObjetivo: p.pob_objetivo,
      arbol: (() => { try { return p.arbol_json ? JSON.parse(p.arbol_json) : null; } catch { return null; } })(),
      costoTotal: p.costo_total, costoActividades: costo, actualizadoEn: p.actualizado_en },
    objetivos, etapas: ETAPAS, camposTarea: Object.keys(CAMPOS_TAREA), catalogoCcpet, vigencia, vigencias: cuatrienio(vigencia),
    definitivo: objetivos.reduce((s, o) => s + o.productos.reduce((t, x) => t + x.definitivo, 0), 0),
    resumen: { objetivos: objetivos.filter((o) => o.texto).length, productos: prods.length, actividades: acts.length,
      productosSinActividades: objetivos.flatMap((o) => o.productos).filter((x) => !x.actividades.length).length,
      productosSinMeta: prods.filter((x) => !(x.meta > 0)).length, productosSinHomologar: prods.filter((x) => !x.meta_key && !x.meta_transcripcion).length, sinObjetivoEspecifico: (grupos.get('') || []).length,
      actividadesSinFuente: acts.filter((a) => !a.fuentes).length,
      actividadesIncompletas: objetivos.flatMap((o) => o.productos).flatMap((y) => y.actividades).filter((a) => a.faltantes.length).length,
      piip: (() => { const L = objetivos.flatMap((o) => o.productos).flatMap((x) => x.actividades);
        return { periodo: piipPer ? piipPer.periodo : null, conPiip: L.filter((a) => a.comparativo).length, conDiferencias: L.filter((a) => a.comparativo && !a.comparativo.cuadra).length,
          sinPiip: L.filter((a) => !a.piip).length }; })() },
    editable: puedeEditar(ctx, p), fuentesEditables: puedeEjecucion(ctx, p), homologable: puedeHomologar(ctx, p),
    registroAprobado: !!db.prepare("SELECT 1 FROM vobos WHERE proyecto_id = ? AND tipo = 'registro' AND decision = 'aprobado' LIMIT 1").get(p.id),
    planCargado: !!(anexo.metas || []).length,
    // Opciones para homologar: todas las metas del plan vigente (las del mismo código de producto se ordenan primero en la pantalla)
    metasPlan: puedeHomologar(ctx, p) ? (anexo.metas || []).map((m) => ({ key: m.k, codigoProducto: m.c, texto: m.m, linea: m.l, lineaNombre: (anexo.lineas || {})[m.l] || '', indicador: m.i })) : [],
  };
}

// ---- Nombre y objetivo general ----
export function editarProyecto(db, ctx, id, body) {
  const p = proyecto(db, ctx, id); exigir(ctx, p); exigirSinRegistro(db, p);
  const nuevos = {};
  if ('nombre' in body) { nuevos.nombre = txt(body.nombre, LARGO.nombreProyecto); if (!nuevos.nombre) throw new ErrorUsuario('Escribe el nombre del proyecto.'); }
  if ('objetivo' in body) nuevos.objetivo = txt(body.objetivo, LARGO.objetivo);
  const d = diferencias(p, nuevos);
  if (Object.keys(d).length) tx(db, () => { actualizar(db, 'proyectos', p.id, d); tocar(db, ctx, p); });
  return { proyectoId: p.id, cambios: d };
}

// ---- Objetivo específico: renombrarlo cambia el texto en todos sus productos ----
export function renombrarObjetivo(db, ctx, id, body) {
  const p = proyecto(db, ctx, id); exigir(ctx, p); exigirSinRegistro(db, p);
  const antes = txt(body.antes, LARGO.objetivoEspecifico), despues = txt(body.despues, LARGO.objetivoEspecifico);
  if (!despues) throw new ErrorUsuario('Escribe el objetivo específico.');
  const ids = db.prepare('SELECT id, objetivo_especifico FROM proyecto_productos WHERE proyecto_id = ?').all(p.id)
    .filter((x) => txt(x.objetivo_especifico, LARGO.objetivoEspecifico) === antes).map((x) => x.id);
  if (!ids.length) throw new ErrorUsuario('Ese objetivo específico ya no existe; recarga la página.', 409);
  if (antes !== despues) tx(db, () => {
    const u = db.prepare('UPDATE proyecto_productos SET objetivo_especifico = ? WHERE id = ?');
    ids.forEach((x) => u.run(despues, x));
    tocar(db, ctx, p);
  });
  return { proyectoId: p.id, antes, despues, productos: ids.length };
}

// ---- Productos (cada producto es una meta: cantidad + unidad + indicador) ----
function datosProducto(body) {
  const d = {};
  if ('nombre' in body) { d.nombre = txt(body.nombre, LARGO.nombre); if (!d.nombre) throw new ErrorUsuario('Escribe el nombre del producto.'); }
  if ('objetivoEspecifico' in body) d.objetivo_especifico = txt(body.objetivoEspecifico, LARGO.objetivoEspecifico);
  if ('meta' in body) d.meta = numero(body.meta, 'meta');
  if ('unidad' in body) d.unidad = txt(body.unidad, LARGO.unidad);
  if ('indicador' in body) d.indicador = txt(body.indicador, LARGO.indicador);
  return d;
}
export function crearProducto(db, ctx, id, body) {
  const p = proyecto(db, ctx, id); exigir(ctx, p); exigirSinRegistro(db, p);
  const d = datosProducto({ nombre: '', ...body });
  const orden = (db.prepare('SELECT COALESCE(MAX(orden), -1) + 1 AS o FROM proyecto_productos WHERE proyecto_id = ?').get(p.id) || {}).o || 0;
  let nuevo;
  tx(db, () => {
    // en_mga = 0: el producto se creó en el banco, no viene del XML de la MGA (la próxima importación lo empareja si coincide)
    const r = db.prepare(`INSERT INTO proyecto_productos (tenant_id, proyecto_id, orden, nombre, unidad, meta, indicador, objetivo_especifico, en_mga)
      VALUES (?,?,?,?,?,?,?,?,0)`).run(ctx.tenant.id, p.id, orden, d.nombre, d.unidad || '', d.meta ?? null, d.indicador || '', d.objetivo_especifico || '');
    nuevo = Number(r.lastInsertRowid);
    tocar(db, ctx, p);
  });
  return { proyectoId: p.id, id: nuevo, despues: d };
}
export function editarProducto(db, ctx, id, pid, body) {
  const p = proyecto(db, ctx, id); exigir(ctx, p); exigirSinRegistro(db, p);
  const x = producto(db, p, pid);
  const d = diferencias(x, datosProducto(body));
  if (Object.keys(d).length) tx(db, () => { actualizar(db, 'proyecto_productos', x.id, d); tocar(db, ctx, p); });
  return { proyectoId: p.id, id: x.id, cambios: d };
}
export function quitarProducto(db, ctx, id, pid) {
  const p = proyecto(db, ctx, id); exigir(ctx, p); exigirSinRegistro(db, p);
  const x = producto(db, p, pid);
  if (x.meta_key) throw new ErrorUsuario('El producto está homologado con una meta del plan; quita primero la homologación.', 409);
  const conFuentes = db.prepare('SELECT COUNT(*) AS n FROM actividad_fuentes f JOIN proyecto_actividades a ON a.id = f.actividad_id WHERE a.producto_id = ?').get(x.id).n;
  if (conFuentes) throw new ErrorUsuario('El producto tiene actividades con fuentes de financiación; no se puede quitar.', 409);
  if (db.prepare('SELECT 1 FROM producto_ejecucion WHERE producto_id = ? LIMIT 1').get(x.id)) throw new ErrorUsuario('El producto tiene ejecución registrada; no se puede quitar.', 409);
  const acts = db.prepare('SELECT nombre FROM proyecto_actividades WHERE producto_id = ?').all(x.id).map((a) => a.nombre);
  tx(db, () => { db.prepare('DELETE FROM proyecto_productos WHERE id = ?').run(x.id); tocar(db, ctx, p); });
  return { proyectoId: p.id, id: x.id, antes: { nombre: x.nombre, meta: x.meta, unidad: x.unidad, actividades: acts } };
}

// ---- Actividades ----
function datosActividad(body) {
  const d = {};
  if ('nombre' in body) { d.nombre = txt(body.nombre, LARGO.nombre); if (!d.nombre) throw new ErrorUsuario('Escribe el nombre de la actividad.'); }
  if ('etapa' in body) { d.etapa = txt(body.etapa, LARGO.etapa); if (d.etapa && !ETAPAS.includes(d.etapa)) throw new ErrorUsuario('Etapa inválida.'); }
  if ('costo' in body) d.costo = numero(body.costo, 'costo');
  for (const [k, [col, max, valores]] of Object.entries(CAMPOS_TAREA)) {
    if (!(k in body)) continue;
    let v = txt(body[k], max);
    if (k === 'numeroTarea') v = v.replace(/\D/g, '');
    if (k === 'ccpet' && v && !/^[\d.]+$/.test(v)) throw new ErrorUsuario('El tipo de gasto CCPET solo lleva números y puntos (p. ej. 2320202009).');
    if ((k === 'fechaInicio' || k === 'fechaFin') && v && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new ErrorUsuario('Fecha inválida (use AAAA-MM-DD).');
    if (valores) { v = v.toUpperCase(); if (v && !valores.includes(v)) throw new ErrorUsuario('Valor no permitido en «' + k + '»: use ' + valores.join(' o ') + '.'); }
    d[col] = v;
  }
  if (d.fecha_inicio && d.fecha_fin && d.fecha_fin < d.fecha_inicio) throw new ErrorUsuario('La fecha final es anterior a la inicial.');
  return d;
}
export function crearActividad(db, ctx, id, pid, body) {
  const p = proyecto(db, ctx, id); exigir(ctx, p);
  const x = producto(db, p, pid);
  const d = datosActividad({ nombre: '', ...body });
  const orden = (db.prepare('SELECT COALESCE(MAX(orden), -1) + 1 AS o FROM proyecto_actividades WHERE producto_id = ?').get(x.id) || {}).o || 0;
  let nuevo;
  tx(db, () => {
    const r = db.prepare(`INSERT INTO proyecto_actividades (tenant_id, proyecto_id, producto_id, orden, nombre, etapa, costo, en_mga, vigencia)
      VALUES (?,?,?,?,?,?,?,0,?)`).run(ctx.tenant.id, p.id, x.id, orden, d.nombre, d.etapa || '', d.costo ?? null, vigenciaValida(body.vigencia));
    nuevo = Number(r.lastInsertRowid);
    const extra = Object.fromEntries(Object.entries(d).filter(([k]) => !['nombre', 'etapa', 'costo'].includes(k)).map(([k, v]) => [k, [null, v]]));
    actualizar(db, 'proyecto_actividades', nuevo, extra);
    tocar(db, ctx, p);
  });
  return { proyectoId: p.id, id: nuevo, producto: x.nombre, despues: d };
}
export function editarActividad(db, ctx, id, aid, body) {
  const p = proyecto(db, ctx, id); exigir(ctx, p);
  const a = actividad(db, p, aid);
  if (a.bloqueada) throw new ErrorUsuario(MSG_BLOQ, 409);
  const d = diferencias(a, datosActividad(body));
  if ('productoId' in body && Number(body.productoId) !== a.producto_id) {
    const destino = producto(db, p, body.productoId);   // mover la actividad a otro producto del mismo proyecto
    d.producto_id = [a.producto_id, destino.id];
  }
  if (Object.keys(d).length) tx(db, () => {
    actualizar(db, 'proyecto_actividades', a.id, d);
    if (d.pep && d.pep[1]) db.prepare("UPDATE actividad_fuentes SET pep = ? WHERE actividad_id = ? AND pep = ''").run(d.pep[1], a.id);
    tocar(db, ctx, p);
  });
  return { proyectoId: p.id, id: a.id, cambios: d };
}
export function quitarActividad(db, ctx, id, aid) {
  const p = proyecto(db, ctx, id); exigir(ctx, p);
  const a = actividad(db, p, aid);
  if (a.bloqueada) throw new ErrorUsuario(MSG_BLOQ, 409);
  if (db.prepare('SELECT 1 FROM actividad_fuentes WHERE actividad_id = ? LIMIT 1').get(a.id))
    throw new ErrorUsuario('La actividad tiene fuentes de financiación (y posiblemente ejecución); no se puede quitar.', 409);
  tx(db, () => { db.prepare('DELETE FROM proyecto_actividades WHERE id = ?').run(a.id); tocar(db, ctx, p); });
  return { proyectoId: p.id, id: a.id, antes: { nombre: a.nombre, etapa: a.etapa, costo: a.costo } };
}

export const puedeVer = (ctx) => puede(ctx.roles, 'proyecto.ver');

// ---- Ejecución vs PIIP: lo que trae la ejecución presupuestal en el banco frente a lo rendido en PIIP, por proyecto y actividad ----
export function ejecucionVsPiip(db, ctx, vigenciaPedida) {
  const vigencia = vigenciaValida(vigenciaPedida) || vigenciaPorDefecto(db, ctx.tenant.id);
  const per = db.prepare('SELECT periodo FROM piip_periodos WHERE tenant_id = ? ORDER BY periodo DESC LIMIT 1').get(ctx.tenant.id);
  const ids = db.prepare('SELECT id FROM proyectos WHERE tenant_id = ? ORDER BY nombre').all(ctx.tenant.id).map((r) => r.id);
  const proyectos = ids.map((id) => {
    const v = vista(db, ctx, id, vigencia);
    const acts = v.objetivos.flatMap((o) => o.productos.flatMap((x) => x.actividades.map((a) => ({ producto: x.nombre, ...a }))));
    const s = (L, f) => L.some((a) => f(a) != null) ? L.reduce((t, a) => t + (f(a) || 0), 0) : null;
    const tot = {
      definitivo: s(acts, (a) => a.banco.definitivo), compromisos: s(acts, (a) => a.banco.compromisos), obligaciones: s(acts, (a) => a.banco.obligaciones), pagos: s(acts, (a) => a.banco.pagos),
      piipVigente: s(acts, (a) => a.piip && a.piip.vigente), piipObligado: s(acts, (a) => a.piip && a.piip.obligado),
    };
    // Por actividad solo cuentan las obligaciones acumuladas: son las que mueven la meta (de ahí sale el avance físico)
    const oblDif = (a) => a.piip && a.piip.obligado != null ? (a.banco.obligaciones || 0) - a.piip.obligado : null;
    const conDif = acts.filter((a) => oblDif(a) != null && Math.abs(oblDif(a)) >= 1).length;
    // Por fuente: compromisos, obligaciones y pagos acumulados mes a mes (ejecución presupuestal del banco)
    const filas = db.prepare(`SELECT f.fuente_codigo AS codigo, f.fuente_nombre AS nombre, e.mes, SUM(e.compromisos) AS c, SUM(e.obligaciones) AS o, SUM(e.pagos) AS pg
      FROM fuente_ejecucion e JOIN actividad_fuentes f ON f.id = e.fuente_id WHERE f.proyecto_id = ? AND e.vigencia = ? GROUP BY f.fuente_codigo, f.fuente_nombre, e.mes ORDER BY e.mes`).all(id, vigencia);
    const porFuente = new Map();
    for (const r of filas) {
      const k = r.codigo + '|' + r.nombre;
      if (!porFuente.has(k)) porFuente.set(k, { codigo: r.codigo, nombre: r.nombre, meses: {} });
      porFuente.get(k).meses[r.mes] = { compromisos: r.c, obligaciones: r.o, pagos: r.pg };
    }
    // Avance físico por producto = obligaciones acumuladas de sus actividades / costo vigente de sus actividades, aplicado a la meta
    const productos = v.objetivos.flatMap((o) => o.productos).map((x) => {
      const L = x.actividades;
      const sum = (f) => L.some((a) => f(a) != null) ? L.reduce((t, a) => t + (f(a) || 0), 0) : null;
      const vigBanco = sum((a) => a.banco.definitivo), oblBanco = sum((a) => a.banco.obligaciones);
      const vigPiip = sum((a) => a.piip && a.piip.vigente), oblPiip = sum((a) => a.piip && a.piip.obligado);
      const pct = (o, vv) => (vv ? Math.min(1, (o || 0) / vv) : null);
      const aB = pct(oblBanco, vigBanco), aP = pct(oblPiip, vigPiip);
      return { id: x.id, nombre: x.nombre, meta: x.meta, unidad: x.unidad, codigoCatalogo: x.codigoCatalogo, metaPlan: x.metaPlan ? x.metaPlan.codigoProducto + ' ' + (x.metaPlan.texto || '') : '',
        costoVigenteBanco: vigBanco, obligadoBanco: oblBanco, costoVigentePiip: vigPiip, obligadoPiip: oblPiip,
        avanceFisicoBanco: aB, avanceFisicoPiip: aP, metaAvanzadaBanco: aB != null && x.meta != null ? aB * x.meta : null, metaAvanzadaPiip: aP != null && x.meta != null ? aP * x.meta : null };
    });
    return {
      id: v.proyecto.id, bpin: v.proyecto.bpin, codigoPi: v.proyecto.codigoPi, nombre: v.proyecto.nombre, dependencia: v.proyecto.dependencia, ...tot,
      difDefinitivo: tot.piipVigente == null ? null : (tot.definitivo || 0) - tot.piipVigente, difObligaciones: tot.piipObligado == null ? null : (tot.obligaciones || 0) - tot.piipObligado,
      estado: !acts.some((a) => a.piip) ? 'sin_piip' : conDif ? 'con_diferencias' : 'cuadra', actividadesConDiferencias: conDif,
      actividades: acts.map((a) => ({ id: a.id, producto: a.producto, nombre: a.nombre, costoVigente: a.piip ? a.piip.vigente : a.banco.definitivo,
        obligadoBanco: a.banco.obligaciones, obligadoPiip: a.piip ? a.piip.obligado : null, diferencia: oblDif(a), enPiip: !!a.piip, piipId: a.piip ? a.piip.id : '' })),
      fuentes: [...porFuente.values()], productos,
    };
  });
  return { vigencia, periodoPiip: per ? per.periodo : null, proyectos,
    resumen: { proyectos: proyectos.length, cuadran: proyectos.filter((p) => p.estado === 'cuadra').length, conDiferencias: proyectos.filter((p) => p.estado === 'con_diferencias').length,
      sinPiip: proyectos.filter((p) => p.estado === 'sin_piip').length } };
}

// ---- Radicación inicial: crea las actividades de la vigencia siguiente (como las tareas nuevas en el sistema financiero) ----
// Copia las actividades de la vigencia «desde» a la vigencia «hacia»: mismo producto, nombre, etapa, costo y datos del plan de desarrollo.
// No copia fondos ni valores (llegan con el presupuesto de la nueva vigencia) ni el número, status y fechas de la tarea en el sistema financiero.
export function radicacionInicial(db, ctx, id, body) {
  const p = proyecto(db, ctx, id); exigir(ctx, p);
  const desde = vigenciaValida(body.desde), hacia = vigenciaValida(body.hacia);
  if (!desde || !hacia || hacia <= desde) throw new ErrorUsuario('Indique la vigencia de origen y una vigencia nueva posterior.');
  if (db.prepare('SELECT 1 FROM proyecto_actividades WHERE proyecto_id = ? AND vigencia = ? LIMIT 1').get(p.id, hacia))
    throw new ErrorUsuario('El proyecto ya tiene actividades de la vigencia ' + hacia + '.', 409);
  const v = vista(db, ctx, p.id, desde);
  const origen = v.objetivos.flatMap((o) => o.productos).flatMap((x) => x.actividades.filter((a) => a.enVigencia).map((a) => ({ a, x })));
  if (!origen.length) throw new ErrorUsuario('No hay actividades de la vigencia ' + desde + ' para radicar en ' + hacia + '.');
  const sinCopiar = ['sap_numero', 'sap_status', 'fecha_inicio', 'fecha_fin'];
  const cols = Object.values(CAMPOS_TAREA).map(([c]) => c).filter((c) => !sinCopiar.includes(c));
  const creadas = [];
  tx(db, () => {
    for (const { a } of origen) {
      const f = db.prepare('SELECT * FROM proyecto_actividades WHERE id = ?').get(a.id);
      const r = db.prepare(`INSERT INTO proyecto_actividades (tenant_id, proyecto_id, producto_id, orden, nombre, etapa, costo, periodos_json, en_mga, vigencia, origen_actividad_id, ${cols.join(', ')})
        VALUES (?,?,?,?,?,?,?,?,?,?,?,${cols.map(() => '?').join(',')})`)
        .run(ctx.tenant.id, p.id, f.producto_id, f.orden, f.nombre, f.etapa, f.costo, f.periodos_json, f.en_mga, hacia, f.id, ...cols.map((c) => f[c] || ''));
      creadas.push({ id: Number(r.lastInsertRowid), nombre: f.nombre, desde: f.id });
    }
    // Las actividades sin vigencia propia que tenían valor en «desde» quedan fijadas en esa vigencia
    db.prepare(`UPDATE proyecto_actividades SET vigencia = ? WHERE proyecto_id = ? AND vigencia IS NULL AND id IN (${origen.map(() => '?').join(',')})`).run(desde, p.id, ...origen.map((o) => o.a.id));
    tocar(db, ctx, p);
  });
  return { proyectoId: p.id, desde, hacia, actividades: creadas.length, creadas };
}

// ---- Meta del producto para una vigencia: lo que se debe alcanzar ese año ----
export function fijarMetaVigencia(db, ctx, id, pid, body) {
  const p = proyecto(db, ctx, id); exigir(ctx, p); exigirSinRegistro(db, p);
  const x = producto(db, p, pid);
  const vig = vigenciaValida(body.vigencia);
  if (!vig) throw new ErrorUsuario('Vigencia inválida.');
  const meta = numero(body.meta, 'meta de la vigencia');
  const antes = db.prepare('SELECT meta FROM producto_metas WHERE producto_id = ? AND vigencia = ?').get(x.id, vig);
  tx(db, () => {
    if (meta == null) db.prepare('DELETE FROM producto_metas WHERE producto_id = ? AND vigencia = ?').run(x.id, vig);
    else db.prepare(`INSERT INTO producto_metas (tenant_id, producto_id, vigencia, meta, actualizado_por) VALUES (?,?,?,?,?)
      ON CONFLICT(producto_id, vigencia) DO UPDATE SET meta = excluded.meta, actualizado_por = excluded.actualizado_por, actualizado_en = strftime('%Y-%m-%dT%H:%M:%fZ','now')`)
      .run(ctx.tenant.id, x.id, vig, meta, ctx.user.id);
    tocar(db, ctx, p);
  });
  return { proyectoId: p.id, id: x.id, producto: x.nombre, vigencia: vig, antes: antes ? antes.meta : null, despues: meta };
}

// ---- Elemento PEP: se asigna al aprobar el registro del proyecto (visto bueno del registro) ----
// PI del proyecto (año de registro + consecutivo) + número del producto + orden de la actividad en su producto.
// Solo llena las actividades que aún no tienen PEP (el que ya tengan, p. ej. el del sistema financiero, se respeta)
// y lo pasa a sus fuentes sin PEP. No toca la fecha de actualización del proyecto (no reabre el visto bueno).
export function asignarPep(db, tenantId, proyectoId) {
  const p = db.prepare('SELECT * FROM proyectos WHERE id = ? AND tenant_id = ?').get(Number(proyectoId), tenantId);
  if (!p) return { asignados: 0 };
  const base = p.codigo_banco || p.codigo_pi || (p.bpin ? 'BP-' + p.bpin : 'BP-' + p.id);
  const prods = db.prepare('SELECT * FROM proyecto_productos WHERE proyecto_id = ? ORDER BY en_mga DESC, orden, id').all(p.id);
  let n = 0;
  tx(db, () => {
    prods.forEach((x, i) => {
      const acts = db.prepare('SELECT id, pep FROM proyecto_actividades WHERE producto_id = ? ORDER BY en_mga DESC, orden, id').all(x.id);
      acts.forEach((a, j) => {
        if (a.pep) return;
        const pep = base + '.' + (x.codigo_catalogo || 'P' + String(i + 1).padStart(2, '0')) + '.' + String(j + 1).padStart(2, '0');
        db.prepare('UPDATE proyecto_actividades SET pep = ? WHERE id = ?').run(pep, a.id);
        db.prepare("UPDATE actividad_fuentes SET pep = ? WHERE actividad_id = ? AND pep = ''").run(pep, a.id);
        n++;
      });
    });
  });
  // Lo registrado queda bloqueado: actividades y fuentes existentes
  db.prepare('UPDATE proyecto_actividades SET bloqueada = 1 WHERE proyecto_id = ?').run(p.id);
  db.prepare('UPDATE actividad_fuentes SET bloqueada = 1 WHERE proyecto_id = ?').run(p.id);
  return { asignados: n };
}
