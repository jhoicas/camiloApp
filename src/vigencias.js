// Vigencias del cuatrienio de gobierno (2024–2027, 2028–2031, …). Cada vigencia tiene su definitivo, su seguimiento
// mensual y su programación/inversión en el plan de desarrollo.
export const cuatrienio = (anio = new Date().getFullYear()) => { const ini = 2024 + Math.floor((Number(anio) - 2024) / 4) * 4; return [ini, ini + 1, ini + 2, ini + 3]; };
export const vigenciaValida = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : null; };

// Vigencia por defecto de una entidad: la última con seguimiento o definitivo registrado; si no hay, el año en curso
export function vigenciaPorDefecto(db, tenantId) {
  const r = db.prepare(`SELECT MAX(v) v FROM (SELECT MAX(vigencia) v FROM fuente_ejecucion WHERE tenant_id = ? UNION ALL SELECT MAX(vigencia) FROM fuente_definitivo WHERE tenant_id = ?)`).get(tenantId, tenantId);
  return (r && r.v) || new Date().getFullYear();
}

// Campos del plan para una vigencia (el Anexo 1 y el plan departamental traen p24…p27 / i24…i27)
export const yy = (v) => String(v).slice(2);
export const programado = (m, v) => m['p' + yy(v)] ?? null;
export const invertido = (m, v) => m['i' + yy(v)] ?? null;
