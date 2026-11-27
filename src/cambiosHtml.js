// Cambios hechos sin conexión en el archivo HTML (modo formulador) → banco.
// El archivo no tiene clave: quien sube los cambios es el usuario con sesión, y se aplican con SUS permisos
// (las mismas funciones de la ficha), quedan en la auditoría con origen «archivo-html» y dejan el VoBo pendiente.
import { ErrorUsuario } from './servicios.js';
import * as PR from './proyectos.js';
import { definitivoDe } from './cadena.js';

export const TIPO = 'banco-proyectos-cambios';
const ORDEN = { proyecto: 1, homologar: 2, fuente_nueva: 3, definitivo: 4, seguimiento: 5 };
const CAMPOS_PROY = ['nombre', 'sector', 'dependencia', 'responsable', 'territorio', 'objetivo', 'pobAfectada', 'pobObjetivo'];
const COL = { nombre: 'nombre', sector: 'sector', dependencia: 'dependencia', responsable: 'responsable', territorio: 'territorio', objetivo: 'objetivo', pobAfectada: 'pob_afectada', pobObjetivo: 'pob_objetivo' };
const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const num = (v) => (v === '' || v == null ? null : Number(v));
const igual = (a, b) => (a ?? null) === (b ?? null) || (a != null && b != null && Math.abs(Number(a) - Number(b)) < 0.005);

export function validar(ctx, json) {
  let d = json;
  if (typeof d === 'string' || Buffer.isBuffer(d)) {
    try { d = JSON.parse(String(d).replace(/^﻿/, '')); } catch { throw new ErrorUsuario('El archivo no es un archivo de cambios válido (JSON).'); }
  }
  if (!d || d.tipo !== TIPO || d.version !== 1 || !Array.isArray(d.cambios)) throw new ErrorUsuario('Este archivo no es de «Cambios del banco en HTML».');
  if (!d.entidad || String(d.entidad.codigo_dane) !== String(ctx.tenant.codigo_dane)) throw new ErrorUsuario('Los cambios son de otra entidad (DANE ' + (d.entidad && d.entidad.codigo_dane) + '). Esta sesión es de ' + ctx.tenant.nombre + '.');
  if (d.cambios.length > 5000) throw new ErrorUsuario('Demasiados cambios en un solo archivo (máximo 5.000).');
  for (const c of d.cambios) if (!c || !ORDEN[c.t]) throw new ErrorUsuario('Cambio de tipo desconocido en el archivo.');
  return d;
}

function proy(db, tenantId, id) { return db.prepare('SELECT * FROM proyectos WHERE id = ? AND tenant_id = ?').get(Number(id), tenantId); }
function fuente(db, tenantId, pid, fid) { return db.prepare('SELECT * FROM actividad_fuentes WHERE id = ? AND tenant_id = ? AND proyecto_id = ?').get(Number(fid), tenantId, Number(pid)); }
const etiqueta = (p) => (p ? (p.codigo_banco || '') + ' · ' + p.nombre : 'Proyecto no encontrado');

// Vista previa: qué cambia, valor del archivo vs valor actual del banco, y si alguien lo cambió después de generar el archivo
export function previsualizar(db, ctx, json) {
  const d = validar(ctx, json);
  const t = ctx.tenant.id;
  const filas = d.cambios.map((c, i) => {
    const p = proy(db, t, c.pid);
    const r = { i, t: c.t, proyecto: etiqueta(p), detalle: '', antes: null, actual: null, nuevo: null, conflicto: false, error: p ? null : 'El proyecto ya no está en el banco.' };
    if (!p) return r;
    if (c.t === 'proyecto') {
      const campos = Object.keys(c.campos || {}).filter((k) => CAMPOS_PROY.includes(k));
      r.detalle = 'Datos básicos: ' + campos.join(', ');
      r.antes = campos.map((k) => (c.antes || {})[k] ?? '').join(' | '); r.actual = campos.map((k) => p[COL[k]] ?? '').join(' | '); r.nuevo = campos.map((k) => c.campos[k]).join(' | ');
      r.conflicto = campos.some((k) => String((c.antes || {})[k] ?? '') !== String(p[COL[k]] ?? ''));
    } else if (c.t === 'homologar') {
      const x = db.prepare('SELECT * FROM proyecto_productos WHERE id = ? AND tenant_id = ? AND proyecto_id = ?').get(Number(c.prodId), t, p.id);
      if (!x) { r.error = 'El producto ya no está en la ficha.'; return r; }
      r.detalle = 'Homologación del producto «' + x.nombre.slice(0, 80) + '»';
      r.antes = (c.antes && c.antes.transcripcion) || ''; r.actual = x.meta_transcripcion || ''; r.nuevo = (c.metaTexto ? c.metaTexto + ' → ' : '') + (c.transcripcion || '');
      r.conflicto = String((c.antes || {}).metaKey || '') !== String(x.meta_key || '') || String((c.antes || {}).transcripcion || '') !== String(x.meta_transcripcion || '');
    } else if (c.t === 'fuente_nueva') {
      const a = db.prepare('SELECT nombre FROM proyecto_actividades WHERE id = ? AND tenant_id = ? AND proyecto_id = ?').get(Number(c.aid), t, p.id);
      if (!a) { r.error = 'La actividad ya no está en la ficha.'; return r; }
      r.detalle = 'Nueva fuente en «' + a.nombre.slice(0, 80) + '»'; r.nuevo = [c.codigo, c.nombre].filter(Boolean).join(' · ') + (c.definitivo != null ? ' — definitivo ' + c.definitivo : '');
    } else {
      const f = c.fid != null ? fuente(db, t, p.id, c.fid) : null;
      if (!f && !c.tmp) { r.error = 'El registro actividad × fuente ya no está.'; return r; }
      const nom = f ? (f.codigo_elemento || '') + ' ' + [f.fuente_codigo, f.fuente_nombre].filter(Boolean).join(' · ') : 'fuente nueva';
      if (c.t === 'definitivo') {
        r.detalle = 'Definitivo ' + (c.vigencia || '') + ' · ' + nom; r.antes = c.antes; r.actual = f ? definitivoDe(db, f.id, c.vigencia) : null; r.nuevo = num(c.valor);
        r.conflicto = !!f && !igual(c.antes, definitivoDe(db, f.id, c.vigencia));
      } else {
        const e = f ? db.prepare('SELECT * FROM fuente_ejecucion WHERE fuente_id = ? AND vigencia = ? AND mes = ?').get(f.id, Number(c.vigencia), Number(c.mes)) : null;
        const v = (o) => (o ? [o.compromisos, o.obligaciones, o.pagos].map((x) => x ?? '—').join(' / ') : '—');
        r.detalle = 'Seguimiento ' + MESES[Number(c.mes) - 1] + ' ' + c.vigencia + ' · ' + nom + ' (compromisos / obligaciones / pagos)';
        r.antes = v(c.antes); r.actual = v(e); r.nuevo = v(c);
        r.conflicto = !!f && ['compromisos', 'obligaciones', 'pagos'].some((k) => !igual((c.antes || {})[k], e ? e[k] : null));
      }
    }
    return r;
  });
  return { entidad: d.entidad, generado: d.generado, exportado: d.exportado, total: filas.length, conflictos: filas.filter((f) => f.conflicto).length, errores: filas.filter((f) => f.error).length, filas };
}

