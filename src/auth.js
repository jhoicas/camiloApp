import { scryptSync, randomBytes, timingSafeEqual, createHash } from 'node:crypto';

const N = 16384, R = 8, PZ = 1, KEYLEN = 64;
export const POLITICA_VERSION = '2026-11-v1';
export const MIN_PASSWORD = 12;
const INACTIVIDAD_MS = 30 * 60 * 1000;      // 30 min
const ABSOLUTA_MS = 12 * 60 * 60 * 1000;    // 12 h
const MAX_INTENTOS = 5;
const BLOQUEO_MS = 15 * 60 * 1000;

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const h = scryptSync(pw, salt, KEYLEN, { N, r: R, p: PZ });
  return `scrypt$${N}$${R}$${PZ}$${salt.toString('base64')}$${h.toString('base64')}`;
}

export function verifyPassword(pw, stored) {
  const [alg, n, r, p, s, h] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const exp = Buffer.from(h, 'base64');
  const got = scryptSync(pw, Buffer.from(s, 'base64'), exp.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(exp, got);
}

export function validarPassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) return `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.`;
  if (!/[A-Za-z]/.test(pw) || !/\d/.test(pw)) return 'La contraseña debe combinar letras y números.';
  return null;
}

export function passwordTemporal() {
  return randomBytes(12).toString('base64url') + '7a';
}

const sha = (t) => createHash('sha256').update(t).digest('hex');
const now = () => new Date().toISOString();

// Hash "señuelo" para que el tiempo de respuesta no revele si un correo existe.
const DUMMY = hashPassword(randomBytes(8).toString('hex'));

export function login(db, email, password, meta) {
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim());
  if (!u) { verifyPassword(String(password || ''), DUMMY); return { error: 'Correo o contraseña incorrectos.' }; }
  if (!u.activo) return { error: 'Usuario inactivo. Contacte al administrador del municipio.', user: u, motivo: 'inactivo' };
  if (u.bloqueado_hasta && u.bloqueado_hasta > now()) return { error: 'Usuario bloqueado temporalmente por intentos fallidos. Intente más tarde.', user: u, motivo: 'bloqueado' };
  if (u.tenant_id) {
    const t = db.prepare('SELECT estado FROM tenants WHERE id = ?').get(u.tenant_id);
    if (!t || t.estado !== 'activo') return { error: 'El municipio no está activo en la plataforma.', user: u, motivo: 'tenant_inactivo' };
  }
  if (!verifyPassword(String(password || ''), u.password_hash)) {
    const n = u.intentos_fallidos + 1;
    const hasta = n >= MAX_INTENTOS ? new Date(Date.now() + BLOQUEO_MS).toISOString() : null;
    db.prepare('UPDATE users SET intentos_fallidos = ?, bloqueado_hasta = ? WHERE id = ?').run(hasta ? 0 : n, hasta, u.id);
    return { error: 'Correo o contraseña incorrectos.', user: u, motivo: hasta ? 'bloqueado_ahora' : 'password' };
  }
  db.prepare('UPDATE users SET intentos_fallidos = 0, bloqueado_hasta = NULL, ultimo_acceso = ? WHERE id = ?').run(now(), u.id);
  const token = randomBytes(32).toString('base64url');
  const csrf = randomBytes(24).toString('base64url');
  db.prepare('INSERT INTO sessions (id_hash, user_id, tenant_id, csrf, creada_en, ultimo_uso, ip, user_agent) VALUES (?,?,?,?,?,?,?,?)')
    .run(sha(token), u.id, u.tenant_id, csrf, now(), now(), meta.ip || '', String(meta.ua || '').slice(0, 300));
  return { token, user: u };
}

// Devuelve el contexto de la sesión o null. Renueva el "último uso".
export function sesion(db, token) {
  if (!token) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE id_hash = ?').get(sha(token));
  if (!s) return null;
  const t = Date.now();
  if (t - Date.parse(s.ultimo_uso) > INACTIVIDAD_MS || t - Date.parse(s.creada_en) > ABSOLUTA_MS) {
    db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(s.id_hash);
    return null;
  }
  const u = db.prepare('SELECT id, tenant_id, email, nombre, cargo, dependencia, debe_cambiar, activo FROM users WHERE id = ?').get(s.user_id);
  if (!u || !u.activo) return null;
  db.prepare('UPDATE sessions SET ultimo_uso = ? WHERE id_hash = ?').run(new Date(t).toISOString(), s.id_hash);
  const roles = db.prepare('SELECT rol FROM user_roles WHERE user_id = ?').all(u.id).map((r) => r.rol);
  const tenant = u.tenant_id ? db.prepare('SELECT id, codigo_dane, nombre, departamento, categoria, plan, estado FROM tenants WHERE id = ?').get(u.tenant_id) : null;
  const consent = db.prepare('SELECT 1 FROM consentimientos WHERE user_id = ? AND version_politica = ?').get(u.id, POLITICA_VERSION);
  return { user: u, roles, tenant, csrf: s.csrf, idHash: s.id_hash, plataforma: roles.includes('plataforma'), consentimiento: !!consent };
}

export function logout(db, token) {
  if (token) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha(token));
}
