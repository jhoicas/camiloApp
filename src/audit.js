// Bitácora de auditoría (solo inserción; la tabla tiene triggers que bloquean UPDATE/DELETE).
export function audit(db, { tenantId = null, user = null, accion, entidad = null, entidadId = null, detalle = null, ip = null }) {
  db.prepare('INSERT INTO audit_log (tenant_id, user_id, user_email, accion, entidad, entidad_id, detalle_json, ip) VALUES (?,?,?,?,?,?,?,?)')
    .run(tenantId, user ? user.id : null, user ? user.email : null, accion, entidad, entidadId == null ? null : String(entidadId),
      detalle == null ? null : JSON.stringify(detalle), ip);
}
