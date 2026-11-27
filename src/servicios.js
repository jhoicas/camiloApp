import { hashPassword, passwordTemporal, validarPassword } from './auth.js';
import { ROLES } from './permisos.js';
import { tx } from './db.js';

export class ErrorUsuario extends Error { constructor(msg, code = 400) { super(msg); this.statusCode = code; } }

const CATEGORIAS = ['especial', '1', '2', '3', '4', '5', '6'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function crearTenant(db, { codigo_dane, nombre, departamento = '', categoria = '', plan = 'esencial', admin_email, admin_nombre, admin_password }) {
  codigo_dane = String(codigo_dane || '').trim();
  nombre = String(nombre || '').trim();
  if (!/^(\d{2}|\d{5})$/.test(codigo_dane)) throw new ErrorUsuario('El código DANE debe tener 5 dígitos (municipio) o 2 dígitos (departamento / gobernación).');
  if (!nombre) throw new ErrorUsuario('Falta el nombre del municipio.');
  if (categoria && !CATEGORIAS.includes(String(categoria))) throw new ErrorUsuario('Categoría inválida (especial, 1 a 6).');
  if (!['esencial', 'profesional', 'integral'].includes(plan)) throw new ErrorUsuario('Plan comercial inválido.');
  if (db.prepare('SELECT 1 FROM tenants WHERE codigo_dane = ?').get(codigo_dane)) throw new ErrorUsuario('Ya existe un municipio con ese código DANE.', 409);
  return tx(db, () => {
    const t = db.prepare('INSERT INTO tenants (codigo_dane, nombre, departamento, categoria, plan) VALUES (?,?,?,?,?)')
      .run(codigo_dane, nombre, String(departamento).trim(), String(categoria), plan);
    const tenantId = Number(t.lastInsertRowid);
    const adm = crearUsuario(db, tenantId, { email: admin_email, nombre: admin_nombre, roles: ['admin', 'planeacion'], password: admin_password });
    return { tenantId, admin: adm };
  });
}

// Si no se pasa password se genera una temporal (se muestra UNA sola vez a quien crea el usuario).
export function crearUsuario(db, tenantId, { email, nombre, cargo = '', dependencia = '', roles = [], password, debeCambiar }) {
  email = String(email || '').trim().toLowerCase();
  nombre = String(nombre || '').trim();
  if (!EMAIL.test(email)) throw new ErrorUsuario('Correo inválido.');
  if (!nombre) throw new ErrorUsuario('Falta el nombre del usuario.');
  roles = [...new Set(roles)];
  const validos = tenantId == null ? ['plataforma'] : Object.keys(ROLES);
  if (!roles.length || roles.some((r) => !validos.includes(r))) throw new ErrorUsuario('Roles inválidos.');
  if (roles.includes('secretaria') && !String(dependencia).trim()) throw new ErrorUsuario('El rol Secretaría sectorial requiere indicar la dependencia.');
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw new ErrorUsuario('Ya existe un usuario con ese correo.', 409);
  let temporal = null;
  if (password == null) { password = passwordTemporal(); temporal = password; }
  const err = validarPassword(password); if (err) throw new ErrorUsuario(err);
  const u = db.prepare('INSERT INTO users (tenant_id, email, nombre, cargo, dependencia, password_hash, debe_cambiar) VALUES (?,?,?,?,?,?,?)')
    .run(tenantId, email, nombre, String(cargo).trim(), String(dependencia).trim(), hashPassword(password), (debeCambiar ?? temporal != null) ? 1 : 0);
  const userId = Number(u.lastInsertRowid);
  const ins = db.prepare('INSERT INTO user_roles (user_id, tenant_id, rol) VALUES (?,?,?)');
  roles.forEach((r) => ins.run(userId, tenantId, r));
  return { userId, email, passwordTemporal: temporal };
}

export function listarUsuarios(db, tenantId) {
  const us = db.prepare('SELECT id, email, nombre, cargo, dependencia, activo, ultimo_acceso, creado_en FROM users WHERE tenant_id = ? ORDER BY nombre').all(tenantId);
  const rs = db.prepare('SELECT user_id, rol FROM user_roles WHERE tenant_id = ?').all(tenantId);
  return us.map((u) => ({ ...u, roles: rs.filter((r) => r.user_id === u.id).map((r) => r.rol) }));
}

export function setActivo(db, tenantId, userId, activo) {
  const r = db.prepare('UPDATE users SET activo = ? WHERE id = ? AND tenant_id = ?').run(activo ? 1 : 0, userId, tenantId);
  if (!r.changes) throw new ErrorUsuario('Usuario no encontrado.', 404);
  if (!activo) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}
