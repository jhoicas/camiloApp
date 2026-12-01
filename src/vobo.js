// Visto bueno (VoBo) del viabilizador:
//  - "registro": la ficha del proyecto (datos, árbol, productos, actividades, homologación, fuentes).
//  - "mes": la ejecución presupuestal de un mes (definitivo, obligaciones y pagos de todas sus fuentes), cargada del sistema financiero o a mano.
// Si algo cambia después del VoBo, vuelve a quedar pendiente. Nadie puede dar VoBo a cambios propios.
import { ErrorUsuario } from './servicios.js';
import { puede } from './permisos.js';
import { CORE } from './importar.js';

const ultimo = (db, tenantId, proyectoId, tipo, vigencia, mes) => db.prepare(`SELECT v.*, u.nombre usuario FROM vobos v LEFT JOIN users u ON u.id = v.usuario_id
  WHERE v.tenant_id = ? AND v.proyecto_id = ? AND v.tipo = ? AND IFNULL(v.vigencia, 0) = ? AND IFNULL(v.mes, 0) = ? ORDER BY v.id DESC LIMIT 1`)
  .get(tenantId, proyectoId, tipo, vigencia || 0, mes || 0);

function estado(last, cambioEn) {
  if (!last) return 'pendiente';
  if (cambioEn && cambioEn > last.creado_en) return 'pendiente';   // cambió después de la última revisión
  return last.decision;
}
const resumen = (last) => (last ? { decision: last.decision, por: last.usuario, en: last.creado_en, observacion: last.observacion } : null);

export function estadoRegistro(db, tenantId, p) {
  const last = ultimo(db, tenantId, p.id, 'registro');
  const cambio = db.prepare('SELECT p.actualizado_en en, u.nombre por FROM proyectos p LEFT JOIN users u ON u.id = p.actualizado_por WHERE p.id = ?').get(p.id);
  return { estado: estado(last, cambio.en), ultimo: resumen(last), cambio };
}

// Meses con ejecución registrada en el proyecto (todas las fuentes), con su estado de VoBo
export function estadoMeses(db, tenantId, proyectoId) {
  // Actividad × fuente (manual o sistema financiero) y, si no hay, la ejecución por producto del presupuesto municipal
  const act = db.prepare(`SELECT e.vigencia, e.mes, MAX(e.actualizado_en) en, COUNT(*) filas,
      SUM(CASE WHEN e.origen LIKE 'sap:%' THEN 1 ELSE 0 END) sap, SUM(e.definitivo) d, SUM(e.compromisos) c, SUM(e.obligaciones) o, SUM(e.pagos) p
    FROM fuente_ejecucion e JOIN actividad_fuentes f ON f.id = e.fuente_id WHERE e.tenant_id = ? AND f.proyecto_id = ?
    GROUP BY e.vigencia, e.mes`).all(tenantId, proyectoId);
  const prod = db.prepare(`SELECT e.vigencia, e.mes, MAX(e.actualizado_en) en, SUM(e.definitivo) d, SUM(e.compromisos) c, SUM(e.obligaciones) o, SUM(e.pagos) p
    FROM producto_ejecucion e JOIN proyecto_productos pp ON pp.id = e.producto_id WHERE e.tenant_id = ? AND pp.proyecto_id = ? GROUP BY e.vigencia, e.mes`).all(tenantId, proyectoId);
  const mapa = {};
  for (const m of act) mapa[m.vigencia + '-' + m.mes] = { ...m, fuenteDatos: 'actividades' };
  for (const m of prod) {
    const k = m.vigencia + '-' + m.mes;
    if (mapa[k]) { if (m.en > mapa[k].en) mapa[k].en = m.en; mapa[k].presupuesto = { d: m.d, c: m.c, o: m.o, p: m.p }; }
    else mapa[k] = { ...m, filas: 0, sap: 0, fuenteDatos: 'productos', presupuesto: { d: m.d, c: m.c, o: m.o, p: m.p } };
  }
  const meses = Object.values(mapa).sort((a, b) => (b.vigencia - a.vigencia) || (b.mes - a.mes));
  return meses.map((m) => {
    const last = ultimo(db, tenantId, proyectoId, 'mes', m.vigencia, m.mes);
    return { vigencia: m.vigencia, mes: m.mes, nombre: CORE.MESES[m.mes - 1] + ' ' + m.vigencia, estado: estado(last, m.en), ultimo: resumen(last),
      cambioEn: m.en, origen: m.fuenteDatos === 'productos' ? 'Presupuesto municipal (por producto)' : m.sap === m.filas ? 'Ejecución presupuestal' : m.sap ? 'Ejecución y manual' : 'manual',
      definitivo: m.d, compromisos: m.c, obligaciones: m.o, pagos: m.p, presupuesto: m.presupuesto || null };
  });
}

