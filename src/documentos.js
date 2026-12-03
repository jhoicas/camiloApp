// Documentos del proyecto por vigencia (POAI), con las mismas carpetas que sistema financiero usa para el trámite:
// 1 Carta de presentación · 2 Verificación de requisitos · 3 Viabilidad · 4 Documento técnico · 5 Presupuesto · 6 MGA · 7 Anexos
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ErrorUsuario } from './servicios.js';
import { puedeEditar } from './proyectos.js';
import { vigenciaValida, vigenciaPorDefecto } from './vigencias.js';

export const CARPETAS = [
  { n: 1, nombre: 'Carta de presentación', formato: 'FO-M1-P1-11', obligatoria: true },
  { n: 2, nombre: 'Verificación de requisitos', formato: 'FO-M1-P1-04', obligatoria: true },
  { n: 3, nombre: 'Viabilidad', formato: 'FO-M1-P1-03', obligatoria: true },
  { n: 4, nombre: 'Documento técnico', formato: 'FO-M1-P1-29', obligatoria: true },
  { n: 5, nombre: 'Presupuesto', formato: 'FO-M1-P1-24', obligatoria: true },
  { n: 6, nombre: 'MGA', formato: 'MGA Web', obligatoria: true },
  { n: 7, nombre: 'Anexos', formato: '', obligatoria: false },
];
export const TIPOS = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', csv: 'text/csv', xml: 'application/xml',
  zip: 'application/zip', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', txt: 'text/plain' };

function proyecto(db, ctx, id) {
  const p = db.prepare('SELECT * FROM proyectos WHERE id = ? AND tenant_id = ?').get(Number(id), ctx.tenant.id);
  if (!p) throw new ErrorUsuario('Proyecto no encontrado.', 404);
  return p;
}
const dirDe = (uploadsDir, tenantId) => join(uploadsDir, String(tenantId), 'documentos');
const nombreSeguro = (s) => String(s || 'documento').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 180) || 'documento';

export function listar(db, ctx, id, vigenciaPedida) {
  const p = proyecto(db, ctx, id);
  const vigencia = vigenciaValida(vigenciaPedida) || vigenciaPorDefecto(db, ctx.tenant.id);
  const docs = db.prepare(`SELECT d.*, u.nombre AS autor FROM proyecto_documentos d LEFT JOIN users u ON u.id = d.subido_por
    WHERE d.tenant_id = ? AND d.proyecto_id = ? AND d.vigencia = ? AND d.eliminado_en IS NULL ORDER BY d.carpeta, d.subido_en DESC`).all(ctx.tenant.id, p.id, vigencia);
  const vigencias = db.prepare('SELECT DISTINCT vigencia FROM proyecto_documentos WHERE tenant_id = ? AND proyecto_id = ? AND eliminado_en IS NULL ORDER BY vigencia DESC').all(ctx.tenant.id, p.id).map((r) => r.vigencia);
  const carpetas = CARPETAS.map((c) => ({ ...c, documentos: docs.filter((d) => d.carpeta === c.n).map((d) => ({
    id: d.id, nombre: d.nombre, extension: d.extension, tamano: d.tamano, sha256: d.sha256, observacion: d.observacion, autor: d.autor, subidoEn: d.subido_en })) }));
  const obligatorias = carpetas.filter((c) => c.obligatoria);
  return { vigencia, vigencias, carpetas, editable: puedeEditar(ctx, p),
    resumen: { obligatorias: obligatorias.length, completas: obligatorias.filter((c) => c.documentos.length).length, faltan: obligatorias.filter((c) => !c.documentos.length).map((c) => c.n + ' ' + c.nombre) } };
}

