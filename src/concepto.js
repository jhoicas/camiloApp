// Concepto favorable de modificación presupuestal (formato FO-M1-P1-07, sin centro gestor), generado al aprobar el registro.
// Cada aprobación del registro guarda una versión con los valores definitivos por actividad × fuente; el cuadro del concepto
// compara esa versión con la anterior: fuente, código PI y descripción de la actividad, valor actual, modificación y definitivo.
import { ErrorUsuario } from './servicios.js';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pesos = (n) => '$' + Math.round(Math.abs(n || 0)).toLocaleString('es-CO');
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fechaLarga = (iso) => { const d = new Date(iso); return d.getDate() + ' de ' + MESES[d.getMonth()] + ' ' + d.getFullYear(); };

// Guarda la versión del registro recién aprobado (o la foto de partida de un proyecto ya aprobado)
export function guardarVersion(db, tenantId, proyectoId, { voboId = null, userId = null, base = false } = {}) {
  const n = (db.prepare('SELECT COALESCE(MAX(numero), 0) + 1 AS n FROM registro_versiones WHERE proyecto_id = ?').get(proyectoId) || {}).n || 1;
  const r = db.prepare('INSERT INTO registro_versiones (tenant_id, proyecto_id, numero, vobo_id, base, aprobado_por) VALUES (?,?,?,?,?,?)')
    .run(tenantId, proyectoId, n, voboId, base ? 1 : 0, userId);
  const vid = Number(r.lastInsertRowid);
  db.prepare(`INSERT INTO registro_valores (version_id, fuente_id, vigencia, definitivo, elemento, fuente_codigo, fuente_nombre, actividad)
    SELECT ?, f.id, d.vigencia, d.definitivo, f.codigo_elemento, f.fuente_codigo, f.fuente_nombre, a.nombre
    FROM fuente_definitivo d JOIN actividad_fuentes f ON f.id = d.fuente_id JOIN proyecto_actividades a ON a.id = f.actividad_id
    WHERE f.proyecto_id = ? AND d.definitivo IS NOT NULL`).run(vid, proyectoId);
  return { id: vid, numero: n };
}

// Diferencias entre una versión y la anterior: una fila por actividad × fuente × vigencia que cambió
function diferencias(db, version) {
  const prev = db.prepare('SELECT id FROM registro_versiones WHERE proyecto_id = ? AND numero < ? ORDER BY numero DESC LIMIT 1').get(version.proyecto_id, version.numero);
  const val = (vid) => new Map(db.prepare('SELECT * FROM registro_valores WHERE version_id = ?').all(vid).map((x) => [x.fuente_id + '|' + x.vigencia, x]));
  const cur = val(version.id), ant = prev ? val(prev.id) : new Map();
  const claves = [...new Set([...cur.keys(), ...ant.keys()])];
  const filas = claves.map((k) => {
    const c = cur.get(k), a = ant.get(k), x = c || a;
    const actual = a ? a.definitivo : 0, definitivo = c ? c.definitivo : 0;
    return { vigencia: x.vigencia, fuenteCodigo: x.fuente_codigo, fuenteNombre: x.fuente_nombre, elemento: x.elemento, actividad: x.actividad, actual, modificacion: definitivo - actual, definitivo };
  }).filter((f) => Math.abs(f.modificacion) >= 1)
    .sort((p, q) => p.vigencia - q.vigencia || String(p.elemento).localeCompare(String(q.elemento), 'es', { numeric: true }));
  return { filas, inicial: !prev };
}

function tipoTramite(filas, inicial) {
  if (inicial) return 'REGISTRO INICIAL';
  const mas = filas.filter((f) => f.modificacion > 0).reduce((t, f) => t + f.modificacion, 0);
  const menos = filas.filter((f) => f.modificacion < 0).reduce((t, f) => t - f.modificacion, 0);
  if (mas && menos && Math.abs(mas - menos) < 1) return 'TRASLADO INTERNO';
  if (mas && !menos) return 'ADICIÓN';
  if (menos && !mas) return 'REDUCCIÓN';
  return mas > menos ? 'TRASLADO Y ADICIÓN' : 'TRASLADO Y REDUCCIÓN';
}