export function dar(db, ctx, p, body) {
  if (!puede(ctx.roles, 'vobo.dar')) throw new ErrorUsuario('Solo el viabilizador puede dar el visto bueno.', 403);
  const tipo = body.tipo === 'mes' ? 'mes' : body.tipo === 'registro' ? 'registro' : null;
  if (!tipo) throw new ErrorUsuario('Indique si el VoBo es del registro o de un mes.');
  // 'idoneo' es el término del municipio para el visto bueno (internamente 'aprobado')
  const decision = body.decision === 'devuelto' ? 'devuelto' : (body.decision === 'aprobado' || body.decision === 'idoneo') ? 'aprobado' : null;
  if (!decision) throw new ErrorUsuario('Decisión inválida.');
  const obs = String(body.observacion || '').replace(/\s+/g, ' ').trim().slice(0, 2000);
  if (decision === 'devuelto' && !obs) throw new ErrorUsuario('Al devolver, escriba la observación para quien debe corregir.');
  let vigencia = null, mes = null;
  if (tipo === 'registro') {
    const r = db.prepare('SELECT actualizado_por FROM proyectos WHERE id = ?').get(p.id);
    if (r.actualizado_por === ctx.user.id) throw new ErrorUsuario('No puede dar visto bueno a cambios que usted mismo hizo.', 403);
  } else {
    vigencia = Number(body.vigencia); mes = Number(body.mes);
    if (!Number.isInteger(vigencia) || !(mes >= 1 && mes <= 12)) throw new ErrorUsuario('Vigencia o mes inválidos.');
    const filas = db.prepare(`SELECT e.actualizado_por FROM fuente_ejecucion e JOIN actividad_fuentes f ON f.id = e.fuente_id
      WHERE e.tenant_id = ? AND f.proyecto_id = ? AND e.vigencia = ? AND e.mes = ?
      UNION ALL SELECT e.actualizado_por FROM producto_ejecucion e JOIN proyecto_productos pp ON pp.id = e.producto_id
      WHERE e.tenant_id = ? AND pp.proyecto_id = ? AND e.vigencia = ? AND e.mes = ?`).all(ctx.tenant.id, p.id, vigencia, mes, ctx.tenant.id, p.id, vigencia, mes);
    if (!filas.length) throw new ErrorUsuario('Ese mes no tiene ejecución registrada.');
    if (filas.some((f) => f.actualizado_por === ctx.user.id)) throw new ErrorUsuario('No puede dar visto bueno a valores que usted mismo registró.', 403);
  }
  db.prepare('INSERT INTO vobos (tenant_id, proyecto_id, tipo, vigencia, mes, decision, observacion, usuario_id) VALUES (?,?,?,?,?,?,?,?)')
    .run(ctx.tenant.id, p.id, tipo, vigencia, mes, decision, obs, ctx.user.id);
  return { tipo, vigencia, mes, decision, observacion: obs };
}

// Bandeja del viabilizador: lo que falta por revisar en todo el municipio
export function pendientes(db, ctx) {
  const out = [];
  for (const p of db.prepare('SELECT id, nombre, bpin, dependencia, estado FROM proyectos WHERE tenant_id = ? ORDER BY actualizado_en DESC').all(ctx.tenant.id)) {
    const r = estadoRegistro(db, ctx.tenant.id, p);
    const meses = estadoMeses(db, ctx.tenant.id, p.id).filter((m) => m.estado !== 'aprobado');
    if (r.estado !== 'aprobado' || meses.length) out.push({ proyecto: p, registro: r, meses });
  }
  return out;
}
