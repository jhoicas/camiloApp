// Importación de archivos del municipio usando EXACTAMENTE las reglas del prototipo (src/core/core.cjs).
// Flujo en dos pasos, igual que en el prototipo: 1) leer y previsualizar, 2) confirmar ("Guardar en el banco").
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tx } from './db.js';
import { leerEjecucion, corteDesdeNombre } from './ejecucion.js';
import { aplicarCorteSap, aplicarCorteProductos, aplicarPresupuestoDetallado, guardarCadena, aplicarCorteFuentes, vincularPepAutomatico, aplicarRubros } from './cadena.js';
import { leerPresupuestoDetallado, corteDesdeFecha, emparejar } from './presupuesto.js';
import { leerRubros } from './rubros.js';
import { leerPdt, guardarPdt, homologarAutomatico } from './pdt.js';
import { leerPdd } from './pdd.js';
import * as MZ from './matriz.js';
import { cuatrienio, vigenciaValida, vigenciaPorDefecto, yy } from './vigencias.js';
import { leerFichasPiip, repararBpin, crearOCompletarFichas } from './piipfichas.js';
import { ErrorUsuario } from './servicios.js';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');
export const CORE = require('./core/core.cjs');

export const TIPOS = {
  anexo: { nombre: 'Anexo 1 – Matriz de seguimiento del PDM', permiso: 'pdm.importar' },
  piip:  { nombre: 'PIIP – Proyecto seguimiento actividades acumulado', permiso: 'piip.importar' },
  ejecucion: { nombre: 'Ejecución presupuestal por elemento PEP (Z080)', permiso: 'ejecucion.importar' },
  presupuesto: { nombre: 'Presupuesto detallado del proyecto (actividad × fuente)', permiso: 'ejecucion.importar' },
  pdt: { nombre: 'Plan de Desarrollo Territorial (base de metas de producto)', permiso: 'pdm.importar' },
};

// Igual que readWorkbook() del prototipo: {hoja: filas[][]} con raw:true y defval:''.
export function leerLibro(buf) {
  let wb;
  // CSV (texto): UTF-8 o, si trae caracteres inválidos, Windows-1252 (los CSV que exporta PIIP); los valores quedan como texto
  const esZip = buf[0] === 0x50 && buf[1] === 0x4b, esXls = buf[0] === 0xd0 && buf[1] === 0xcf;
  if (!esZip && !esXls) {
    let t = new TextDecoder('utf-8').decode(buf);
    if (t.includes('\uFFFD')) t = new TextDecoder('windows-1252').decode(buf);
    try { wb = XLSX.read(t.replace(/^\uFEFF/, ''), { type: 'string', raw: true }); } catch { throw new ErrorUsuario('No se pudo leer el archivo.'); }
    const sheets = {};
    wb.SheetNames.forEach((n) => { sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }); });
    return { sheets, names: wb.SheetNames };
  }
  try { wb = XLSX.read(buf, { type: 'buffer' }); }
  catch { throw new ErrorUsuario('No se pudo leer el archivo. Debe ser un Excel (.xlsx o .xls).'); }
  const sheets = {};
  wb.SheetNames.forEach((n) => { sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: '' }); });
  return { sheets, names: wb.SheetNames };
}

function parsear(tipo, buf, opciones = {}) {
  const { sheets, names } = leerLibro(buf);
  try {
    if (tipo === 'ejecucion') return leerRubros(sheets) || leerEjecucion(sheets, opciones.columnas);
    if (tipo === 'presupuesto') return leerPresupuestoDetallado(sheets);
    if (tipo === 'pdt') return leerPdt(sheets);
    if (tipo === 'anexo') {
      // Anexo 1 del municipio o, si no tiene la hoja «Matriz indicadores», el Plan de Desarrollo Departamental (hoja «Catálogo MP»)
      try { return CORE.parseAnexo(sheets); } catch (e) { const pdd = leerPdd(sheets); if (pdd) return pdd; throw e; }
    }
    const piip = CORE.readPiip(sheets[names[0]]);
    piip.fichas = leerFichasPiip(sheets[names[0]]) || [];
    return piip;
  } catch (e) { throw new ErrorUsuario(e.message || String(e)); }
}

