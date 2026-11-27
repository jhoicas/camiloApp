// Crea la base local con:
//  - un administrador de la plataforma (el proveedor), y
//  - un municipio DEMO ficticio (código DANE 00000) con un usuario por rol.
// Las contraseñas de este archivo son SOLO para desarrollo local; nunca usarlas en producción.
//
// Uso: npm run seed            (no borra nada si ya existe)
//      npm run seed -- --reset (borra data/ y vuelve a crear)
import { rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { crearTenant, crearUsuario } from '../src/servicios.js';
import { DEMO_DANE } from './demo-files.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const DEMO_PASSWORD = 'Demo-local-2026';   // solo desarrollo local
export const DEMO_USUARIOS = [
  { email: 'plataforma@demo.test', nombre: 'Administrador de la plataforma', roles: ['plataforma'], tenant: false },
  { email: 'admin@demo.test',      nombre: 'Jefe de Planeación (demo)',     roles: ['admin', 'planeacion'] },
  { email: 'planeacion@demo.test', nombre: 'Profesional de Planeación (demo)', roles: ['planeacion'] },
  { email: 'formulador@demo.test', nombre: 'Formulador (demo)',             roles: ['formulador'] },
  { email: 'viabilizador@demo.test', nombre: 'Viabilizador (demo)',         roles: ['viabilizador'] },
  { email: 'educacion@demo.test',  nombre: 'Secretaría de Educación (demo)', roles: ['secretaria'], dependencia: 'Secretaría de Educación' },
  { email: 'hacienda@demo.test',   nombre: 'Secretaría de Hacienda (demo)', roles: ['hacienda'] },
  { email: 'control@demo.test',    nombre: 'Control Interno (demo)',        roles: ['control'] },
  { email: 'concejo@demo.test',    nombre: 'Concejal (demo)',               roles: ['consulta'] },
];

export function seed(db) {
  const t = db.prepare('SELECT id FROM tenants WHERE codigo_dane = ?').get(DEMO_DANE);
  if (t) {   // municipio ya creado: solo agrega los usuarios demo que falten (p. ej. roles nuevos)
    let n = 0;
    for (const u of DEMO_USUARIOS.slice(2)) if (!db.prepare('SELECT 1 FROM users WHERE email = ?').get(u.email)) { crearUsuario(db, t.id, { ...u, password: DEMO_PASSWORD, debeCambiar: false }); n++; }
    return n > 0;
  }
  crearUsuario(db, null, { ...DEMO_USUARIOS[0], password: DEMO_PASSWORD, debeCambiar: false });
  const { tenantId } = crearTenant(db, { codigo_dane: DEMO_DANE, nombre: 'Municipio Demo', departamento: 'Departamento Demo', categoria: '6',
    admin_email: DEMO_USUARIOS[1].email, admin_nombre: DEMO_USUARIOS[1].nombre, admin_password: DEMO_PASSWORD });
  db.prepare('UPDATE users SET debe_cambiar = 0 WHERE email = ?').run(DEMO_USUARIOS[1].email);
  for (const u of DEMO_USUARIOS.slice(2)) crearUsuario(db, tenantId, { ...u, password: DEMO_PASSWORD, debeCambiar: false });
  return true;
}

// Entidades separadas para el ambiente local (sin datos: los datos se cargan desde sus propios archivos).
// Alcaldía y Gobernación son espacios distintos: cada una con sus usuarios, proyectos, PI y cargas.
export const ENTIDADES_LOCALES = [
  { codigo_dane: '76318', nombre: 'Alcaldía de Guacarí', departamento: 'Valle del Cauca', categoria: '6', dominio: 'guacari.test' },
  { codigo_dane: '76', nombre: 'Gobernación del Valle del Cauca', departamento: 'Valle del Cauca', categoria: 'especial', dominio: 'valle.test' },
];
export function seedEntidades(db) {
  const creadas = [];
  for (const e of ENTIDADES_LOCALES) {
    if (db.prepare('SELECT 1 FROM tenants WHERE codigo_dane = ?').get(e.codigo_dane)) continue;
    const { tenantId } = crearTenant(db, { ...e, admin_email: 'admin@' + e.dominio, admin_nombre: 'Administrador (' + e.nombre + ')', admin_password: DEMO_PASSWORD });
    db.prepare('UPDATE users SET debe_cambiar = 0 WHERE email = ?').run('admin@' + e.dominio);
    crearUsuario(db, tenantId, { email: 'formulador@' + e.dominio, nombre: 'Formulador (' + e.nombre + ')', roles: ['formulador'], password: DEMO_PASSWORD, debeCambiar: false });
    crearUsuario(db, tenantId, { email: 'viabilizador@' + e.dominio, nombre: 'Viabilizador (' + e.nombre + ')', roles: ['viabilizador'], password: DEMO_PASSWORD, debeCambiar: false });
    creadas.push(e.nombre);
  }
  return creadas;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--reset')) rmSync(resolve(ROOT, 'data'), { recursive: true, force: true });
  const db = openDb(resolve(ROOT, 'data/banco.db'));
  console.log(seed(db) ? 'Municipio demo y usuarios demo listos. Usuarios y contraseña de desarrollo: ver scripts/seed-demo.js' : 'El municipio demo ya existía; no se cambió nada.');
  if (process.argv.includes('--entidades')) console.log('Entidades locales:', seedEntidades(db).join(', ') || 'ya existían');
  db.close();
}