export function subir(db, ctx, id, { vigencia, carpeta, observacion, nombre, buf }, uploadsDir) {
  const p = proyecto(db, ctx, id);
  if (!puedeEditar(ctx, p)) throw new ErrorUsuario('Su rol no puede cargar documentos en este proyecto.', 403);
  const vig = vigenciaValida(vigencia);
  if (!vig) throw new ErrorUsuario('Indique la vigencia (POAI) del documento.');
  const c = CARPETAS.find((x) => x.n === Number(carpeta));
  if (!c) throw new ErrorUsuario('Carpeta inválida (1 a 7).');
  const ext = (String(nombre || '').match(/\.([a-z0-9]{2,5})$/i) || [])[1];
  if (!ext || !TIPOS[ext.toLowerCase()]) throw new ErrorUsuario('Tipo de archivo no permitido. Use PDF, Word, Excel, CSV, XML, ZIP, imagen o texto.');
  if (!buf || !buf.length) throw new ErrorUsuario('El archivo está vacío.');
  const sha256 = createHash('sha256').update(buf).digest('hex');
  const dup = db.prepare('SELECT id FROM proyecto_documentos WHERE tenant_id = ? AND proyecto_id = ? AND vigencia = ? AND carpeta = ? AND sha256 = ? AND eliminado_en IS NULL')
    .get(ctx.tenant.id, p.id, vig, c.n, sha256);
  if (dup) throw new ErrorUsuario('Ese mismo archivo ya está en la carpeta ' + c.n + ' ' + c.nombre + '.', 409);
  const dir = dirDe(uploadsDir, ctx.tenant.id);
  mkdirSync(dir, { recursive: true });
  const ruta = join(dir, sha256);
  if (!existsSync(ruta)) writeFileSync(ruta, buf);
  const r = db.prepare(`INSERT INTO proyecto_documentos (tenant_id, proyecto_id, vigencia, carpeta, nombre, extension, tamano, sha256, observacion, subido_por)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(ctx.tenant.id, p.id, vig, c.n, nombreSeguro(nombre), ext.toLowerCase(), buf.length, sha256, String(observacion || '').trim().slice(0, 300), ctx.user.id);
  return { id: Number(r.lastInsertRowid), proyectoId: p.id, vigencia: vig, carpeta: c.n + ' ' + c.nombre, nombre: nombreSeguro(nombre), tamano: buf.length, sha256 };
}

function documento(db, ctx, docId) {
  const d = db.prepare('SELECT * FROM proyecto_documentos WHERE id = ? AND tenant_id = ? AND eliminado_en IS NULL').get(Number(docId), ctx.tenant.id);
  if (!d) throw new ErrorUsuario('Documento no encontrado.', 404);
  return d;
}

export function descargar(db, ctx, docId, uploadsDir) {
  const d = documento(db, ctx, docId);
  const ruta = join(dirDe(uploadsDir, ctx.tenant.id), d.sha256);
  if (!existsSync(ruta)) throw new ErrorUsuario('El archivo no está disponible en el servidor.', 410);
  return { nombre: d.nombre, tipo: TIPOS[d.extension] || 'application/octet-stream', buf: readFileSync(ruta), proyectoId: d.proyecto_id };
}

export function quitar(db, ctx, docId) {
  const d = documento(db, ctx, docId);
  const p = proyecto(db, ctx, d.proyecto_id);
  if (!puedeEditar(ctx, p)) throw new ErrorUsuario('Su rol no puede quitar documentos de este proyecto.', 403);
  db.prepare("UPDATE proyecto_documentos SET eliminado_por = ?, eliminado_en = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?").run(ctx.user.id, d.id);
  return { id: d.id, proyectoId: p.id, vigencia: d.vigencia, carpeta: d.carpeta, nombre: d.nombre, sha256: d.sha256 };
}

// ---- Carga masiva: varios archivos de una vez; la carpeta, el proyecto y la vigencia salen del nombre del archivo ----
// Convención de la Gobernación: «1 CARTA 102500-2027.pdf», «2 VERIF REQ 102500-2027.pdf», «3 VIABILIDAD 102500-2027.pdf»,
// «4. DOC TECNICO PI32-102505.pdf», «6 MGA 102491.pdf»… (número de carpeta, tipo, número PI del sistema financiero y vigencia).
const PALABRAS = [[1, /\bcarta/i], [2, /\bverif/i], [3, /\bviabil/i], [4, /\b(doc(umento)?\.?\s*t[eé]cnico|t[eé]cnico)/i], [5, /\bpresupuesto|\bppto/i], [6, /\bmga\b/i], [7, /\banexo/i]];
export function detectar(nombre) {
  const base = String(nombre || '').replace(/\.[a-z0-9]{2,5}$/i, '');
  let carpeta = null;
  const m = base.match(/^\s*([1-7])(?=[\s._-])/);
  if (m) carpeta = Number(m[1]);
  else { const k = PALABRAS.find(([, re]) => re.test(base)); if (k) carpeta = k[0]; }
  const pv = base.match(/(\d{5,6})\s*[-_]\s*(20\d{2})(?!\d)/);
  const pi = pv ? pv[1] : ((base.match(/PI\s*\d{1,3}\s*-\s*(\d{5,6})/i) || base.match(/(?:^|\D)(\d{6})(?!\d)/) || [])[1] || null);
  const vigencia = pv ? Number(pv[2]) : null;
  return { carpeta, pi, vigencia };
}

export function subirLote(db, ctx, archivos, { proyectoId, vigencia }, uploadsDir) {
  const proyectos = db.prepare('SELECT id, nombre, codigo_pi, bpin FROM proyectos WHERE tenant_id = ?').all(ctx.tenant.id);
  const porPi = (pi) => proyectos.filter((p) => new RegExp('(^|\\D)' + pi + '(\\D|$)').test(p.codigo_pi || '') || (p.bpin && p.bpin.endsWith(pi)));
  return archivos.map(({ nombre, buf }) => {
    const d = detectar(nombre);
    const res = { archivo: nombre, carpeta: d.carpeta, vigencia: d.vigencia || vigenciaValida(vigencia), pi: d.pi };
    try {
      let pid = Number(proyectoId) || null;
      if (!pid) {
        if (!d.pi) throw new ErrorUsuario('El nombre no trae el número PI del proyecto.');
        const L = porPi(d.pi);
        if (!L.length) throw new ErrorUsuario('Ningún proyecto tiene el PI ' + d.pi + ' (revise el PI externo del proyecto).');
        if (L.length > 1) throw new ErrorUsuario('Varios proyectos tienen el PI ' + d.pi + '.');
        pid = L[0].id;
      }
      if (!d.carpeta) res.aviso = 'No se reconoció la carpeta: se guardó en 7 Anexos.';
      const r = subir(db, ctx, pid, { vigencia: res.vigencia, carpeta: d.carpeta || 7, nombre, buf }, uploadsDir);
      const p = proyectos.find((x) => x.id === r.proyectoId);
      return { ...res, ok: true, id: r.id, proyectoId: r.proyectoId, proyecto: p ? p.nombre : '', carpeta: d.carpeta || 7, carpetaNombre: r.carpeta, sha256: r.sha256 };
    } catch (e) {
      if (!(e instanceof ErrorUsuario)) throw e;
      return { ...res, ok: false, error: e.message };
    }
  });
}