export function previsualizar(db, ctx, tipo, archivo, buf, uploadsDir, opciones = {}) {
  if (!TIPOS[tipo]) throw new ErrorUsuario('Tipo de importación desconocido.');
  const sha256 = createHash('sha256').update(buf).digest('hex');
  if (tipo === 'ejecucion' && !opciones.columnas) {
    // Reutilizar las columnas que el municipio confirmó en la última carga
    const u = db.prepare("SELECT resumen_json FROM imports WHERE tenant_id = ? AND tipo = 'ejecucion' AND estado = 'guardado' ORDER BY id DESC LIMIT 1").get(ctx.tenant.id);
    if (u) opciones = { ...opciones, columnas: JSON.parse(u.resumen_json).columnas };
  }
  const data = parsear(tipo, buf, opciones);
  const avisos = [];
  let resumen, periodo;
  if (tipo === 'pdt') {
    periodo = null;
    resumen = { hoja: data.hoja, metas: data.filas.length, productos: new Set(data.filas.map((f) => f.codProducto)).size, lineas: new Set(data.filas.map((f) => f.linea)).size,
      productosBanco: db.prepare("SELECT COUNT(*) n FROM proyecto_productos WHERE tenant_id = ? AND codigo_catalogo <> ''").get(ctx.tenant.id).n };
    avisos.push('Al guardar se homologan automáticamente los productos de los proyectos con su meta (por código de producto y BPIN) y la transcripción toma el texto literal de la meta en el PDT. Lo homologado a mano no se cambia.');
    if (!db.prepare('SELECT 1 FROM pdm_vigente WHERE tenant_id = ?').get(ctx.tenant.id)) avisos.push('Aún no hay un Anexo 1 cargado: solo se podrá llenar la transcripción.');
  } else if (tipo === 'presupuesto') {
    const m = data.meta;
    let corte = (opciones.vigencia && opciones.mes) ? { vigencia: +opciones.vigencia, mes: +opciones.mes } : (corteDesdeFecha(archivo) || corteDesdeNombre(archivo));
    if (corte && m.vigencia && corte.vigencia !== m.vigencia) corte = { vigencia: m.vigencia, mes: corte.vigencia < m.vigencia ? 1 : 12 };
    periodo = corte ? corte.vigencia + '-' + String(corte.mes).padStart(2, '0') : null;
    const p = m.bpin ? db.prepare('SELECT id, nombre FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(ctx.tenant.id, m.bpin) : null;
    // Solo se emparejan actividades de la vigencia del presupuesto (o sin vigencia propia): cada vigencia tiene sus actividades, como en el sistema financiero
    const acts = p ? db.prepare('SELECT id, nombre FROM proyecto_actividades WHERE tenant_id = ? AND proyecto_id = ? AND (vigencia IS NULL OR ? IS NULL OR vigencia = ?)')
      .all(ctx.tenant.id, p.id, corte ? corte.vigencia : null, corte ? corte.vigencia : null) : [];
    const nombres = [...new Set(data.filas.map((f) => f.actividad))];
    const pares = nombres.map((n) => ({ nombre: n, ...emparejar(acts, n) }));
    data.emparejamiento = Object.fromEntries(pares.filter((x) => x.actividad).map((x) => [x.nombre, x.actividad.id]));
    data.proyectoId = p ? p.id : null;
    const T = data.filas.reduce((s, f) => s + (f.definitivo || 0), 0), G = data.filas.reduce((s, f) => s + (f.porGestionar || 0), 0);
    resumen = { formato: 'detalle', corte, corteNombre: corte ? CORE.MESES[corte.mes - 1] + ' ' + corte.vigencia : null, meta: m, proyectoBanco: p ? p.nombre : null,
      registros: data.filas.length, actividades: nombres.length, fuentes: new Set(data.filas.map((f) => f.fuenteCodigo + '|' + f.fuenteNombre)).size,
      totalApropiado: T, porGestionar: G, emparejadas: pares.filter((x) => x.actividad).length,
      sinPareja: pares.filter((x) => !x.actividad).map((x) => ({ nombre: x.nombre, sugerida: x.sugerida ? x.sugerida.nombre : null })) };
    if (p && resumen.sinPareja.length) avisos.push(resumen.sinPareja.length + ' actividad(es) del presupuesto no están en el banco' + (corte ? ' para la vigencia ' + corte.vigencia : '') + ': al guardar se crean en su producto' + (corte ? ' con vigencia ' + corte.vigencia : '') + '.');
    if (!m.bpin) avisos.push('El archivo no trae el código BPIN en el encabezado.');
    else if (!p) { resumen.puedeCrearFicha = true; avisos.push('El BPIN ' + m.bpin + ' no está en el banco. Puedes crear la ficha desde este presupuesto (objetivos, productos y actividades) o importar primero el XML de la MGA.'); }
    if (!corte) avisos.push('No se pudo saber el mes de corte por el nombre del archivo. Indícalo antes de guardar.');
    if (p && resumen.sinPareja.length) avisos.push(resumen.sinPareja.length + ' actividad(es) del presupuesto no tienen una actividad igual en la ficha (MGA); esas filas no se cargan.');
    if (data.filas.some((f) => !f.fuenteCodigo && /por asignar/i.test(f.fuenteNombre) && !f.definitivo)) avisos.push('Hay actividades con fuente «Por asignar» sin valor apropiado: se muestran como recursos por gestionar y no crean registro.');
  } else if (tipo === 'ejecucion') {
    const corte = (opciones.vigencia && opciones.mes) ? { vigencia: +opciones.vigencia, mes: +opciones.mes } : (corteDesdeNombre(archivo) || corteDesdeFecha(archivo));
    periodo = corte ? corte.vigencia + '-' + String(corte.mes).padStart(2, '0') : null;
    const bpins = [...new Set(data.filas.map((f) => f.bpin).filter(Boolean))];
    const enBanco = bpins.length ? db.prepare(`SELECT COUNT(*) n FROM proyectos WHERE tenant_id = ? AND bpin IN (${bpins.map(() => '?').join(',')})`).get(ctx.tenant.id, ...bpins).n : 0;
    const peps = data.formato === 'pep' ? [...new Set(data.filas.map((f) => f.pep))] : [];
    let vinculadas = peps.length ? db.prepare(`SELECT COUNT(*) n FROM actividad_fuentes WHERE tenant_id = ? AND pep IN (${peps.map(() => '?').join(',')})`).get(ctx.tenant.id, ...peps).n : 0;
    if (data.formato === 'rubro') {   // productos del banco que cruzan por BPIN + código de producto
      const llaves = new Set(data.filas.map((f) => f.bpin + '|' + f.producto));
      vinculadas = db.prepare("SELECT p.bpin, pp.codigo_catalogo c FROM proyecto_productos pp JOIN proyectos p ON p.id = pp.proyecto_id WHERE pp.tenant_id = ? AND pp.codigo_catalogo <> ''").all(ctx.tenant.id).filter((x) => llaves.has(x.bpin + '|' + x.c)).length;
    }
    if (data.formato === 'fuente') {   // registros actividad × fuente del banco que reciben prorrateo
      vinculadas = 0;
      for (const f of data.filas) {
        const p = db.prepare('SELECT id FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(ctx.tenant.id, f.bpin);
        if (p) vinculadas += db.prepare('SELECT COUNT(*) n FROM actividad_fuentes WHERE tenant_id = ? AND proyecto_id = ? AND (fuente_codigo = ? OR fuente_codigo = ?)').get(ctx.tenant.id, p.id, f.mascara || '-', f.codigoFondo || '-').n;
      }
    }
    if (data.formato === 'producto') {   // productos del banco que cruzan por BPIN + código de producto
      const llaves = new Set(data.filas.map((f) => f.bpin + '|' + f.codigo));
      vinculadas = db.prepare("SELECT p.bpin, pp.codigo_catalogo c FROM proyecto_productos pp JOIN proyectos p ON p.id = pp.proyecto_id WHERE pp.tenant_id = ? AND pp.codigo_catalogo <> ''").all(ctx.tenant.id).filter((x) => llaves.has(x.bpin + '|' + x.c)).length;
    }
    const T = data.filas.reduce((s, f) => ({ d: s.d + (f.definitivo || 0), o: s.o + (f.obligaciones || 0), p: s.p + (f.pagos || 0) }), { d: 0, o: 0, p: 0 });
    resumen = { formato: data.formato, corte, corteNombre: corte ? CORE.MESES[corte.mes - 1] + ' ' + corte.vigencia : null, hoja: data.hoja, filas: data.filas.length, bpins: bpins.length, proyectosEnBanco: enBanco,
      peps: peps.length, fuentesVinculadas: vinculadas, totales: T, columnas: data.columnas, numericas: data.numericas, sinBpin: data.filas.filter((f) => !f.bpin).length };
    if (!corte) avisos.push('No se pudo saber el mes de corte por el nombre del archivo. Indícalo antes de guardar.');
    const hoy = new Date();
    if (corte && (corte.vigencia > hoy.getFullYear() || (corte.vigencia === hoy.getFullYear() && corte.mes > hoy.getMonth() + 1))) {
      avisos.push('El nombre del archivo indica un corte futuro (' + CORE.MESES[corte.mes - 1] + ' ' + corte.vigencia + '). Indica el mes y la vigencia correctos antes de guardar.');
      resumen.corteFuturo = true;
    }
    if (data.formato === 'rubro') avisos.push('Egresos de inversión por rubro: el presupuesto definitivo va al proyecto (registro actividad × fuente) y compromisos, obligaciones y pagos al seguimiento del mes. Si un producto tiene varias actividades, se reparte según el costo vigente PIIP de cada una (queda marcado «prorrateo»).');
    if (data.formato === 'fuente') avisos.push('Formato por proyecto × fuente: los compromisos, obligaciones y pagos de cada fuente se reparten entre sus actividades en proporción a su valor definitivo (quedan marcados como «prorrateo»).');
    if (corte && db.prepare('SELECT 1 FROM sap_ejecucion WHERE tenant_id = ? AND vigencia = ? AND mes = ?').get(ctx.tenant.id, corte.vigencia, corte.mes)) avisos.push('Ya hay un reporte guardado para ' + resumen.corteNombre + '; si confirmas, se reemplaza.');
    ['obligaciones', 'pagos', 'definitivo'].forEach((k) => { if (!T[k[0]]) avisos.push('La columna de ' + k + ' («' + (data.columnas[k] || '?') + '») suma cero en todo el reporte. Revisa si es la columna correcta.'); });
    if (!vinculadas) avisos.push(data.formato === 'producto'
      ? 'Ningún producto del banco cruza todavía por BPIN + código de producto. Importa el XML de la MGA de cada proyecto (trae el código del catálogo) y se llenarán solos.'
      : 'Ninguna actividad del banco tiene aún estos elementos PEP. Después de guardar, vincula las fuentes de cada actividad en la ficha del proyecto y se llenarán solas.');
  } else if (tipo === 'anexo') {
    periodo = data.corte || null;
    resumen = { titulo: data.titulo, corte: data.corte, metas: data.metas.length, lineas: Object.keys(data.lineas).length,
      proyectos: data.proyectos.length, fuentes: data.fuentes.length, ods: Object.keys(data.odsNombres).length, formato: data.formato || 'anexo' };
    if (data.formato === 'pdd') {
      resumen.ods = new Set(data.metas.map((m) => m.ods).filter(Boolean)).size;
      resumen.inversion = data.metas.reduce((s, m) => s + m.i24 + m.i25 + m.i26 + m.i27, 0);
      avisos.push('Plan de Desarrollo Departamental: se cargan las metas de producto (hoja «Catálogo MP») con su inversión programada 2024–2027. El avance por vigencia se registra después.');
    } else if (!data.corte) avisos.push('El archivo no indica la fecha de corte en la hoja de instrucciones.');
  } else {
    periodo = data.period;
    const rep = repararBpin(db, ctx.tenant.id, data.fichas, data.cat);
    const enBanco = data.fichas.filter((f) => f.bpin && db.prepare('SELECT 1 FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(ctx.tenant.id, f.bpin)).length;
    resumen = { periodo: data.period, periodoNombre: CORE.pName(data.period), corte: data.corte, actividades: data.rows,
      proyectos: Object.keys(data.cat.proyectos).length, entidad: data.entidad, fichasEnBanco: enBanco, fichasNuevas: data.fichas.filter((f) => f.bpin).length - enBanco,
      bpinReparados: rep.reparados, bpinSinReparar: rep.sinReparar };
    if (rep.reparados) avisos.push('El BPIN venía dañado (notación científica, el CSV se abrió en Excel) en ' + rep.reparados + ' proyectos; se recuperó con el ProyectoId de PIIP o el nombre del proyecto.');
    if (rep.sinReparar.length) avisos.push(rep.sinReparar.length + ' proyecto(s) con el BPIN dañado no se pudieron recuperar: exporta de nuevo el reporte desde PIIP sin abrirlo en Excel, o carga primero el reporte en Excel.');
    if (data.extra) avisos.push('El archivo traía más de un periodo; se tomó ' + CORE.pName(data.period) + '.');
    if (data.entidad && data.entidad !== ctx.tenant.codigo_dane)
      avisos.push('Atención: el reporte es de la entidad ' + data.entidad + ' y este municipio tiene código DANE ' + ctx.tenant.codigo_dane + '. Verifique que sea el archivo correcto antes de guardar.');
    if (db.prepare('SELECT 1 FROM piip_periodos WHERE tenant_id = ? AND periodo = ?').get(ctx.tenant.id, data.period))
      avisos.push(CORE.pName(data.period) + ' ya estaba guardado; si confirma, se reemplaza.');
  }
  const dup = db.prepare("SELECT id, importado_en FROM imports WHERE tenant_id = ? AND sha256 = ? AND estado = 'guardado'").get(ctx.tenant.id, sha256);
  if (dup) avisos.push('Este mismo archivo ya se guardó antes (importación #' + dup.id + ').');
  resumen.avisos = avisos;

  // Se conserva el archivo original (trazabilidad: qué archivo produjo cada cifra).
  const dir = join(uploadsDir, String(ctx.tenant.id));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, sha256 + '.xlsx'), buf);

  const r = db.prepare('INSERT INTO imports (tenant_id, tipo, archivo, sha256, periodo, resumen_json, data_json, importado_por) VALUES (?,?,?,?,?,?,?,?)')
    .run(ctx.tenant.id, tipo, String(archivo).slice(0, 255), sha256, periodo, JSON.stringify(resumen), JSON.stringify(data), ctx.user.id);
  return { id: Number(r.lastInsertRowid), tipo, archivo, sha256, resumen };
}

function pendiente(db, tenantId, id) {
  const imp = db.prepare("SELECT * FROM imports WHERE id = ? AND tenant_id = ?").get(id, tenantId);
  if (!imp) throw new ErrorUsuario('Importación no encontrada.', 404);
  if (imp.estado !== 'pendiente') throw new ErrorUsuario('Esta importación ya fue ' + imp.estado + '.', 409);
  return imp;
}

export function confirmar(db, ctx, id, opciones = {}) {
  const tenantId = ctx.tenant.id;
  const imp = pendiente(db, tenantId, id);
  const data = JSON.parse(imp.data_json);
  let extra = {};
  if (imp.tipo === 'presupuesto' || imp.tipo === 'ejecucion') {
    // El corte puede venir del nombre del archivo o indicarlo el usuario al confirmar
    const rs = JSON.parse(imp.resumen_json);
    let corte = rs.corte;
    if (rs.corteFuturo && !(opciones.vigencia && opciones.mes && (+opciones.vigencia !== corte.vigencia || +opciones.mes !== corte.mes || opciones.confirmarCorte))) throw new ErrorUsuario('El corte del nombre del archivo es futuro: indica el mes y la vigencia correctos.');
    if (opciones.vigencia && opciones.mes) corte = { vigencia: Number(opciones.vigencia), mes: Number(opciones.mes) };
    if (!corte || !Number.isInteger(corte.vigencia) || corte.vigencia < 2000 || corte.vigencia > 2100 || !(corte.mes >= 1 && corte.mes <= 12))
      throw new ErrorUsuario('Indica la vigencia y el mes de corte del reporte.');
    extra.corte = corte;
  }
  if (imp.tipo === 'presupuesto' && !data.proyectoId && !opciones.crearFicha) throw new ErrorUsuario('El proyecto (BPIN ' + (data.meta.bpin || '—') + ') no está en el banco. Crea la ficha desde este presupuesto o importa primero su XML de la MGA.');
  if (imp.tipo === 'presupuesto' && !data.proyectoId && !data.meta.bpin) throw new ErrorUsuario('El archivo no trae BPIN; no se puede crear la ficha.');
  tx(db, () => {
    if (imp.tipo === 'pdt') {
      extra.aplicado = { metas: guardarPdt(db, tenantId, imp.id, data.filas), ...homologarAutomatico(db, tenantId), formato: 'pdt' };
    } else if (imp.tipo === 'presupuesto') {
      const { vigencia, mes } = extra.corte;
      if (!data.proyectoId) {
        // Ficha nueva desde la cadena de valor del presupuesto (objetivo específico → producto MGA → actividad)
        const ya = db.prepare('SELECT id FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(tenantId, data.meta.bpin);
        if (ya) data.proyectoId = ya.id;
        else {
          const r = db.prepare("INSERT INTO proyectos (tenant_id, bpin, nombre, dependencia, origen, creado_por, actualizado_por) VALUES (?,?,?,?, 'Presupuesto detallado', ?, ?)")
            .run(tenantId, data.meta.bpin, (data.meta.proyecto || 'Proyecto BPIN ' + data.meta.bpin).slice(0, 300), (data.meta.entidad || '').slice(0, 120), ctx.user.id, ctx.user.id);
          data.proyectoId = Number(r.lastInsertRowid);
          const prods = new Map();
          for (const f of data.filas) {
            if (/^por asignar$/i.test(f.fuenteNombre) && !f.definitivo && !f.porGestionar) continue;
            const k = f.producto || 'Producto sin nombre';
            const pr = prods.get(k) || { nombre: k, unidad: '', indicador: '', meta: 0, costo: 0, objetivoEspecifico: f.objetivo || '', codigoCatalogo: '', actividades: new Map() };
            const a = pr.actividades.get(f.actividad) || { nombre: f.actividad, etapa: 'Inversión', costo: 0, periodos: [] };
            a.costo += (f.definitivo || 0) + (f.porGestionar || 0); pr.costo += (f.definitivo || 0) + (f.porGestionar || 0);
            pr.actividades.set(f.actividad, a); prods.set(k, pr);
          }
          guardarCadena(db, tenantId, data.proyectoId, [...prods.values()].map((p) => ({ ...p, actividades: [...p.actividades.values()] })));
          const acts = db.prepare('SELECT id, nombre FROM proyecto_actividades WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, data.proyectoId);
          data.emparejamiento = Object.fromEntries(acts.map((a) => [a.nombre, a.id]));
          extra.fichaCreada = data.proyectoId;
        }
      }
      else {
        // Proyecto existente: las actividades del presupuesto que no están en el banco se crean en su producto, con la vigencia del presupuesto
        const nrm = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
        const prods = db.prepare('SELECT id, nombre FROM proyecto_productos WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, data.proyectoId);
        let nuevas = 0, nuevosProd = 0;
        for (const f of data.filas) {
          if (data.emparejamiento[f.actividad] || !(f.tieneValor || f.fuenteCodigo)) continue;
          let pr = prods.find((x) => nrm(x.nombre) === nrm(f.producto)) || (f.producto ? emparejar(prods, f.producto).actividad : null);
          if (!pr) {
            const r = db.prepare("INSERT INTO proyecto_productos (tenant_id, proyecto_id, orden, nombre, objetivo_especifico, en_mga) VALUES (?,?,?,?,?,0)")
              .run(tenantId, data.proyectoId, prods.length, (f.producto || 'Producto sin nombre').slice(0, 400), (f.objetivo || '').slice(0, 600));
            pr = { id: Number(r.lastInsertRowid), nombre: f.producto || 'Producto sin nombre' }; prods.push(pr); nuevosProd++;
          }
          const r = db.prepare("INSERT INTO proyecto_actividades (tenant_id, proyecto_id, producto_id, orden, nombre, etapa, costo, en_mga, vigencia) VALUES (?,?,?,?,?,'Inversión',?,0,?)")
            .run(tenantId, data.proyectoId, pr.id, 999, String(f.actividad).slice(0, 400), null, vigencia);
          data.emparejamiento[f.actividad] = Number(r.lastInsertRowid); nuevas++;
        }
        if (nuevas) extra.actividadesCreadas = { actividades: nuevas, productos: nuevosProd, vigencia };
      }
      const filas = data.filas.filter((f) => data.emparejamiento[f.actividad] && (f.tieneValor || f.fuenteCodigo)).map((f) => ({ ...f, actividadId: data.emparejamiento[f.actividad] }));
      if (data.meta.codigoPi) db.prepare("UPDATE proyectos SET codigo_pi = ? WHERE id = ? AND codigo_pi = ''").run(data.meta.codigoPi.slice(0, 40), data.proyectoId);
      extra.aplicado = { ...aplicarPresupuestoDetallado(db, tenantId, data.proyectoId, filas, vigencia, mes, imp.id, ctx.user.id), formato: 'detalle', proyectoId: data.proyectoId };
      db.prepare('UPDATE imports SET periodo = ? WHERE id = ?').run(vigencia + '-' + String(mes).padStart(2, '0'), imp.id);
    } else if (imp.tipo === 'ejecucion') {
      const { vigencia, mes } = extra.corte;
      if (data.formato === 'rubro') {
        const a = aplicarRubros(db, tenantId, vigencia, mes, imp.id, data.filas, ctx.user.id);
        extra.aplicado = { ...a, actualizadas: a.registros, fuentes: a.grupos, formato: 'rubro' };
      } else if (data.formato === 'fuente') {
        const ins = db.prepare('INSERT INTO ppto_fuente (tenant_id, import_id, vigencia, mes, bpin, proyecto_sap, mascara, codigo_fondo, fuente, definitivo, compromisos, obligaciones, pagos) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
        db.prepare('DELETE FROM ppto_fuente WHERE tenant_id = ? AND vigencia = ? AND mes = ?').run(tenantId, vigencia, mes);
        for (const r of data.filas) ins.run(tenantId, imp.id, vigencia, mes, r.bpin, r.proyecto, r.mascara, r.codigoFondo, r.fuente, r.definitivo, r.compromisos, r.obligaciones, r.pagos);
        const a = aplicarCorteFuentes(db, tenantId, vigencia, mes, imp.id);
        extra.aplicado = { ...a, actualizadas: a.registros, formato: 'fuente' };
      } else if (data.formato === 'producto') {
        db.prepare('DELETE FROM ppto_producto WHERE tenant_id = ? AND vigencia = ? AND mes = ?').run(tenantId, vigencia, mes);
        const ins = db.prepare(`INSERT INTO ppto_producto (tenant_id, import_id, vigencia, mes, bpin, codigo, producto, fuentes, definitivo, compromisos, obligaciones, pagos, spi_vigente, spi_obligado, meta_vigencia, avance_fisico, estado_cruce, observaciones)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const r of data.filas) ins.run(tenantId, imp.id, vigencia, mes, r.bpin, r.codigo, r.producto, r.fuentes, r.definitivo, r.compromisos, r.obligaciones, r.pagos, r.spiVigente, r.spiObligado, r.metaVigencia, r.avanceFisico, r.estadoCruce, r.observaciones);
        const a = aplicarCorteProductos(db, tenantId, vigencia, mes, imp.id);
        extra.aplicado = { fuentes: a.productos, actualizadas: a.actualizados, formato: 'producto' };
      } else {
        db.prepare('DELETE FROM sap_ejecucion WHERE tenant_id = ? AND vigencia = ? AND mes = ?').run(tenantId, vigencia, mes);
        const ins = db.prepare(`INSERT INTO sap_ejecucion (tenant_id, import_id, vigencia, mes, bpin, proyecto_sap, pep, pep_desc, fondo, fondo_nombre, mascara, meta_codigo, meta_desc, definitivo, compromisos, obligaciones, pagos)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
        for (const r of data.filas) ins.run(tenantId, imp.id, vigencia, mes, r.bpin, r.proyecto, r.pep, r.pepDesc, r.fondo, r.fondoNombre, r.mascara || '', r.metaCodigo, r.metaDesc, r.definitivo, r.compromisos ?? null, r.obligaciones, r.pagos);
        const vinc = vincularPepAutomatico(db, tenantId, vigencia, mes, ctx.user.id);
        extra.aplicado = { ...aplicarCorteSap(db, tenantId, vigencia, mes), formato: 'pep', vinculadasAuto: vinc.vinculadas, creadasAuto: vinc.creadas, sinActividad: vinc.sinActividad };
      }
      db.prepare('UPDATE imports SET periodo = ? WHERE id = ?').run(vigencia + '-' + String(mes).padStart(2, '0'), imp.id);
    } else if (imp.tipo === 'anexo') {
      db.prepare('INSERT INTO pdm_vigente (tenant_id, import_id) VALUES (?,?) ON CONFLICT(tenant_id) DO UPDATE SET import_id = excluded.import_id').run(tenantId, imp.id);
      extra.homologacion = homologarAutomatico(db, tenantId);
    } else {
      // Mismo comportamiento que "savePiip" del prototipo: el catálogo se acumula, el mes se reemplaza.
      const prev = db.prepare('SELECT data_json FROM piip_catalogo WHERE tenant_id = ?').get(tenantId);
      const cat = prev ? JSON.parse(prev.data_json) : {};
      ['proyectos', 'productos', 'actividades'].forEach((k) => { cat[k] = Object.assign({}, cat[k] || {}, data.cat[k]); });
      db.prepare('INSERT INTO piip_catalogo (tenant_id, data_json) VALUES (?,?) ON CONFLICT(tenant_id) DO UPDATE SET data_json = excluded.data_json').run(tenantId, JSON.stringify(cat));
      const body = { periodo: data.period, archivo: imp.archivo, corte: data.corte, cargadoEn: new Date().toISOString(), act: data.act, ind: data.ind };
      db.prepare('INSERT INTO piip_periodos (tenant_id, periodo, import_id, data_json) VALUES (?,?,?,?) ON CONFLICT(tenant_id, periodo) DO UPDATE SET import_id = excluded.import_id, data_json = excluded.data_json')
        .run(tenantId, data.period, imp.id, JSON.stringify(body));
      if (opciones.crearFichas && data.fichas && data.fichas.length) { extra.fichas = crearOCompletarFichas(db, tenantId, data.fichas, ctx.user.id); extra.homologacion = homologarAutomatico(db, tenantId); }
    }
    db.prepare("UPDATE imports SET estado = 'guardado', confirmado_en = ? WHERE id = ?").run(new Date().toISOString(), imp.id);
  });
  return { id: imp.id, tipo: imp.tipo, periodo: extra.corte ? extra.corte.vigencia + '-' + String(extra.corte.mes).padStart(2, '0') : imp.periodo, ...extra };
}

export function descartar(db, ctx, id) {
  const imp = pendiente(db, ctx.tenant.id, id);
  db.prepare("UPDATE imports SET estado = 'descartado' WHERE id = ?").run(imp.id);
  return { id: imp.id };
}

export function historial(db, tenantId) {
  return db.prepare(`SELECT i.id, i.tipo, i.estado, i.archivo, i.sha256, i.periodo, i.resumen_json, i.importado_en, i.confirmado_en, u.nombre AS importado_por
    FROM imports i JOIN users u ON u.id = i.importado_por WHERE i.tenant_id = ? ORDER BY i.id DESC LIMIT 200`).all(tenantId)
    .map(({ resumen_json, ...r }) => ({ ...r, resumen: JSON.parse(resumen_json) }));
}

// ---- Vistas calculadas con las funciones del prototipo ----
function editsDe(db, tenantId) {
  const e = {};
  db.prepare('SELECT meta_key, data_json FROM meta_edits WHERE tenant_id = ?').all(tenantId).forEach((r) => { e[r.meta_key] = JSON.parse(r.data_json); });
  return e;
}

export function vistaPdm(db, tenantId, vigenciaPedida) {
  const v = db.prepare(`SELECT i.id, i.archivo, i.data_json, i.confirmado_en FROM pdm_vigente p JOIN imports i ON i.id = p.import_id
    WHERE p.tenant_id = ? AND i.tenant_id = ?`).get(tenantId, tenantId);
  if (!v) return null;
  const a = JSON.parse(v.data_json);
  // Vigencia del cuatrienio que se consulta. Las reglas compartidas (CORE) calculan sobre los campos «26»: para otra vigencia
  // se pasan a esos campos la programación, la inversión y el cumplimiento de ESA vigencia.
  const vigencia = vigenciaValida(vigenciaPedida) || vigenciaPorDefecto(db, tenantId);
  const Y = yy(vigencia), propia = vigencia === 2026 && a.formato !== 'pdd';   // el Anexo 1 trae la ejecución de 2026
  const edits = propia ? editsDe(db, tenantId) : {};
  // Ejecución del banco: productos homologados con la meta, último corte de la vigencia (con o sin visto bueno)
  const banco = MZ.calcular(db, tenantId, vigencia, { todos: true }).porMeta;
  const metas = a.metas.map((m) => {
    if (propia) return m;
    const b = banco[m.k];
    return { ...m, p26: m['p' + Y] || 0, i26: m['i' + Y] || 0, a26: 0, y26o: m['y' + Y + 'o'] || null,
      pd26: b ? b.definitivo : 0, c26: b ? b.compromisos || 0 : 0, o26: b ? b.obligaciones : 0, g26: b ? b.pagos : 0 };
  });
  return {
    importId: v.id, archivo: v.archivo, guardado: v.confirmado_en, titulo: a.titulo, corte: a.corte, formato: a.formato || 'anexo', vigencia,
    vigencias: cuatrienio(vigencia), ejecucionDelArchivo: propia,
    lineas: CORE.resumenLineas(metas, edits, a.lineas),
    ods: CORE.resumenODS(metas, edits, a.odsNombres),
    metas: metas.map((m, i) => ({ k: m.k, l: m.l, s: m.s, p: m.p, c: m.c, m: m.m, i: m.i, r: m.r, ods: m.ods, b: m.b, mc: m.mc, i26: m.i26,
      prog: [2024, 2025, 2026, 2027].map((y) => a.metas[i]['p' + yy(y)] || 0), inv: [2024, 2025, 2026, 2027].map((y) => a.metas[i]['i' + yy(y)] || 0), ...CORE.metaCalc(m, edits[m.k]),
      ...(banco[m.k] ? { ej: { definitivo: banco[m.k].definitivo, compromisos: banco[m.k].compromisos, obligaciones: banco[m.k].obligaciones, pagos: banco[m.k].pagos, proyectos: banco[m.k].proyectos } } : {}) })),
  };
}

export function vistaPiip(db, tenantId, periodo) {
  const ps = db.prepare('SELECT periodo FROM piip_periodos WHERE tenant_id = ? ORDER BY periodo DESC').all(tenantId).map((r) => r.periodo);
  if (!ps.length) return null;
  const p = ps.includes(periodo) ? periodo : ps[0];
  const cat = JSON.parse(db.prepare('SELECT data_json FROM piip_catalogo WHERE tenant_id = ?').get(tenantId).data_json);
  const get = (id) => { const r = id && db.prepare('SELECT data_json FROM piip_periodos WHERE tenant_id = ? AND periodo = ?').get(tenantId, id); return r ? JSON.parse(r.data_json) : null; };
  const per = get(p), prev = get(CORE.prevId(p));
  const bpins = Object.values(CORE.piipByBpin(cat, per, prev)).sort((a, b) => b.vig - a.vig);
  return { periodos: ps.map((id) => ({ id, nombre: CORE.pName(id) })), periodo: p, periodoNombre: CORE.pName(p), corte: per.corte, archivo: per.archivo, mesAnterior: !!prev, bpins };
}

// Fuentes de financiación del municipio: hoja Fuentes del Anexo 1 + último corte del reporte de ejecución por fondo
export function vistaFuentes(db, tenantId) {
  const v = db.prepare('SELECT i.data_json, i.archivo FROM pdm_vigente p JOIN imports i ON i.id = p.import_id WHERE p.tenant_id = ? AND i.tenant_id = ?').get(tenantId, tenantId);
  const anexo = v ? { archivo: v.archivo, corte: JSON.parse(v.data_json).corte, filas: JSON.parse(v.data_json).fuentes || [] } : null;
  const c = db.prepare('SELECT vigencia, mes FROM sap_ejecucion WHERE tenant_id = ? ORDER BY vigencia DESC, mes DESC LIMIT 1').get(tenantId);
  let sap = null;
  if (c) {
    const filas = db.prepare(`SELECT fondo, fondo_nombre, SUM(definitivo) d, SUM(obligaciones) o, SUM(pagos) p, COUNT(DISTINCT pep) peps
      FROM sap_ejecucion WHERE tenant_id = ? AND vigencia = ? AND mes = ? GROUP BY fondo, fondo_nombre ORDER BY d DESC`).all(tenantId, c.vigencia, c.mes);
    sap = { corte: CORE.MESES[c.mes - 1] + ' ' + c.vigencia, filas: filas.map((f) => ({ fondo: f.fondo, nombre: f.fondo_nombre, definitivo: f.d, obligaciones: f.o, pagos: f.p, peps: f.peps })) };
  }
  const actividades = db.prepare(`SELECT fuente_codigo codigo, fuente_nombre nombre, COUNT(*) n, COUNT(DISTINCT proyecto_id) proyectos, SUM(pep <> '') vinculadas
    FROM actividad_fuentes WHERE tenant_id = ? GROUP BY fuente_codigo, fuente_nombre ORDER BY n DESC`).all(tenantId);
  return { anexo, sap, actividades };
}