// Aplica cada cambio con los permisos del usuario. Un cambio que falla no detiene a los demás.
export function aplicar(db, ctx, json, auditar) {
  const d = validar(ctx, json);
  const tmp = {};   // id temporal de fuente nueva → id real
  const orden = d.cambios.map((c, i) => ({ c, i })).sort((a, b) => ORDEN[a.c.t] - ORDEN[b.c.t] || a.i - b.i);
  const res = { aplicados: 0, sinCambio: 0, errores: [] };
  for (const { c, i } of orden) {
    try {
      const pid = Number(c.pid);
      if (c.t === 'proyecto') {
        const campos = Object.fromEntries(Object.entries(c.campos || {}).filter(([k]) => CAMPOS_PROY.includes(k)));
        const r = PR.editar(db, ctx, pid, campos);
        if (Object.keys(r.diff).length) { auditar('proyecto.editado', pid, { cambios: r.diff }); res.aplicados++; } else res.sinCambio++;
      } else if (c.t === 'homologar') {
        const r = PR.homologarProducto(db, ctx, pid, c.prodId, c.metaKey || null, c.transcripcion);
        auditar('proyecto.homologacion', pid, r); res.aplicados++;
      } else if (c.t === 'fuente_nueva') {
        const r = PR.agregarFuente(db, ctx, pid, c.aid, { codigo: c.codigo, nombre: c.nombre, definitivo: c.definitivo, vigencia: c.vigencia });
        tmp[c.tmp] = r.id; auditar('proyecto.fuente_agregada', pid, r); res.aplicados++;
      } else {
        const fid = c.fid != null ? Number(c.fid) : tmp[c.tmp];
        if (!fid) throw new ErrorUsuario('La fuente nueva a la que pertenece este valor no se pudo crear.');
        if (c.t === 'definitivo') {
          const f = fuente(db, ctx.tenant.id, pid, fid);
          if (!f) throw new ErrorUsuario('Registro actividad × fuente no encontrado.', 404);
          if (igual(definitivoDe(db, f.id, c.vigencia), num(c.valor))) { res.sinCambio++; continue; }
          if (c.valor == null || c.valor === '') throw new ErrorUsuario('El definitivo no se puede dejar vacío desde el archivo.');
          const r = PR.editarFuente(db, ctx, pid, fid, { codigo: f.fuente_codigo, nombre: f.fuente_nombre, pep: f.pep, definitivo: num(c.valor), vigencia: c.vigencia });
          auditar('proyecto.fuente_editada', pid, r); res.aplicados++;
        } else {
          const r = PR.ejecucionFuente(db, ctx, pid, fid, c.vigencia, { [Number(c.mes)]: { compromisos: num(c.compromisos), obligaciones: num(c.obligaciones), pagos: num(c.pagos) } });
          if (Object.keys(r.cambios).length) { auditar('proyecto.ejecucion', pid, { fuente: r.fuente, pep: r.pep, vigencia: r.vigencia, cambios: r.cambios }); res.aplicados++; } else res.sinCambio++;
        }
      }
    } catch (e) {
      if (!(e instanceof ErrorUsuario)) throw e;
      res.errores.push({ i, t: c.t, error: e.message });
    }
  }
  return res;
}