export function listar(db, ctx, proyectoId) {
  const p = db.prepare('SELECT id FROM proyectos WHERE id = ? AND tenant_id = ?').get(Number(proyectoId), ctx.tenant.id);
  if (!p) throw new ErrorUsuario('Proyecto no encontrado.', 404);
  return db.prepare('SELECT v.*, u.nombre AS aprobo FROM registro_versiones v LEFT JOIN users u ON u.id = v.aprobado_por WHERE v.proyecto_id = ? ORDER BY v.numero DESC').all(p.id)
    .filter((v) => !v.base).map((v) => {
      const d = diferencias(db, v);
      const mas = d.filas.filter((f) => f.modificacion > 0).reduce((t, f) => t + f.modificacion, 0);
      return { id: v.id, numero: v.numero, fecha: v.creado_en, aprobo: v.aprobo, tramite: tipoTramite(d.filas, d.inicial), filas: d.filas.length, valor: mas || d.filas.reduce((t, f) => t + Math.abs(f.modificacion), 0) };
    });
}

// Documento del concepto favorable (HTML imprimible). Es un borrador: radicado, firma y observaciones se completan antes de firmar.
export function documento(db, ctx, proyectoId, versionId) {
  const p = db.prepare('SELECT * FROM proyectos WHERE id = ? AND tenant_id = ?').get(Number(proyectoId), ctx.tenant.id);
  if (!p) throw new ErrorUsuario('Proyecto no encontrado.', 404);
  const v = db.prepare('SELECT * FROM registro_versiones WHERE id = ? AND proyecto_id = ?').get(Number(versionId), p.id);
  if (!v || v.base) throw new ErrorUsuario('Concepto no encontrado.', 404);
  const t = db.prepare('SELECT nombre FROM tenants WHERE id = ?').get(ctx.tenant.id) || {};
  const { filas, inicial } = diferencias(db, v);
  const tramite = tipoTramite(filas, inicial);
  const total = filas.filter((f) => f.modificacion > 0).reduce((s, f) => s + f.modificacion, 0) || filas.reduce((s, f) => s + Math.abs(f.modificacion), 0);
  const codigo = p.codigo_banco || p.codigo_pi || '';   // PI del banco (sistema propio); el externo queda solo como referencia
  const cuerpo = filas.length ? filas.map((f) => `<tr><td>${esc(f.fuenteCodigo)}<br><small>${esc(f.fuenteNombre)}</small></td><td>${esc(f.elemento)}</td><td>${esc(f.actividad)}</td>
      <td class="n">${pesos(f.actual)}</td><td class="n">(${f.modificacion >= 0 ? '+' : '-'}) ${pesos(f.modificacion)}</td><td class="n">${pesos(f.definitivo)}</td>${new Set(filas.map((x) => x.vigencia)).size > 1 ? `<td>${f.vigencia}</td>` : ''}</tr>`).join('')
    : '<tr><td colspan="6">Esta aprobación no cambió valores definitivos (por ejemplo, solo se adicionaron actividades sin valor).</td></tr>';
  const variasVig = new Set(filas.map((x) => x.vigencia)).size > 1;
  const vig = [...new Set(filas.map((x) => x.vigencia))].join(', ');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Concepto favorable ${esc(codigo)} · versión ${v.numero}</title>
<style>
  @page{size:letter;margin:2cm}
  body{font-family:Arial,Helvetica,sans-serif;font-size:11pt;color:#111;max-width:21.6cm;margin:0 auto;padding:1cm}
  table{border-collapse:collapse;width:100%}
  .cab td{border:1px solid #333;padding:4px 8px;font-size:9.5pt}
  .cab .t{text-align:center;font-weight:bold;font-size:10.5pt}
  .tabla th,.tabla td{border:1px solid #333;padding:5px 6px;font-size:9.5pt;vertical-align:middle}
  .tabla th{background:#eee}
  .n{text-align:right;white-space:nowrap}
  .borrador{border:2px dashed #b00;color:#b00;padding:6px 10px;margin-bottom:12px;font-size:9.5pt}
  .pie{font-size:8pt;text-align:center;border-top:1px solid #333;margin-top:30px;padding-top:4px}
  .imprimir{position:fixed;top:10px;right:10px} @media print{.imprimir,.borrador{display:none}}
</style></head><body>
<div class="borrador">BORRADOR generado por el Banco de Proyectos al aprobar el registro (versión ${v.numero}, ${esc(fechaLarga(v.creado_en))}). Complete el radicado, el destinatario y las observaciones, y verifique los valores antes de firmar. Para imprimir o guardar en PDF use Ctrl+P (este recuadro no se imprime).</div>
<table class="cab"><tr><td rowspan="4" style="width:22%" class="t">${esc(t.nombre || 'Entidad')}</td><td rowspan="4" class="t">AUTORIZACIÓN CONCEPTO FAVORABLE MODIFICACIÓN PRESUPUESTAL</td><td style="width:26%">Código: FO-M1-P1-07</td></tr>
<tr><td>Versión: 04</td></tr><tr><td>Fecha de aprobación: 13/06/2025</td></tr><tr><td>Página 1 de 1</td></tr></table>
<p>[Radicado]</p>
<p>Santiago de Cali, ${esc(fechaLarga(v.creado_en))}</p>
<p>Doctor(a)<br>[Nombre]<br>Secretario(a) de Despacho –<br>${esc(p.dependencia || '[Dependencia]')}</p>
<p>Presente</p>
<p>Asunto: Autorización de concepto favorable ${esc(codigo)}</p>
<p style="text-align:justify">Teniendo en cuenta que, para hacer una modificación presupuestal, las dependencias o entidades deben ajustar los proyectos de inversión de acuerdo a la normatividad vigente, la Subdirección de Inversión Pública adscrita al Departamento Administrativo de Planeación emite CONCEPTO FAVORABLE a la modificación al presupuesto mediante el trámite ${esc(tramite)} por la suma total de ${pesos(total)} pesos M/Cte de acuerdo con la siguiente relación:</p>
<p style="text-align:justify">TRÁMITE 1 – EL PROYECTO “${esc(String(p.nombre || '').toUpperCase())}” con código ${esc(codigo)}${p.bpin ? ' y BPIN ' + esc(p.bpin) : ''} se encuentra radicado y registrado en las plataformas de uso del Banco de Programas y Proyectos y se emite concepto favorable para el trámite ${esc(tramite)} por la suma total de ${pesos(total)} pesos M/Cte${vig ? ' (vigencia ' + esc(vig) + ')' : ''}:</p>
<table class="tabla"><thead><tr><th>FUENTE</th><th>CÓDIGO PI DE LA ACTIVIDAD</th><th>DESCRIPCIÓN DE LA ACTIVIDAD</th><th>VALOR ACTUAL<br><small>(Antes de la modificación)</small></th><th>VALOR DE LA MODIFICACIÓN</th><th>VALOR DEFINITIVO<br><small>(Luego de la modificación)</small></th>${variasVig ? '<th>VIGENCIA</th>' : ''}</tr></thead>
<tbody>${cuerpo}</tbody></table>
<p style="text-align:justify">Observaciones: [Control previo / SADE y fecha de la cadena de valor que respaldan el trámite.]</p>
<p style="margin-top:50px">______________________________<br>[Nombre]<br>Subdirector(a) de Inversión Pública</p>
<div class="pie">Documento generado desde el Banco de Proyectos. Versión del registro ${v.numero}.</div>
</body></html>`;
}
