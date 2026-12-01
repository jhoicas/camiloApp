// Cadena de valor del proyecto:
//   producto (meta MGA + homologación/transcripción de la meta del PDM)
//     → actividades
//         → fuentes de financiación (fondo + elemento PEP del sistema financiero)
//             → ejecución mensual: definitivo, obligaciones y pagos ACUMULADOS al corte de cada mes
// Con PEP + fondo, la importación del reporte de ejecución presupuestal (Z080) llena los meses sola.
import { ErrorUsuario } from './servicios.js';
import { puede } from './permisos.js';
import { CORE } from './importar.js';
import { emparejar } from './presupuesto.js';

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const ahora = () => new Date().toISOString();
// Marca la ficha como modificada (para el VoBo del registro)
function tocar(db, tenantId, proyectoId, userId) {
  db.prepare('UPDATE proyectos SET actualizado_por = ?, actualizado_en = ? WHERE id = ? AND tenant_id = ?').run(userId, ahora(), proyectoId, tenantId);
}
const txt = (x, n) => String(x ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ---- Permisos sobre un proyecto ----
const total = (roles) => puede(roles, 'proyecto.alcance_total');
const deSuDependencia = (ctx, p) => !!ctx.user.dependencia && norm(p.dependencia) === norm(ctx.user.dependencia);
export function puedeHomologar(ctx, p) {
  if (!puede(ctx.roles, 'proyecto.homologar')) return false;
  return total(ctx.roles) || deSuDependencia(ctx, p);
}
export function puedeEjecucion(ctx, p) {
  if (!puede(ctx.roles, 'proyecto.ejecucion')) return false;
  if (total(ctx.roles) || ctx.roles.includes('hacienda')) return true;
  return deSuDependencia(ctx, p);
}

// ---- Guardar la cadena que viene de la MGA (crear o actualizar sin perder datos) ----
export function limpiarCadena(L) {
  const n = (x) => (Number.isFinite(+x) ? +x : 0);
  return (Array.isArray(L) ? L : []).slice(0, 60).map((p) => ({
    nombre: txt(p.nombre, 400), unidad: txt(p.unidad, 160), indicador: txt(p.indicador, 400), meta: n(p.meta), costo: n(p.costo), objetivoEspecifico: txt(p.objetivoEspecifico, 600), codigoCatalogo: txt(p.codigoCatalogo, 20),
    actividades: (Array.isArray(p.actividades) ? p.actividades : []).slice(0, 80).map((a) => ({
      nombre: txt(a.nombre, 400), etapa: txt(a.etapa, 60), costo: n(a.costo),
      periodos: (Array.isArray(a.periodos) ? a.periodos : []).slice(0, 30).map((x) => ({ periodo: n(x.periodo), valor: n(x.valor) })),
    })).filter((a) => a.nombre),
  })).filter((p) => p.nombre);
}

export function guardarCadena(db, tenantId, proyectoId, productos) {
  const prev = db.prepare('SELECT * FROM proyecto_productos WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, proyectoId);
  const prevActs = db.prepare('SELECT * FROM proyecto_actividades WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, proyectoId);
  const conFuentes = new Set(db.prepare('SELECT DISTINCT actividad_id FROM actividad_fuentes WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, proyectoId).map((r) => r.actividad_id));
  const usadosP = new Set(), usadosA = new Set();
  productos.forEach((p, i) => {
    // mismo nombre, mismo código de catálogo, o el nombre más parecido
    const libresP = prev.filter((x) => !usadosP.has(x.id));
    let fila = libresP.find((x) => norm(x.nombre) === norm(p.nombre))
      || (p.codigoCatalogo ? libresP.find((x) => x.codigo_catalogo === p.codigoCatalogo) : null)
      || emparejar(libresP, p.nombre).actividad;
    if (fila) {
      db.prepare('UPDATE proyecto_productos SET orden = ?, nombre = ?, unidad = ?, meta = ?, indicador = ?, costo = ?, objetivo_especifico = ?, codigo_catalogo = ?, en_mga = 1 WHERE id = ?')
        .run(i, p.nombre, p.unidad, p.meta, p.indicador, p.costo, p.objetivoEspecifico, p.codigoCatalogo || '', fila.id);
    } else {
      const r = db.prepare('INSERT INTO proyecto_productos (tenant_id, proyecto_id, orden, nombre, unidad, meta, indicador, costo, objetivo_especifico, codigo_catalogo) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(tenantId, proyectoId, i, p.nombre, p.unidad, p.meta, p.indicador, p.costo, p.objetivoEspecifico, p.codigoCatalogo || '');
      fila = { id: Number(r.lastInsertRowid) };
    }
    usadosP.add(fila.id);
    p.actividades.forEach((a, j) => {
      // misma actividad aunque el nombre cambie un poco entre versiones (MGA ↔ presupuesto): igual o la más parecida
      const libresA = prevActs.filter((x) => !usadosA.has(x.id) && x.producto_id === fila.id);
      // primero en su producto; si no está, en todo el proyecto (la MGA manda en la estructura: se mueve a este producto)
      const libresP2 = prevActs.filter((x) => !usadosA.has(x.id));
      const fa = libresA.find((x) => norm(x.nombre) === norm(a.nombre)) || emparejar(libresA, a.nombre).actividad
        || libresP2.find((x) => norm(x.nombre) === norm(a.nombre)) || emparejar(libresP2, a.nombre).actividad;
      if (fa) {
        db.prepare('UPDATE proyecto_actividades SET producto_id = ?, orden = ?, nombre = ?, etapa = ?, costo = ?, periodos_json = ?, en_mga = 1 WHERE id = ?')
          .run(fila.id, j, a.nombre, a.etapa, a.costo, JSON.stringify(a.periodos), fa.id);
        usadosA.add(fa.id);
      } else {
        const r = db.prepare('INSERT INTO proyecto_actividades (tenant_id, proyecto_id, producto_id, orden, nombre, etapa, costo, periodos_json) VALUES (?,?,?,?,?,?,?,?)')
          .run(tenantId, proyectoId, fila.id, j, a.nombre, a.etapa, a.costo, JSON.stringify(a.periodos));
        usadosA.add(Number(r.lastInsertRowid));
      }
    });
  });
  fusionarDuplicadas(db, tenantId, proyectoId);
  // Lo que ya no viene en el XML se borra, salvo que tenga fuentes/ejecución u homologación (queda marcado en_mga = 0)
  for (const a of prevActs) if (!usadosA.has(a.id)) {
    if (conFuentes.has(a.id)) db.prepare('UPDATE proyecto_actividades SET en_mga = 0 WHERE id = ?').run(a.id);
    else db.prepare('DELETE FROM proyecto_actividades WHERE id = ?').run(a.id);
  }
  for (const p of prev) if (!usadosP.has(p.id)) {
    const quedan = db.prepare('SELECT COUNT(*) n FROM proyecto_actividades WHERE producto_id = ?').get(p.id).n;
    if (quedan || p.meta_key || p.meta_transcripcion) db.prepare('UPDATE proyecto_productos SET en_mga = 0 WHERE id = ?').run(p.id);
    else db.prepare('DELETE FROM proyecto_productos WHERE id = ?').run(p.id);
  }
}

// ---- Leer la cadena completa ----
// ---- Valor definitivo por vigencia ----
// Cada vigencia del cuatrienio tiene su propio definitivo por registro actividad × fuente. actividad_fuentes.definitivo
// guarda una copia del de la vigencia más reciente (para lecturas sin vigencia).
export function fijarDefinitivo(db, tenantId, fuenteId, vigencia, valor, origen) {
  vigencia = Number(vigencia) || new Date().getFullYear();
  if (valor == null) db.prepare('DELETE FROM fuente_definitivo WHERE fuente_id = ? AND vigencia = ?').run(fuenteId, vigencia);
  else db.prepare(`INSERT INTO fuente_definitivo (tenant_id, fuente_id, vigencia, definitivo, origen, actualizado_en) VALUES (?,?,?,?,?,?)
    ON CONFLICT(fuente_id, vigencia) DO UPDATE SET definitivo = excluded.definitivo, origen = excluded.origen, actualizado_en = excluded.actualizado_en`)
    .run(tenantId, fuenteId, vigencia, valor, origen || '', ahora());
  const u = db.prepare('SELECT definitivo, origen, actualizado_en FROM fuente_definitivo WHERE fuente_id = ? ORDER BY vigencia DESC LIMIT 1').get(fuenteId);
  db.prepare('UPDATE actividad_fuentes SET definitivo = ?, definitivo_origen = ?, definitivo_en = ? WHERE id = ?').run(u ? u.definitivo : null, u ? u.origen : '', u ? u.actualizado_en : null, fuenteId);
}
export function definitivoDe(db, fuenteId, vigencia) {
  const r = db.prepare('SELECT definitivo FROM fuente_definitivo WHERE fuente_id = ? AND vigencia = ?').get(Number(fuenteId), Number(vigencia) || new Date().getFullYear());
  return r ? r.definitivo : null;
}

// vigencia: el definitivo de cada fuente es el de esa vigencia (sin vigencia: el de la más reciente)
export function leerCadena(db, tenantId, proyectoId, bpin, vigencia) {
  if (db.prepare("SELECT 1 FROM actividad_fuentes WHERE tenant_id = ? AND proyecto_id = ? AND codigo_elemento = '' LIMIT 1").get(tenantId, proyectoId)) asignarCodigosElemento(db, tenantId, proyectoId);
  const prods = db.prepare('SELECT * FROM proyecto_productos WHERE tenant_id = ? AND proyecto_id = ? ORDER BY en_mga DESC, orden, id').all(tenantId, proyectoId);
  const acts = db.prepare('SELECT * FROM proyecto_actividades WHERE tenant_id = ? AND proyecto_id = ? ORDER BY en_mga DESC, orden, id').all(tenantId, proyectoId);
  const fts = db.prepare('SELECT * FROM actividad_fuentes WHERE tenant_id = ? AND proyecto_id = ? ORDER BY id').all(tenantId, proyectoId);
  const ej = db.prepare(`SELECT e.* FROM fuente_ejecucion e JOIN actividad_fuentes f ON f.id = e.fuente_id
    WHERE e.tenant_id = ? AND f.proyecto_id = ? ORDER BY e.vigencia, e.mes`).all(tenantId, proyectoId);
  const defs = {};   // fuente → {vigencia: {definitivo, origen, en}}
  db.prepare(`SELECT d.* FROM fuente_definitivo d JOIN actividad_fuentes f ON f.id = d.fuente_id WHERE d.tenant_id = ? AND f.proyecto_id = ?`).all(tenantId, proyectoId)
    .forEach((d) => { (defs[d.fuente_id] = defs[d.fuente_id] || {})[d.vigencia] = { definitivo: d.definitivo, origen: d.origen, en: d.actualizado_en }; });
  vigencia = vigencia ? Number(vigencia) : null;
  const sap = sapDelProyecto(db, tenantId, bpin);
  const metaSap = {};                                   // PEP → meta producto del sistema financiero (transcripción)
  sap.peps.forEach((x) => { if (x.metaDesc) metaSap[x.pep] = { codigo: x.metaCodigo, texto: x.metaDesc }; });
  return {
    vigencias: [...new Set(ej.map((e) => e.vigencia).concat(sap.corte ? [sap.corte.vigencia] : [], Object.values(defs).flatMap((x) => Object.keys(x).map(Number))))].sort(),
    vigencia,
    sap,
    productos: prods.map((p) => {
      const actividades = acts.filter((a) => a.producto_id === p.id).map((a) => ({
        id: a.id, nombre: a.nombre, etapa: a.etapa, costo: a.costo, periodos: a.periodos_json ? JSON.parse(a.periodos_json) : [], enMga: !!a.en_mga,
        fuentes: fts.filter((f) => f.actividad_id === a.id).map((f) => {
          const meses = {};
          ej.filter((e) => e.fuente_id === f.id).forEach((e) => { (meses[e.vigencia] = meses[e.vigencia] || {})[e.mes] = { definitivo: e.definitivo, compromisos: e.compromisos, obligaciones: e.obligaciones, pagos: e.pagos, origen: e.origen }; });
          const dv = vigencia ? (defs[f.id] || {})[vigencia] : null;
          const definitivos = Object.fromEntries(Object.entries(defs[f.id] || {}).map(([v, x]) => [v, x.definitivo]));
          return { id: f.id, elemento: f.codigo_elemento, definitivos,
            definitivo: vigencia ? (dv ? dv.definitivo : null) : f.definitivo, definitivoOrigen: vigencia ? (dv ? dv.origen : '') : f.definitivo_origen, definitivoEn: vigencia ? (dv ? dv.en : null) : f.definitivo_en,
            codigo: f.fuente_codigo, nombre: f.fuente_nombre, pep: f.pep, ccpet: f.ccpet_codigo ? { codigo: f.ccpet_codigo, nombre: f.ccpet_nombre } : null, unidad: f.unidad, cantidad: f.cantidad, meses };
        }),
      }));
      // Transcripción sugerida: la "Meta Producto" del sistema financiero de los PEP vinculados a sus actividades
      const sugeridas = [...new Map(actividades.flatMap((a) => a.fuentes).map((f) => metaSap[f.pep]).filter(Boolean).map((m) => [m.codigo + m.texto, m])).values()];
      return {
        id: p.id, nombre: p.nombre, unidad: p.unidad, meta: p.meta, indicador: p.indicador, costo: p.costo, enMga: !!p.en_mga, objetivoEspecifico: p.objetivo_especifico,
        homologacion: p.meta_key || p.meta_transcripcion ? { key: p.meta_key, codigo: p.meta_codigo, texto: p.meta_texto, linea: p.meta_linea, transcripcion: p.meta_transcripcion, en: p.homologado_en } : null,
        transcripcionSap: sugeridas, actividades, codigoCatalogo: p.codigo_catalogo,
        ejecucion: ejecucionProducto(db, tenantId, p.id),
      };
    }),
  };
}

// Ejecución por producto (presupuesto municipal + cruce SPI), por vigencia y mes
function ejecucionProducto(db, tenantId, productoId) {
  const out = {};
  db.prepare('SELECT * FROM producto_ejecucion WHERE tenant_id = ? AND producto_id = ? ORDER BY vigencia, mes').all(tenantId, productoId).forEach((e) => {
    (out[e.vigencia] = out[e.vigencia] || {})[e.mes] = { definitivo: e.definitivo, compromisos: e.compromisos, obligaciones: e.obligaciones, pagos: e.pagos,
      spiVigente: e.spi_vigente, spiObligado: e.spi_obligado, metaVigencia: e.meta_vigencia, avanceFisico: e.avance_fisico, fuentes: e.fuentes, estadoCruce: e.estado_cruce, observaciones: e.observaciones };
  });
  return out;
}

// Automatización (formato del municipio): llevar un corte del presupuesto por producto a los productos del banco
export function aplicarCorteProductos(db, tenantId, vigencia, mes, importId) {
  const prods = db.prepare(`SELECT pp.id, pp.codigo_catalogo, p.bpin FROM proyecto_productos pp JOIN proyectos p ON p.id = pp.proyecto_id
    WHERE pp.tenant_id = ? AND pp.codigo_catalogo <> '' AND p.bpin <> ''`).all(tenantId);
  let n = 0;
  for (const x of prods) {
    const r = db.prepare('SELECT * FROM ppto_producto WHERE tenant_id = ? AND vigencia = ? AND mes = ? AND bpin = ? AND codigo = ?').get(tenantId, vigencia, mes, x.bpin, x.codigo_catalogo);
    if (!r) continue;
    db.prepare(`INSERT INTO producto_ejecucion (tenant_id, producto_id, vigencia, mes, definitivo, compromisos, obligaciones, pagos, spi_vigente, spi_obligado, meta_vigencia, avance_fisico, fuentes, estado_cruce, observaciones, origen, actualizado_por, actualizado_en)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL,?) ON CONFLICT(producto_id, vigencia, mes) DO UPDATE SET definitivo = excluded.definitivo, compromisos = excluded.compromisos,
      obligaciones = excluded.obligaciones, pagos = excluded.pagos, spi_vigente = excluded.spi_vigente, spi_obligado = excluded.spi_obligado, meta_vigencia = excluded.meta_vigencia,
      avance_fisico = excluded.avance_fisico, fuentes = excluded.fuentes, estado_cruce = excluded.estado_cruce, observaciones = excluded.observaciones, origen = excluded.origen,
      actualizado_por = NULL, actualizado_en = excluded.actualizado_en`)
      .run(tenantId, x.id, vigencia, mes, r.definitivo, r.compromisos, r.obligaciones, r.pagos, r.spi_vigente, r.spi_obligado, r.meta_vigencia, r.avance_fisico, r.fuentes, r.estado_cruce, r.observaciones, 'ppto:' + importId, ahora());
    n++;
  }
  return { productos: prods.length, actualizados: n };
}

// Último corte del reporte de ejecución con filas de este BPIN: lista de PEP+fondo para vincular fuentes
export function sapDelProyecto(db, tenantId, bpin) {
  if (!bpin) return { corte: null, peps: [] };
  const c = db.prepare('SELECT vigencia, mes FROM sap_ejecucion WHERE tenant_id = ? AND bpin = ? ORDER BY vigencia DESC, mes DESC LIMIT 1').get(tenantId, bpin);
  if (!c) return { corte: null, peps: [] };
  const filas = db.prepare(`SELECT pep, pep_desc, fondo, fondo_nombre, meta_codigo, meta_desc, SUM(definitivo) d, SUM(compromisos) c, SUM(obligaciones) o, SUM(pagos) p
    FROM sap_ejecucion WHERE tenant_id = ? AND bpin = ? AND vigencia = ? AND mes = ? GROUP BY pep, fondo ORDER BY pep, fondo`).all(tenantId, bpin, c.vigencia, c.mes);
  return { corte: { vigencia: c.vigencia, mes: c.mes, nombre: CORE.MESES[c.mes - 1] + ' ' + c.vigencia },
    peps: filas.map((f) => ({ pep: f.pep, pepDesc: f.pep_desc, fondo: f.fondo, fondoNombre: f.fondo_nombre, metaCodigo: f.meta_codigo, metaDesc: f.meta_desc, definitivo: f.d, compromisos: f.c, obligaciones: f.o, pagos: f.p })) };
}

// Metas del Anexo 1 vigente para la homologación; primero las vinculadas al BPIN del proyecto
export function metasOpciones(anexo, bpin) {
  return (anexo.metas || []).map((m) => ({ k: m.k, c: m.c, m: m.m, i: m.i, l: m.l, linea: anexo.lineas[m.l] || '', p: m.p, sugerida: !!(bpin && (m.b || []).includes(bpin)) }))
    .sort((a, b) => (b.sugerida - a.sugerida) || (+a.l - +b.l));
}

function producto(db, tenantId, proyectoId, productoId) {
  const r = db.prepare('SELECT * FROM proyecto_productos WHERE id = ? AND tenant_id = ? AND proyecto_id = ?').get(Number(productoId), tenantId, Number(proyectoId));
  if (!r) throw new ErrorUsuario('Producto no encontrado.', 404);
  return r;
}
function actividad(db, tenantId, proyectoId, actividadId) {
  const a = db.prepare('SELECT * FROM proyecto_actividades WHERE id = ? AND tenant_id = ? AND proyecto_id = ?').get(Number(actividadId), tenantId, Number(proyectoId));
  if (!a) throw new ErrorUsuario('Actividad no encontrada.', 404);
  return a;
}
function fuente(db, tenantId, proyectoId, fuenteId) {
  const f = db.prepare('SELECT * FROM actividad_fuentes WHERE id = ? AND tenant_id = ? AND proyecto_id = ?').get(Number(fuenteId), tenantId, Number(proyectoId));
  if (!f) throw new ErrorUsuario('Fuente no encontrada.', 404);
  return f;
}

// ---- Homologación del producto con la meta del PDM + transcripción ----
export function homologar(db, ctx, p, productoId, metaKey, anexo, transcripcion) {
  if (!puedeHomologar(ctx, p)) throw new ErrorUsuario('Solo la dependencia dueña del proyecto o Planeación pueden homologar metas.', 403);
  const prod = producto(db, ctx.tenant.id, p.id, productoId);
  tocar(db, ctx.tenant.id, p.id, ctx.user.id);
  const antes = { meta: prod.meta_texto || null, transcripcion: prod.meta_transcripcion || null };
  const tr = txt(transcripcion, 1000) || null;
  if (!metaKey) {
    // Sin Anexo 1 o sin meta equivalente: se puede dejar solo la transcripción escrita a mano
    db.prepare('UPDATE proyecto_productos SET meta_key = NULL, meta_codigo = NULL, meta_texto = NULL, meta_linea = NULL, meta_transcripcion = ?, homologado_por = ?, homologado_en = ? WHERE id = ?').run(tr, ctx.user.id, ahora(), prod.id);
    return { producto: prod.nombre, antes, despues: { meta: null, transcripcion: tr } };
  }
  const m = (anexo.metas || []).find((x) => x.k === metaKey);
  if (!m) throw new ErrorUsuario('Esa meta no está en el Anexo 1 vigente. Recargue la página.');
  const transc = tr || m.m;   // por defecto, el texto literal de la meta en el Anexo 1
  db.prepare('UPDATE proyecto_productos SET meta_key = ?, meta_codigo = ?, meta_texto = ?, meta_linea = ?, meta_transcripcion = ?, homologado_por = ?, homologado_en = ? WHERE id = ?')
    .run(m.k, m.c, m.m, m.l, transc, ctx.user.id, ahora(), prod.id);
  return { producto: prod.nombre, antes, despues: { meta: m.m, codigo: m.c, transcripcion: transc } };
}

// ---- Fuentes de financiación de una actividad ----
export function guardarFuente(db, ctx, p, actividadId, body, fuenteId) {
  if (!puedeEjecucion(ctx, p)) throw new ErrorUsuario('Su rol no puede registrar fuentes de financiación en este proyecto.', 403);
  const a = actividad(db, ctx.tenant.id, p.id, actividadId);
  tocar(db, ctx.tenant.id, p.id, ctx.user.id);
  const d = { fuente_codigo: txt(body.codigo, 60), fuente_nombre: txt(body.nombre, 200), pep: txt(body.pep, 120) };
  const ccpet = 'ccpet' in body ? txt(body.ccpet, 40) : null;   // tipo de gasto CCPET del registro actividad × fuente
  if (ccpet && !/^[\d.]+$/.test(ccpet)) throw new ErrorUsuario('El tipo de gasto CCPET solo lleva números y puntos (p. ej. 2.3.2.02.02.009).');
  let defin;   // valor definitivo actualizado del proyecto para este registro (opcional)
  if ('definitivo' in body && body.definitivo !== '' && body.definitivo != null) {
    defin = typeof body.definitivo === 'number' ? body.definitivo : CORE.num(String(body.definitivo).replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(defin) || defin < 0 || defin > 1e15) throw new ErrorUsuario('Valor definitivo inválido.');
  }
  if (!d.fuente_codigo && !d.fuente_nombre) throw new ErrorUsuario('Indica la fuente de financiación (código o nombre).');
  const vig = Number(body.vigencia) || new Date().getFullYear();   // vigencia del valor definitivo
  if (vig < 2000 || vig > 2100) throw new ErrorUsuario('Vigencia inválida.');
  // Una adición (más dinero para la misma actividad) puede repetir la fuente; la explicación se registra aparte
  const adicion = !fuenteId && (body.adicion === true || body.adicion === 'true' || body.adicion === 1);
  const observacion = txt(body.observacion, 500);
  // Adición con la MISMA fuente: se suma al registro existente (mismo elemento PEP), aunque esté registrado
  if (adicion) {
    const misma = db.prepare("SELECT * FROM actividad_fuentes WHERE tenant_id = ? AND actividad_id = ? AND fuente_codigo = ? AND fuente_nombre = ? ORDER BY id LIMIT 1")
      .get(ctx.tenant.id, a.id, d.fuente_codigo, d.fuente_nombre);
    if (misma) {
      if (defin == null || !(defin > 0)) throw new ErrorUsuario('Indique el valor de la adición.');
      const antes = definitivoDe(db, misma.id, vig);
      const despues = (antes || 0) + defin;
      fijarDefinitivo(db, ctx.tenant.id, misma.id, vig, despues, 'adicion');
      db.prepare('INSERT INTO fuente_adiciones (tenant_id, fuente_id, vigencia, valor, antes, despues, observacion, usuario_id) VALUES (?,?,?,?,?,?,?,?)')
        .run(ctx.tenant.id, misma.id, vig, defin, antes, despues, observacion, ctx.user.id);
      return { id: misma.id, actividad: a.nombre, sumada: true, vigencia: vig, antes, despues, valor: defin, elemento: misma.codigo_elemento, observacion };
    }
  }
  const dup = adicion ? null : db.prepare("SELECT id FROM actividad_fuentes WHERE tenant_id = ? AND actividad_id = ? AND fuente_codigo = ? AND fuente_nombre = ? AND pep = ? AND id <> ? AND tipo <> 'adicion'")
    .get(ctx.tenant.id, a.id, d.fuente_codigo, d.fuente_nombre, d.pep, Number(fuenteId) || 0);
  if (dup) throw new ErrorUsuario('Esa fuente ya está registrada en la actividad. Si es más dinero de la misma fuente, regístrelo como adición.', 409);
  if (fuenteId) {
    const f = fuente(db, ctx.tenant.id, p.id, fuenteId);
    if (f.actividad_id !== a.id) throw new ErrorUsuario('Fuente no encontrada.', 404);
    if (f.bloqueada) throw new ErrorUsuario('El proyecto ya fue registrado: la fuente registrada no se modifica. Puede adicionar una fuente nueva o una adición.', 409);
    db.prepare('UPDATE actividad_fuentes SET fuente_codigo = ?, fuente_nombre = ?, pep = ? WHERE id = ?').run(d.fuente_codigo, d.fuente_nombre, d.pep, f.id);
    if ('observacion' in body) db.prepare('UPDATE actividad_fuentes SET observacion = ? WHERE id = ?').run(observacion, f.id);
    if (ccpet !== null) db.prepare('UPDATE actividad_fuentes SET ccpet_codigo = ? WHERE id = ?').run(ccpet, f.id);
    const previo = definitivoDe(db, f.id, vig);
    if (defin !== undefined && defin !== previo) fijarDefinitivo(db, ctx.tenant.id, f.id, vig, defin, 'manual');
    return { id: f.id, actividad: a.nombre, vigencia: vig, antes: { codigo: f.fuente_codigo, nombre: f.fuente_nombre, pep: f.pep, definitivo: previo }, despues: { ...d, definitivo: defin } };
  }
  const r = db.prepare('INSERT INTO actividad_fuentes (tenant_id, proyecto_id, actividad_id, fuente_codigo, fuente_nombre, pep, creado_por, tipo, observacion) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(ctx.tenant.id, p.id, a.id, d.fuente_codigo, d.fuente_nombre, d.pep, ctx.user.id, adicion ? 'adicion' : 'inicial', observacion);
  const id = Number(r.lastInsertRowid);
  if (ccpet) db.prepare('UPDATE actividad_fuentes SET ccpet_codigo = ? WHERE id = ?').run(ccpet, id);
  if (defin != null) fijarDefinitivo(db, ctx.tenant.id, id, vig, defin, 'manual');
  asignarCodigosElemento(db, ctx.tenant.id, p.id);
  // Si ya hay un corte sistema financiero importado con ese PEP + fondo, se llena de una vez
  const llenados = d.pep ? aplicarSapAFuente(db, ctx.tenant.id, id) : 0;
  return { id, actividad: a.nombre, despues: { ...d, adicion, observacion }, llenados };
}

export function quitarFuente(db, ctx, p, fuenteId) {
  if (!puedeEjecucion(ctx, p)) throw new ErrorUsuario('Su rol no puede modificar fuentes de este proyecto.', 403);
  const f = fuente(db, ctx.tenant.id, p.id, fuenteId);
  if (f.bloqueada) throw new ErrorUsuario('El proyecto ya fue registrado: la fuente registrada no se quita.', 409);
  tocar(db, ctx.tenant.id, p.id, ctx.user.id);
  const meses = db.prepare('SELECT vigencia, mes, definitivo, compromisos, obligaciones, pagos, origen FROM fuente_ejecucion WHERE fuente_id = ?').all(f.id);
  db.prepare('DELETE FROM actividad_fuentes WHERE id = ?').run(f.id);
  return { fuente: { codigo: f.fuente_codigo, nombre: f.fuente_nombre, pep: f.pep }, meses };   // copia para la auditoría
}

// ---- Ejecución mensual manual de una fuente. meses: {1: {definitivo, obligaciones, pagos}}; '' o null borra ----
export function guardarEjecucion(db, ctx, p, fuenteId, vigencia, meses) {
  if (!puedeEjecucion(ctx, p)) throw new ErrorUsuario('Su rol no puede registrar la ejecución de este proyecto.', 403);
  const f = fuente(db, ctx.tenant.id, p.id, fuenteId);
  vigencia = Number(vigencia);
  if (!Number.isInteger(vigencia) || vigencia < 2000 || vigencia > 2100) throw new ErrorUsuario('Vigencia inválida.');
  const val = (v, campo, mes) => {
    if (v === '' || v == null) return null;
    const x = typeof v === 'number' ? v : CORE.num(v);
    if (!Number.isFinite(x) || x < 0 || x > 1e15) throw new ErrorUsuario('Valor inválido en ' + campo + ' de ' + CORE.MESES[mes - 1] + '.');
    return x;
  };
  const previos = {};
  db.prepare('SELECT * FROM fuente_ejecucion WHERE fuente_id = ? AND vigencia = ?').all(f.id, vigencia).forEach((r) => { previos[r.mes] = r; });
  const cambios = {};
  for (let mes = 1; mes <= 12; mes++) {
    if (!meses || !(mes in meses)) continue;
    const e = meses[mes] || {};
    const nuevo = { definitivo: 'definitivo' in e ? val(e.definitivo, 'definitivo', mes) : (previos[mes] ? previos[mes].definitivo : null), compromisos: val(e.compromisos, 'compromisos', mes), obligaciones: val(e.obligaciones, 'obligaciones', mes), pagos: val(e.pagos, 'pagos', mes) };
    const pv = previos[mes];
    const viejo = pv ? { definitivo: pv.definitivo, compromisos: pv.compromisos, obligaciones: pv.obligaciones, pagos: pv.pagos } : { definitivo: null, compromisos: null, obligaciones: null, pagos: null };
    if (JSON.stringify(nuevo) === JSON.stringify(viejo)) continue;
    cambios[mes] = { antes: { ...viejo, origen: pv ? pv.origen : null }, despues: nuevo };
    if (nuevo.definitivo == null && nuevo.compromisos == null && nuevo.obligaciones == null && nuevo.pagos == null) db.prepare('DELETE FROM fuente_ejecucion WHERE fuente_id = ? AND vigencia = ? AND mes = ?').run(f.id, vigencia, mes);
    else upsertMes(db, ctx.tenant.id, f.id, vigencia, mes, nuevo, 'manual', ctx.user.id);
  }
  return { fuente: f.fuente_nombre || f.fuente_codigo, pep: f.pep, vigencia, cambios, avisos: avisosCoherencia(db, f.id, vigencia) };
}

function upsertMes(db, tenantId, fuenteId, vigencia, mes, v, origen, userId) {
  db.prepare(`INSERT INTO fuente_ejecucion (tenant_id, fuente_id, vigencia, mes, definitivo, compromisos, obligaciones, pagos, origen, actualizado_por, actualizado_en) VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(fuente_id, vigencia, mes) DO UPDATE SET definitivo = excluded.definitivo, compromisos = excluded.compromisos, obligaciones = excluded.obligaciones, pagos = excluded.pagos,
      origen = excluded.origen, actualizado_por = excluded.actualizado_por, actualizado_en = excluded.actualizado_en`)
    .run(tenantId, fuenteId, vigencia, mes, v.definitivo, v.compromisos ?? null, v.obligaciones, v.pagos, origen, userId, ahora());
}

// Avisos de coherencia (no bloquean: el dato oficial lo reporta el sistema financiero)
export function avisosCoherencia(db, fuenteId, vigencia) {
  const avisos = [];
  let ant = null;
  const dp = definitivoDe(db, fuenteId, vigencia);
  for (const f0 of db.prepare('SELECT * FROM fuente_ejecucion WHERE fuente_id = ? AND vigencia = ? ORDER BY mes').all(fuenteId, vigencia)) {
    const f = { ...f0, definitivo: dp != null ? dp : f0.definitivo };
    const M = CORE.MESES[f.mes - 1];
    if (f.compromisos != null && f.definitivo != null && f.compromisos > f.definitivo) avisos.push(M + ': los compromisos superan el valor definitivo.');
    if (f.obligaciones != null && f.compromisos != null && f.obligaciones > f.compromisos) avisos.push(M + ': las obligaciones superan los compromisos.');
    if (f.obligaciones != null && f.definitivo != null && f.obligaciones > f.definitivo) avisos.push(M + ': las obligaciones superan el valor definitivo.');
    if (f.pagos != null && f.obligaciones != null && f.pagos > f.obligaciones) avisos.push(M + ': los pagos superan las obligaciones.');
    if (ant && ((f.obligaciones != null && ant.obligaciones != null && f.obligaciones < ant.obligaciones) || (f.pagos != null && ant.pagos != null && f.pagos < ant.pagos)))
      avisos.push(M + ': el acumulado es menor que el del mes anterior (los valores son acumulados al corte).');
    ant = f;
  }
  return avisos;
}

// ---- Automatización: llevar los cortes sistema financiero importados a las fuentes vinculadas por PEP + fondo ----
function sumaSap(db, tenantId, pep, fondo, vigencia, mes) {
  // la fuente del banco puede tener el código del fondo ("121000") o la máscara ("1.2.1.0.00")
  return db.prepare(`SELECT COUNT(*) n, SUM(definitivo) d, SUM(compromisos) c, SUM(obligaciones) o, SUM(pagos) p, MAX(import_id) imp FROM sap_ejecucion
    WHERE tenant_id = ? AND pep = ? AND (? = '' OR fondo = ? OR mascara = ?) AND vigencia = ? AND mes = ?`).get(tenantId, pep, fondo, fondo, fondo, vigencia, mes);
}

export function aplicarSapAFuente(db, tenantId, fuenteId, corte) {
  const f = db.prepare('SELECT * FROM actividad_fuentes WHERE id = ? AND tenant_id = ?').get(fuenteId, tenantId);
  if (!f || !f.pep) return 0;
  const cortes = corte ? [corte] : db.prepare('SELECT DISTINCT vigencia, mes FROM sap_ejecucion WHERE tenant_id = ? AND pep = ?').all(tenantId, f.pep);
  let n = 0;
  for (const c of cortes) {
    const s = sumaSap(db, tenantId, f.pep, f.fuente_codigo, c.vigencia, c.mes);
    if (!s.n) continue;
    upsertMes(db, tenantId, f.id, c.vigencia, c.mes, { definitivo: s.d, compromisos: s.c, obligaciones: s.o, pagos: s.p }, 'sap:' + s.imp, null);
    n++;
  }
  return n;
}

// Tras importar un corte: actualizar todas las fuentes del municipio que tengan PEP
export function aplicarCorteSap(db, tenantId, vigencia, mes) {
  const fuentes = db.prepare("SELECT id, proyecto_id FROM actividad_fuentes WHERE tenant_id = ? AND pep <> ''").all(tenantId);
  let actualizadas = 0;
  const proyectos = new Set();
  for (const f of fuentes) { const n = aplicarSapAFuente(db, tenantId, f.id, { vigencia, mes }); actualizadas += n; if (n) proyectos.add(f.proyecto_id); }
  // En los proyectos que ya tienen valores reales del sistema financiero para ese mes, el prorrateo de ese mes se retira
  let retirados = 0;
  for (const pid of proyectos) {
    retirados += db.prepare(`DELETE FROM fuente_ejecucion WHERE tenant_id = ? AND vigencia = ? AND mes = ? AND origen LIKE 'prorrateo:%'
      AND fuente_id IN (SELECT id FROM actividad_fuentes WHERE proyecto_id = ?)`).run(tenantId, vigencia, mes, pid).changes;
  }
  return { fuentes: fuentes.length, actualizadas, prorrateoRetirado: retirados };
}

// Vincula automáticamente cada fila del Z080 (elemento PEP) con su registro actividad × fuente del banco:
// BPIN → proyecto; "Desc. PEP" → actividad (igual o la más parecida); máscara del fondo → fuente. Si la actividad
// existe pero no tiene esa fuente, se crea el registro.
export function vincularPepAutomatico(db, tenantId, vigencia, mes, userId) {
  const out = { vinculadas: 0, creadas: 0, sinActividad: [] };
  const filas = db.prepare(`SELECT bpin, pep, pep_desc, fondo, fondo_nombre, mascara FROM sap_ejecucion WHERE tenant_id = ? AND vigencia = ? AND mes = ?
    AND bpin <> '' GROUP BY bpin, pep, fondo`).all(tenantId, vigencia, mes);
  for (const r of filas) {
    const p = db.prepare('SELECT id FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(tenantId, r.bpin);
    if (!p) continue;
    const fuentesP = db.prepare('SELECT * FROM actividad_fuentes WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, p.id);
    if (fuentesP.some((f) => f.pep === r.pep && (!f.fuente_codigo || [r.fondo, r.mascara].includes(f.fuente_codigo)))) continue;   // ya vinculada
    const acts = db.prepare('SELECT id, nombre FROM proyecto_actividades WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, p.id);
    const m = r.pep_desc ? emparejar(acts, r.pep_desc) : { actividad: null };
    if (!m.actividad) { out.sinActividad.push({ bpin: r.bpin, pep: r.pep, descripcion: r.pep_desc }); continue; }
    const cod = r.mascara || r.fondo;
    if (r.pep && r.pep.includes('/')) db.prepare("UPDATE proyectos SET codigo_pi = ? WHERE id = ? AND codigo_pi = ''").run(r.pep.split('/')[0], p.id);
    const f = fuentesP.find((x) => x.actividad_id === m.actividad.id && !x.pep && [r.mascara, r.fondo].filter(Boolean).includes(x.fuente_codigo));
    if (f) { db.prepare('UPDATE actividad_fuentes SET pep = ? WHERE id = ?').run(r.pep, f.id); out.vinculadas++; }
    else {
      db.prepare('INSERT INTO actividad_fuentes (tenant_id, proyecto_id, actividad_id, fuente_codigo, fuente_nombre, pep, creado_por) VALUES (?,?,?,?,?,?,?)')
        .run(tenantId, p.id, m.actividad.id, cod, r.fondo_nombre || cod, r.pep, userId);
      out.creadas++;
    }
    asignarCodigosElemento(db, tenantId, p.id);
  }
  return out;
}

// ---- Presupuesto detallado del proyecto (FO-M1-P1-24): registros actividad × fuente con su valor definitivo ----
// filas: [{actividadId, fuenteCodigo, fuenteNombre, ccpetCodigo, ccpetNombre, unidad, cantidad, definitivo}]
export function aplicarPresupuestoDetallado(db, tenantId, proyectoId, filas, vigencia, mes, importId, userId) {
  const llave = (codigo, nombre) => (codigo ? 'c:' + codigo : 'n:' + norm(nombre));
  const grupos = new Map();   // misma actividad + misma fuente en varias filas: se suman
  for (const f of filas) {
    const k = f.actividadId + '|' + llave(f.fuenteCodigo, f.fuenteNombre);
    const g = grupos.get(k) || { ...f, definitivo: 0 };
    g.definitivo += f.definitivo || 0;
    grupos.set(k, g);
  }
  let creadas = 0, actualizadas = 0;
  for (const g of grupos.values()) {
    const existentes = db.prepare('SELECT * FROM actividad_fuentes WHERE tenant_id = ? AND actividad_id = ?').all(tenantId, g.actividadId);
    let f = existentes.find((x) => llave(x.fuente_codigo, x.fuente_nombre) === llave(g.fuenteCodigo, g.fuenteNombre))
      || (g.fuenteCodigo ? existentes.find((x) => !x.fuente_codigo && norm(x.fuente_nombre) === norm(g.fuenteNombre)) : null);
    if (!f) {
      const r = db.prepare('INSERT INTO actividad_fuentes (tenant_id, proyecto_id, actividad_id, fuente_codigo, fuente_nombre, ccpet_codigo, ccpet_nombre, unidad, cantidad, creado_por) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(tenantId, proyectoId, g.actividadId, g.fuenteCodigo, g.fuenteNombre, g.ccpetCodigo || '', g.ccpetNombre || '', g.unidad || '', g.cantidad ?? null, userId);
      f = { id: Number(r.lastInsertRowid) };
      creadas++;
    } else {
      db.prepare(`UPDATE actividad_fuentes SET fuente_codigo = CASE WHEN fuente_codigo = '' THEN ? ELSE fuente_codigo END, fuente_nombre = ?,
        ccpet_codigo = ?, ccpet_nombre = ?, unidad = ?, cantidad = ? WHERE id = ?`)
        .run(g.fuenteCodigo, g.fuenteNombre, g.ccpetCodigo || f.ccpet_codigo, g.ccpetNombre || f.ccpet_nombre, g.unidad || f.unidad, g.cantidad ?? f.cantidad, f.id);
      actualizadas++;
    }
    fijarDefinitivo(db, tenantId, f.id, vigencia, g.definitivo, 'presupuesto:' + importId);   // definitivo de la vigencia del presupuesto
    // el valor definitivo es del PROYECTO (registro actividad × fuente); el seguimiento mensual no se toca
  }
  if (grupos.size) { tocar(db, tenantId, proyectoId, userId); asignarCodigosElemento(db, tenantId, proyectoId); }
  return { registros: grupos.size, creadas, actualizadas };
}

// ---- Prorrateo de la ejecución por proyecto × fuente a los registros actividad × fuente ----
// Pesos = valor definitivo de cada registro en el corte (o el último mes anterior de la vigencia). Se reparte en centavos con
// el método del mayor residuo, así la suma de las actividades da exactamente el total de la fuente.
export function repartir(total, pesos) {
  if (total == null) return pesos.map(() => null);
  const cent = Math.round(total * 100), suma = pesos.reduce((s, p) => s + p, 0);
  if (!suma) return pesos.map(() => null);
  const base = pesos.map((p) => Math.floor((cent * p) / suma));
  let resto = cent - base.reduce((s, x) => s + x, 0);
  const orden = pesos.map((p, i) => ({ i, r: (cent * p) / suma - base[i] })).sort((a, b) => b.r - a.r);
  for (let k = 0; k < orden.length && resto > 0; k++, resto--) base[orden[k].i]++;
  return base.map((x) => x / 100);
}

export function aplicarCorteFuentes(db, tenantId, vigencia, mes, importId) {
  const out = { fuentes: 0, registros: 0, sinRegistros: [], sinDefinitivo: [], difDefinitivo: [] };
  const filas = db.prepare('SELECT * FROM ppto_fuente WHERE tenant_id = ? AND vigencia = ? AND mes = ? AND import_id = ?').all(tenantId, vigencia, mes, importId);
  for (const r of filas) {
    const p = db.prepare('SELECT id, nombre FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(tenantId, r.bpin);
    if (!p) continue;
    const todos = db.prepare('SELECT * FROM actividad_fuentes WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, p.id);
    let recs = r.mascara ? todos.filter((f) => f.fuente_codigo === r.mascara) : [];
    if (!recs.length && r.codigo_fondo) recs = todos.filter((f) => f.fuente_codigo === r.codigo_fondo);
    if (!recs.length && r.fuente) recs = todos.filter((f) => norm(f.fuente_nombre) === norm(r.fuente));
    if (!recs.length) { out.sinRegistros.push({ bpin: r.bpin, fuente: (r.mascara || r.codigo_fondo) + ' ' + r.fuente }); continue; }
    const defs = recs.map((f) => {
      const dv = definitivoDe(db, f.id, vigencia);
      if (dv != null) return dv;   // valor actualizado del proyecto en esa vigencia
      // (datos anteriores) definitivo del corte o del último mes anterior; si no hay, el más cercano posterior de la misma vigencia
      const e = db.prepare('SELECT definitivo FROM fuente_ejecucion WHERE fuente_id = ? AND vigencia = ? AND mes <= ? AND definitivo IS NOT NULL ORDER BY mes DESC LIMIT 1').get(f.id, vigencia, mes)
        || db.prepare('SELECT definitivo FROM fuente_ejecucion WHERE fuente_id = ? AND vigencia = ? AND mes > ? AND definitivo IS NOT NULL ORDER BY mes ASC LIMIT 1').get(f.id, vigencia, mes);
      return e ? e.definitivo : 0;
    });
    let pesos = defs;
    if (!defs.some((d) => d > 0)) {
      if (recs.length === 1) pesos = [1];
      else { out.sinDefinitivo.push({ bpin: r.bpin, fuente: (r.mascara || r.codigo_fondo) + ' ' + r.fuente, registros: recs.length }); continue; }
    }
    const sumaDef = defs.reduce((s, d) => s + d, 0);
    if (r.definitivo != null && Math.abs(sumaDef - r.definitivo) > 1) out.difDefinitivo.push({ bpin: r.bpin, fuente: (r.mascara || r.codigo_fondo) + ' ' + r.fuente, banco: sumaDef, reporte: r.definitivo });
    const C = repartir(r.compromisos, pesos), O = repartir(r.obligaciones, pesos), G = repartir(r.pagos, pesos);
    recs.forEach((f, i) => {
      if (recs.length === 1 && definitivoDe(db, f.id, vigencia) == null && r.definitivo != null) fijarDefinitivo(db, tenantId, f.id, vigencia, r.definitivo, 'reporte:' + importId);
      upsertMes(db, tenantId, f.id, vigencia, mes, { definitivo: null, compromisos: C[i], obligaciones: O[i], pagos: G[i] }, 'prorrateo:' + importId, null);
      out.registros++;
    });
    out.fuentes++;
  }
  return out;
}

// ---- Código de elemento del banco (propio, permanente) para cada registro actividad × fuente ----
// <código del proyecto>/<objetivo>/<producto>/<actividad 2 díg.>/<fuente 2 díg.>. El código del proyecto es el código PI si se
// conoce (p. ej. PI32-102590), si no "BP-" + BPIN. No depende del sistema financiero: el PEP del sistema financiero es solo una referencia.
export function asignarCodigosElemento(db, tenantId, proyectoId) {
  const p = db.prepare('SELECT id, bpin, codigo_pi, codigo_banco FROM proyectos WHERE id = ? AND tenant_id = ?').get(proyectoId, tenantId);
  if (!p) return 0;
  const base = p.codigo_banco || p.codigo_pi || (p.bpin ? 'BP-' + p.bpin : 'BP-' + p.id);   // PI del banco
  const prods = db.prepare('SELECT id, objetivo_especifico FROM proyecto_productos WHERE tenant_id = ? AND proyecto_id = ? ORDER BY orden, id').all(tenantId, proyectoId);
  const objetivos = [];
  const usados = new Set(db.prepare("SELECT codigo_elemento c FROM actividad_fuentes WHERE tenant_id = ? AND codigo_elemento <> ''").all(tenantId).map((x) => x.c));
  let n = 0, prodEnObj = {};
  for (const pr of prods) {
    const ok = norm(pr.objetivo_especifico) || '·';
    if (!objetivos.includes(ok)) objetivos.push(ok);
    const o = objetivos.indexOf(ok) + 1;
    prodEnObj[o] = (prodEnObj[o] || 0) + 1;
    const pi = prodEnObj[o];
    const acts = db.prepare('SELECT id FROM proyecto_actividades WHERE producto_id = ? ORDER BY orden, id').all(pr.id);
    acts.forEach((a, ai) => {
      const fts = db.prepare('SELECT id, codigo_elemento FROM actividad_fuentes WHERE actividad_id = ? ORDER BY id').all(a.id);
      let fi = 0;
      for (const f of fts) {
        fi++;
        if (f.codigo_elemento) continue;
        let k = fi, codigo;
        do { codigo = base + '/' + o + '/' + pi + '/' + String(ai + 1).padStart(2, '0') + '/' + String(k).padStart(2, '0'); k++; } while (usados.has(codigo));
        db.prepare('UPDATE actividad_fuentes SET codigo_elemento = ? WHERE id = ?').run(codigo, f.id);
        usados.add(codigo); n++;
      }
    });
  }
  return n;
}

// Fusiona una actividad que solo existe en el presupuesto (con fuentes) con su par de la MGA (sin fuentes):
// se conserva el nombre y el producto de la MGA, y se le pasan las fuentes (con su código de elemento y seguimiento) y los contratos.
export function fusionarDuplicadas(db, tenantId, proyectoId) {
  const acts = db.prepare('SELECT a.*, (SELECT COUNT(*) FROM actividad_fuentes f WHERE f.actividad_id = a.id) nf FROM proyecto_actividades a WHERE a.tenant_id = ? AND a.proyecto_id = ?').all(tenantId, proyectoId);
  const mga = acts.filter((a) => a.en_mga && !a.nf);
  let n = 0;
  for (const s of acts.filter((a) => !a.en_mga && a.nf)) {
    const m = emparejar(mga, s.nombre).actividad;
    if (!m) continue;
    db.prepare('UPDATE actividad_fuentes SET actividad_id = ? WHERE actividad_id = ?').run(m.id, s.id);
    db.prepare('UPDATE contratos SET actividad_id = ? WHERE actividad_id = ?').run(m.id, s.id);
    db.prepare('DELETE FROM proyecto_actividades WHERE id = ?').run(s.id);
    mga.splice(mga.indexOf(m), 1);
    n++;
  }
  return n;
}

// ---- Egresos de inversión por rubro (BPIN + producto + fuente) → registros actividad × fuente ----
// definitivo → proyecto (registro); compromisos/obligaciones/pagos → seguimiento del mes. Varias actividades en el producto:
// se reparte por el costo vigente PIIP de cada actividad (si no lo hay, por el costo MGA; si tampoco, en partes iguales).
export function aplicarRubros(db, tenantId, vigencia, mes, importId, filas, userId) {
  const out = { grupos: 0, registros: 0, creados: 0, exactos: 0, prorrateados: 0, proyectos: 0, sinProyecto: [], sinProducto: [], sinActividades: [] };
  const G = new Map();
  for (const f of filas) {
    const k = f.bpin + '|' + f.producto + '|' + f.fuente;
    const g = G.get(k) || { ...f, definitivo: 0, compromisos: 0, obligaciones: 0, pagos: 0 };
    g.definitivo += f.definitivo || 0; g.compromisos += f.compromisos || 0; g.obligaciones += f.obligaciones || 0; g.pagos += f.pagos || 0;
    G.set(k, g);
  }
  const tocados = new Set();
  for (const g of G.values()) {
    out.grupos++;
    const p = db.prepare('SELECT id FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(tenantId, g.bpin);
    if (!p) { if (!out.sinProyecto.includes(g.bpin)) out.sinProyecto.push(g.bpin); continue; }
    const pr = db.prepare('SELECT id FROM proyecto_productos WHERE tenant_id = ? AND proyecto_id = ? AND codigo_catalogo = ?').get(tenantId, p.id, g.producto);
    if (!pr) { out.sinProducto.push(g.bpin + ' ' + g.producto); continue; }
    const acts = db.prepare('SELECT * FROM proyecto_actividades WHERE tenant_id = ? AND producto_id = ? ORDER BY orden, id').all(tenantId, pr.id);
    if (!acts.length) { out.sinActividades.push(g.bpin + ' ' + g.producto); continue; }
    let pesos = acts.map((a) => a.piip_vigente || 0);
    if (!pesos.some((x) => x > 0)) pesos = acts.map((a) => a.costo || 0);
    if (!pesos.some((x) => x > 0)) pesos = acts.map(() => 1);
    const exacto = acts.length === 1;
    const D = repartir(g.definitivo, pesos), C = repartir(g.compromisos, pesos), O = repartir(g.obligaciones, pesos), P = repartir(g.pagos, pesos);
    acts.forEach((a, i) => {
      let f = db.prepare('SELECT * FROM actividad_fuentes WHERE tenant_id = ? AND actividad_id = ? AND fuente_codigo = ?').get(tenantId, a.id, g.fuente);
      if (!f) {
        const r = db.prepare('INSERT INTO actividad_fuentes (tenant_id, proyecto_id, actividad_id, fuente_codigo, fuente_nombre, ccpet_codigo, creado_por) VALUES (?,?,?,?,?,?,?)')
          .run(tenantId, p.id, a.id, g.fuente, g.nombreFuente || g.fuente, g.ccpet || '', userId);
        f = { id: Number(r.lastInsertRowid) }; out.creados++;
      }
      db.prepare('UPDATE actividad_fuentes SET ccpet_codigo = CASE WHEN ccpet_codigo = \'\' THEN ? ELSE ccpet_codigo END WHERE id = ?').run(g.ccpet || '', f.id);
      fijarDefinitivo(db, tenantId, f.id, vigencia, D[i], (exacto ? 'egresos:' : 'prorrateo-egresos:') + importId);
      upsertMes(db, tenantId, f.id, vigencia, mes, { definitivo: null, compromisos: C[i], obligaciones: O[i], pagos: P[i] }, (exacto ? 'egresos:' : 'prorrateo:') + importId, null);
      out.registros++;
    });
    if (exacto) out.exactos++; else out.prorrateados++;
    tocados.add(p.id);
  }
  for (const pid of tocados) { tocar(db, tenantId, pid, userId); asignarCodigosElemento(db, tenantId, pid); }
  out.proyectos = tocados.size;
  return out;
}
