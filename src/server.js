import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fstatic from '@fastify/static';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDb } from './db.js';
import { login, logout, sesion, hashPassword, verifyPassword, validarPassword, POLITICA_VERSION } from './auth.js';
import { audit } from './audit.js';
import { puede, permisosDe, ROLES } from './permisos.js';
import { crearTenant, crearUsuario, listarUsuarios, setActivo, ErrorUsuario } from './servicios.js';
import * as PR from './proyectos.js';
import { leerMgaXml } from './mga.js';
import * as CT from './contratos.js';
import * as VBO from './vobo.js';
import * as ACT from './actualizacion.js';
import * as DOC from './documentos.js';
import * as CF from './concepto.js';
import { planAccion } from './informes.js';
import * as MZ from './matriz.js';
import { htmlEntidad } from './exportar.js';
import * as CH from './cambiosHtml.js';
import { TIPOS, previsualizar, confirmar, descartar, historial, vistaPdm, vistaPiip, vistaFuentes, CORE } from './importar.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const COOKIE = 'bp_sesion';
const MAX_ARCHIVO = 25 * 1024 * 1024;

export function buildApp({ dbFile = resolve(ROOT, 'data/banco.db'), uploadsDir = resolve(ROOT, 'data/uploads'), secure = false, logger = false } = {}) {
  const db = openDb(dbFile);
  const app = Fastify({ logger, trustProxy: true, bodyLimit: 1024 * 1024 });
  app.decorate('db', db);
  app.addHook('onClose', async () => db.close());

  app.register(cookie);
  app.register(multipart, { limits: { fileSize: MAX_ARCHIVO, files: 1 } });
  app.register(fstatic, { root: resolve(ROOT, 'public'), index: false });

  // Cabeceras de seguridad básicas
  app.addHook('onSend', async (req, reply) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");
    if (secure) reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof ErrorUsuario) return reply.code(err.statusCode).send({ error: err.message });
    if (err.code === 'FST_REQ_FILE_TOO_LARGE') return reply.code(413).send({ error: 'El archivo supera 25 MB.' });
    if (err.validation || err.statusCode === 400) return reply.code(400).send({ error: 'Solicitud inválida.' });
    req.log.error(err);
    return reply.code(500).send({ error: 'Error interno. Se registró para revisión.' });
  });

  const ip = (req) => req.ip;

  // ---- Contexto de sesión, CSRF y permisos ----
  function ctxDe(req) { return sesion(db, req.cookies[COOKIE]); }

  // opts.permiso: permiso del municipio; opts.plataforma: solo administrador de la plataforma
  function requiere(opts = {}) {
    return async (req, reply) => {
      const ctx = ctxDe(req);
      if (!ctx) return reply.code(401).send({ error: 'Sesión vencida. Ingrese de nuevo.' });
      if (req.method !== 'GET' && req.headers['x-csrf'] !== ctx.csrf) return reply.code(403).send({ error: 'Solicitud no válida (CSRF).' });
      if (opts.plataforma && !ctx.plataforma) return reply.code(403).send({ error: 'Solo para el administrador de la plataforma.' });
      if (!opts.plataforma && !opts.libre) {
        if (!ctx.tenant) return reply.code(403).send({ error: 'Esta función es de un municipio.' });
        if (ctx.user.debe_cambiar) return reply.code(403).send({ error: 'Debe cambiar su contraseña temporal.', codigo: 'debe_cambiar' });
        if (!ctx.consentimiento) return reply.code(403).send({ error: 'Debe aceptar la política de tratamiento de datos.', codigo: 'consentimiento' });
        if (opts.permiso && !puede(ctx.roles, opts.permiso)) {
          audit(db, { tenantId: ctx.tenant.id, user: ctx.user, accion: 'acceso.denegado', detalle: { permiso: opts.permiso, ruta: req.url }, ip: ip(req) });
          return reply.code(403).send({ error: 'Su rol no tiene permiso para esta acción.' });
        }
      }
      req.ctx = ctx;
    };
  }

  // ---- Páginas ----
  app.get('/', async (req, reply) => {
    const ctx = ctxDe(req);
    if (!ctx) return reply.redirect('/ingresar');
    return reply.redirect(ctx.plataforma ? '/plataforma' : '/app');
  });
  app.get('/ingresar', (req, reply) => reply.sendFile('login.html'));
  app.get('/app', (req, reply) => reply.sendFile('app.html'));
  app.get('/plataforma', (req, reply) => reply.sendFile('plataforma.html'));
  app.get('/privacidad', (req, reply) => reply.sendFile('privacidad.html'));

  // ---- Autenticación ----
  app.post('/api/login', async (req, reply) => {
    const { email, password } = req.body || {};
    const r = login(db, email, password, { ip: ip(req), ua: req.headers['user-agent'] });
    if (r.error) {
      audit(db, { tenantId: r.user?.tenant_id ?? null, user: r.user || null, accion: 'login.fallido', detalle: { email: String(email || '').slice(0, 120), motivo: r.motivo || 'desconocido' }, ip: ip(req) });
      return reply.code(401).send({ error: r.error });
    }
    audit(db, { tenantId: r.user.tenant_id, user: r.user, accion: 'login.ok', ip: ip(req) });
    reply.setCookie(COOKIE, r.token, { path: '/', httpOnly: true, sameSite: 'strict', secure, maxAge: 12 * 3600 });
    return { ok: true, destino: r.user.tenant_id ? '/app' : '/plataforma' };
  });

  app.post('/api/logout', { preHandler: requiere({ libre: true }) }, async (req, reply) => {
    audit(db, { tenantId: req.ctx.tenant?.id ?? null, user: req.ctx.user, accion: 'logout', ip: ip(req) });
    logout(db, req.cookies[COOKIE]);
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/yo', async (req, reply) => {
    const ctx = ctxDe(req);
    if (!ctx) return reply.code(401).send({ error: 'Sin sesión.' });
    return { user: ctx.user, roles: ctx.roles, rolesNombres: ctx.roles.map((r) => ROLES[r] || r), permisos: permisosDe(ctx.roles),
      tenant: ctx.tenant, csrf: ctx.csrf, plataforma: ctx.plataforma, consentimiento: ctx.consentimiento || ctx.plataforma, politica: POLITICA_VERSION };
  });

  app.post('/api/password', { preHandler: requiere({ libre: true }) }, async (req) => {
    const { actual, nueva } = req.body || {};
    const u = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.ctx.user.id);
    if (!verifyPassword(String(actual || ''), u.password_hash)) throw new ErrorUsuario('La contraseña actual no es correcta.');
    const e = validarPassword(nueva); if (e) throw new ErrorUsuario(e);
    if (nueva === actual) throw new ErrorUsuario('La nueva contraseña debe ser distinta.');
    db.prepare('UPDATE users SET password_hash = ?, debe_cambiar = 0 WHERE id = ?').run(hashPassword(nueva), req.ctx.user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id_hash <> ?').run(req.ctx.user.id, req.ctx.idHash);
    audit(db, { tenantId: req.ctx.tenant?.id ?? null, user: req.ctx.user, accion: 'password.cambio', ip: ip(req) });
    return { ok: true };
  });

  app.post('/api/consentimiento', { preHandler: requiere({ libre: true }) }, async (req) => {
    if (!req.ctx.tenant) return { ok: true };
    if (!req.ctx.consentimiento) {
      db.prepare('INSERT INTO consentimientos (tenant_id, user_id, version_politica, ip) VALUES (?,?,?,?)').run(req.ctx.tenant.id, req.ctx.user.id, POLITICA_VERSION, ip(req));
      audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'consentimiento.aceptado', detalle: { version: POLITICA_VERSION }, ip: ip(req) });
    }
    return { ok: true };
  });

  // ---- Plataforma (proveedor): crear municipios ----
  app.get('/api/plataforma/tenants', { preHandler: requiere({ plataforma: true }) }, async () =>
    db.prepare(`SELECT t.*, (SELECT COUNT(*) FROM users u WHERE u.tenant_id = t.id) AS usuarios FROM tenants t ORDER BY t.nombre`).all());

  app.post('/api/plataforma/tenants', { preHandler: requiere({ plataforma: true }) }, async (req, reply) => {
    const b = req.body || {};
    const r = crearTenant(db, { ...b, admin_password: undefined });
    audit(db, { tenantId: r.tenantId, user: req.ctx.user, accion: 'tenant.creado', entidad: 'tenant', entidadId: r.tenantId,
      detalle: { codigo_dane: b.codigo_dane, nombre: b.nombre, admin: r.admin.email }, ip: ip(req) });
    return reply.code(201).send({ tenantId: r.tenantId, admin: r.admin });   // contraseña temporal: se muestra una sola vez
  });

  // ---- Municipio: usuarios ----
  app.get('/api/usuarios', { preHandler: requiere({ permiso: 'usuarios.administrar' }) }, async (req) =>
    ({ usuarios: listarUsuarios(db, req.ctx.tenant.id), roles: ROLES }));

  app.post('/api/usuarios', { preHandler: requiere({ permiso: 'usuarios.administrar' }) }, async (req, reply) => {
    const b = req.body || {};
    const r = crearUsuario(db, req.ctx.tenant.id, { email: b.email, nombre: b.nombre, cargo: b.cargo, dependencia: b.dependencia, roles: Array.isArray(b.roles) ? b.roles : [] });
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'usuario.creado', entidad: 'user', entidadId: r.userId, detalle: { email: r.email, roles: b.roles }, ip: ip(req) });
    return reply.code(201).send(r);
  });

  app.post('/api/usuarios/:id/activo', { preHandler: requiere({ permiso: 'usuarios.administrar' }) }, async (req) => {
    const id = Number(req.params.id), activo = !!(req.body || {}).activo;
    if (id === req.ctx.user.id) throw new ErrorUsuario('No puede inactivarse a sí mismo.');
    setActivo(db, req.ctx.tenant.id, id, activo);
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: activo ? 'usuario.activado' : 'usuario.inactivado', entidad: 'user', entidadId: id, ip: ip(req) });
    return { ok: true };
  });

  // ---- Municipio: importaciones (Anexo 1 y PIIP) ----
  app.post('/api/imports/:tipo', { preHandler: requiere() }, async (req, reply) => {
    const tipo = req.params.tipo;
    if (!TIPOS[tipo]) throw new ErrorUsuario('Tipo de importación desconocido.', 404);
    if (!puede(req.ctx.roles, TIPOS[tipo].permiso)) return reply.code(403).send({ error: 'Su rol no puede importar este archivo.' });
    const f = await req.file();
    if (!f) throw new ErrorUsuario('Adjunte un archivo Excel.');
    // Campos opcionales del formulario (ejecución): corte y columnas elegidas por el usuario
    const campo = (k) => (f.fields && f.fields[k] && f.fields[k].value) || '';
    const opciones = { vigencia: campo('vigencia'), mes: campo('mes') };
    try { const cj = campo('columnas'); if (cj) opciones.columnas = JSON.parse(cj); } catch { throw new ErrorUsuario('Columnas inválidas.'); }
    if (!/\.(xlsx?|csv)$/i.test(f.filename)) throw new ErrorUsuario('El archivo debe ser Excel (.xlsx, .xls) o CSV.');
    const buf = await f.toBuffer();
    try {
      const r = previsualizar(db, req.ctx, tipo, f.filename, buf, uploadsDir, opciones);
      audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'import.leido', entidad: 'import', entidadId: r.id,
        detalle: { tipo, archivo: f.filename, sha256: r.sha256, resumen: r.resumen }, ip: ip(req) });
      return r;
    } catch (e) {
      if (e instanceof ErrorUsuario) audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'import.rechazado', detalle: { tipo, archivo: f.filename, error: e.message }, ip: ip(req) });
      throw e;
    }
  });

  const permisoImport = (req) => {
    const imp = db.prepare('SELECT tipo FROM imports WHERE id = ? AND tenant_id = ?').get(Number(req.params.id), req.ctx.tenant.id);
    if (!imp) throw new ErrorUsuario('Importación no encontrada.', 404);
    if (!puede(req.ctx.roles, TIPOS[imp.tipo].permiso)) throw new ErrorUsuario('Su rol no puede confirmar esta importación.', 403);
  };

  app.post('/api/imports/:id/confirmar', { preHandler: requiere() }, async (req) => {
    permisoImport(req);
    const r = confirmar(db, req.ctx, Number(req.params.id), req.body || {});
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'import.guardado', entidad: 'import', entidadId: r.id, detalle: r, ip: ip(req) });
    return r;
  });

  app.post('/api/imports/:id/descartar', { preHandler: requiere() }, async (req) => {
    permisoImport(req);
    const r = descartar(db, req.ctx, Number(req.params.id));
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'import.descartado', entidad: 'import', entidadId: r.id, ip: ip(req) });
    return r;
  });

  app.get('/api/imports', { preHandler: requiere({ permiso: 'imports.historial' }) }, async (req) => historial(db, req.ctx.tenant.id));

  // ---- Municipio: proyectos (ficha + árbol de problemas) ----
  const A = (req, accion, entidadId, detalle) => audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion, entidad: 'proyecto', entidadId, detalle, ip: ip(req) });

  app.get('/api/proyectos', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req) => PR.listar(db, req.ctx));
  app.get('/api/proyectos/:id', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req) => PR.ficha(db, req.ctx, req.params.id, req.query.vigencia));

  app.post('/api/proyectos', { preHandler: requiere({ permiso: 'proyecto.crear' }) }, async (req, reply) => {
    const p = PR.crear(db, req.ctx, req.body || {});
    A(req, 'proyecto.creado', p.id, { pi: p.codigoBanco, nombre: p.nombre, bpin: p.bpin, dependencia: p.dependencia, origen: p.origen });
    return reply.code(201).send(p);
  });
  // Ficha desde el XML de la MGA: 1) leer (no guarda)  2) aplicar (crea o actualiza)
  app.post('/api/proyectos/mga/leer', { preHandler: requiere({ permiso: 'proyecto.crear' }) }, async (req) => {
    const f = await req.file();
    if (!f) throw new ErrorUsuario('Adjunte el archivo XML de la MGA.');
    if (!/\.xml$/i.test(f.filename)) throw new ErrorUsuario('El archivo debe ser .xml (resumen del proyecto exportado de la MGA).');
    let leido;
    try { leido = leerMgaXml(await f.toBuffer()); } catch (e) { throw new ErrorUsuario(e.message); }
    const r = PR.previsualizarMga(db, req.ctx, leido);
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'proyecto.mga_leido', detalle: { archivo: f.filename, bpin: r.datos.bpin, existente: r.existente && r.existente.id }, ip: ip(req) });
    return r;
  });
  app.post('/api/proyectos/mga/aplicar', { preHandler: requiere({ permiso: 'proyecto.crear' }) }, async (req, reply) => {
    const r = PR.aplicarMga(db, req.ctx, req.body || {});
    A(req, r.creado ? 'proyecto.creado' : 'proyecto.editado', r.proyecto.id, { origen: 'MGA (XML)', ...r.resumen, ...(r.diff && Object.keys(r.diff).length ? { cambios: r.diff } : {}) });
    return reply.code(r.creado ? 201 : 200).send(r.proyecto);
  });

  app.post('/api/proyectos/:id', { preHandler: requiere({ permiso: 'proyecto.editar' }) }, async (req) => {
    const r = PR.editar(db, req.ctx, req.params.id, req.body || {});
    if (Object.keys(r.diff).length) A(req, 'proyecto.editado', r.proyecto.id, { cambios: r.diff });
    return r.proyecto;
  });
  app.post('/api/proyectos/:id/estado', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req) => {
    const r = PR.cambiarEstado(db, req.ctx, req.params.id, String((req.body || {}).estado || ''));
    if (r.antes !== r.proyecto.estado) A(req, 'proyecto.estado', r.proyecto.id, { antes: r.antes, despues: r.proyecto.estado });
    return r.proyecto;
  });
  app.post('/api/proyectos/:id/arbol', { preHandler: requiere({ permiso: 'proyecto.editar' }) }, async (req) => {
    const r = PR.guardarArbol(db, req.ctx, req.params.id, (req.body || {}).arbol);
    A(req, 'proyecto.arbol', r.proyecto.id, r.resumen);
    return r.proyecto;
  });
  app.post('/api/proyectos/:id/bitacora', { preHandler: requiere({ permiso: 'proyecto.editar' }) }, async (req) => {
    const p = PR.guardarBitacora(db, req.ctx, req.params.id, (req.body || {}).bitacora);
    A(req, 'proyecto.bitacora', p.id, null);
    return p;
  });
  app.post('/api/proyectos/:id/productos/:pid/homologar', { preHandler: requiere({ permiso: 'proyecto.homologar' }) }, async (req) => {
    const b = req.body || {};
    const r = PR.homologarProducto(db, req.ctx, req.params.id, req.params.pid, b.metaKey, b.transcripcion);
    A(req, 'proyecto.homologacion', req.params.id, r);
    return cadena(req);
  });
  const cadena = (req) => PR.ficha(db, req.ctx, req.params.id, (req.body && req.body.vigencia) || req.query.vigencia).cadena;
  app.post('/api/proyectos/:id/actividades/:aid/fuentes', { preHandler: requiere({ permiso: 'proyecto.ejecucion' }) }, async (req) => {
    const r = PR.agregarFuente(db, req.ctx, req.params.id, req.params.aid, req.body);
    A(req, 'proyecto.fuente_agregada', req.params.id, r);
    return { llenados: r.llenados, cadena: cadena(req) };
  });
  app.post('/api/proyectos/:id/fuentes/:fid', { preHandler: requiere({ permiso: 'proyecto.ejecucion' }) }, async (req) => {
    const r = PR.editarFuente(db, req.ctx, req.params.id, req.params.fid, req.body);
    A(req, 'proyecto.fuente_editada', req.params.id, r);
    return { llenados: r.llenados, cadena: cadena(req) };
  });
  app.post('/api/proyectos/:id/fuentes/:fid/quitar', { preHandler: requiere({ permiso: 'proyecto.ejecucion' }) }, async (req) => {
    const r = PR.quitarFuente(db, req.ctx, req.params.id, req.params.fid);
    A(req, 'proyecto.fuente_quitada', req.params.id, r);   // copia de la fuente y sus meses
    return { cadena: cadena(req) };
  });
  app.post('/api/proyectos/:id/fuentes/:fid/ejecucion', { preHandler: requiere({ permiso: 'proyecto.ejecucion' }) }, async (req) => {
    const b = req.body || {};
    const r = PR.ejecucionFuente(db, req.ctx, req.params.id, req.params.fid, b.vigencia, b.meses);
    if (Object.keys(r.cambios).length) A(req, 'proyecto.ejecucion', req.params.id, { fuente: r.fuente, pep: r.pep, vigencia: r.vigencia, cambios: r.cambios });
    return { avisos: r.avisos, cambios: Object.keys(r.cambios).length, cadena: cadena(req) };
  });
  app.post('/api/proyectos/:id/vobo', { preHandler: requiere({ permiso: 'vobo.dar' }) }, async (req) => {
    const r = PR.darVobo(db, req.ctx, req.params.id, req.body);
    // Al aprobar el registro se asigna el elemento PEP a las actividades que aún no lo tienen
    if (r.tipo === 'registro' && r.decision === 'aprobado') {
      r.pep = ACT.asignarPep(db, req.ctx.tenant.id, req.params.id);
      // Versión del registro aprobado: de ella sale el concepto favorable de la modificación
      const vb = db.prepare("SELECT id FROM vobos WHERE proyecto_id = ? AND tipo = 'registro' ORDER BY id DESC LIMIT 1").get(Number(req.params.id));
      r.version = CF.guardarVersion(db, req.ctx.tenant.id, Number(req.params.id), { voboId: vb && vb.id, userId: req.ctx.user.id });
    }
    A(req, 'vobo.' + r.decision, req.params.id, r);
    return PR.ficha(db, req.ctx, req.params.id).vobo;
  });
  // ---- Actualización de proyectos: objetivo general → objetivos específicos → productos (metas) → actividades ----
  const ED = { preHandler: requiere({ permiso: 'proyecto.editar' }) };
  app.get('/api/actualizacion', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req) => ACT.listar(db, req.ctx));
  // ---- Documentos del proyecto por vigencia (carpetas del trámite: 1 Carta … 7 Anexos) ----
  app.get('/api/proyectos/:id/documentos', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req) => DOC.listar(db, req.ctx, req.params.id, req.query.vigencia));
  app.post('/api/proyectos/:id/documentos', { preHandler: requiere({ permiso: 'proyecto.editar' }) }, async (req, reply) => {
    const f = await req.file();
    if (!f) throw new ErrorUsuario('Adjunte un archivo.');
    const campo = (k) => (f.fields && f.fields[k] && f.fields[k].value) || '';
    const buf = await f.toBuffer();
    const r = DOC.subir(db, req.ctx, req.params.id, { vigencia: campo('vigencia'), carpeta: campo('carpeta'), observacion: campo('observacion'), nombre: f.filename, buf }, uploadsDir);
    A(req, 'documento.cargado', r.proyectoId, r);
    reply.code(201); return r;
  });
  // Carga masiva: varios archivos a la vez; carpeta, proyecto (PI) y vigencia se leen del nombre. Opcional: proyecto y vigencia fijos.
  app.post('/api/documentos/lote', { preHandler: requiere({ permiso: 'proyecto.editar' }) }, async (req) => {
    const archivos = [], campos = {};
    for await (const part of req.parts({ limits: { files: 60, fileSize: MAX_ARCHIVO } })) {
      if (part.type === 'file') archivos.push({ nombre: part.filename, buf: await part.toBuffer() });
      else campos[part.fieldname] = part.value;
    }
    if (!archivos.length) throw new ErrorUsuario('Adjunte uno o más archivos.');
    const r = DOC.subirLote(db, req.ctx, archivos, { proyectoId: campos.proyecto, vigencia: campos.vigencia }, uploadsDir);
    r.filter((x) => x.ok).forEach((x) => A(req, 'documento.cargado', x.proyectoId, { lote: true, archivo: x.archivo, carpeta: x.carpetaNombre, vigencia: x.vigencia, sha256: x.sha256 }));
    return { cargados: r.filter((x) => x.ok).length, rechazados: r.filter((x) => !x.ok).length, resultados: r };
  });
  app.get('/api/documentos/:id', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req, reply) => {
    const d = DOC.descargar(db, req.ctx, req.params.id, uploadsDir);
    reply.header('Content-Type', d.tipo).header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', "attachment; filename*=UTF-8''" + encodeURIComponent(d.nombre));
    return reply.send(d.buf);
  });
  app.post('/api/documentos/:id/quitar', { preHandler: requiere({ permiso: 'proyecto.editar' }) }, async (req) => {
    const r = DOC.quitar(db, req.ctx, req.params.id);
    A(req, 'documento.quitado', r.proyectoId, r);
    return r;
  });
  // Conceptos favorables (uno por cada aprobación del registro) y su documento imprimible
  app.get('/api/proyectos/:id/conceptos', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req) => ({ conceptos: CF.listar(db, req.ctx, req.params.id) }));
  app.get('/api/proyectos/:id/conceptos/:vid', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req, reply) =>
    reply.header('Content-Type', 'text/html; charset=utf-8').send(CF.documento(db, req.ctx, req.params.id, req.params.vid)));
  app.get('/api/ejecucion-piip', { preHandler: requiere({ permiso: 'piip.ver' }) }, async (req) => ACT.ejecucionVsPiip(db, req.ctx, req.query.vigencia));
  app.get('/api/actualizacion/:id', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req) => ACT.vista(db, req.ctx, req.params.id, req.query.vigencia));
  app.post('/api/actualizacion/:id/proyecto', ED, async (req) => {
    const r = ACT.editarProyecto(db, req.ctx, req.params.id, req.body || {});
    if (Object.keys(r.cambios).length) A(req, 'actualizacion.proyecto', r.proyectoId, { cambios: r.cambios });
    return r;
  });
  app.post('/api/actualizacion/:id/radicacion-inicial', ED, async (req) => {
    const r = ACT.radicacionInicial(db, req.ctx, req.params.id, req.body || {});
    A(req, 'actualizacion.radicacion_inicial', r.proyectoId, { desde: r.desde, hacia: r.hacia, actividades: r.actividades });
    return r;
  });
  app.post('/api/actualizacion/:id/objetivo', ED, async (req) => {
    const r = ACT.renombrarObjetivo(db, req.ctx, req.params.id, req.body || {});
    if (r.antes !== r.despues) A(req, 'actualizacion.objetivo_especifico', r.proyectoId, r);
    return r;
  });
  app.post('/api/actualizacion/:id/productos', ED, async (req, reply) => {
    const r = ACT.crearProducto(db, req.ctx, req.params.id, req.body || {});
    A(req, 'actualizacion.producto_creado', r.proyectoId, r);
    reply.code(201); return r;
  });
  app.post('/api/actualizacion/:id/productos/:pid', ED, async (req) => {
    const r = ACT.editarProducto(db, req.ctx, req.params.id, req.params.pid, req.body || {});
    if (Object.keys(r.cambios).length) A(req, 'actualizacion.producto', r.proyectoId, r);
    return r;
  });
  app.post('/api/actualizacion/:id/productos/:pid/meta-vigencia', ED, async (req) => {
    const r = ACT.fijarMetaVigencia(db, req.ctx, req.params.id, req.params.pid, req.body || {});
    if (r.antes !== r.despues) A(req, 'actualizacion.meta_vigencia', r.proyectoId, r);
    return r;
  });
  app.post('/api/actualizacion/:id/productos/:pid/quitar', ED, async (req) => {
    const r = ACT.quitarProducto(db, req.ctx, req.params.id, req.params.pid);
    A(req, 'actualizacion.producto_quitado', r.proyectoId, r);
    return r;
  });
  app.post('/api/actualizacion/:id/productos/:pid/actividades', ED, async (req, reply) => {
    const r = ACT.crearActividad(db, req.ctx, req.params.id, req.params.pid, req.body || {});
    A(req, 'actualizacion.actividad_creada', r.proyectoId, r);
    reply.code(201); return r;
  });
  app.post('/api/actualizacion/:id/actividades/:aid', ED, async (req) => {
    const r = ACT.editarActividad(db, req.ctx, req.params.id, req.params.aid, req.body || {});
    if (Object.keys(r.cambios).length) A(req, 'actualizacion.actividad', r.proyectoId, r);
    return r;
  });
  app.post('/api/actualizacion/:id/actividades/:aid/quitar', ED, async (req) => {
    const r = ACT.quitarActividad(db, req.ctx, req.params.id, req.params.aid);
    A(req, 'actualizacion.actividad_quitada', r.proyectoId, r);
    return r;
  });
  app.get('/api/vobo/pendientes', { preHandler: requiere({ permiso: 'proyecto.ver' }) }, async (req) => ({ pendientes: VBO.pendientes(db, req.ctx), puedeDar: puede(req.ctx.roles, 'vobo.dar') }));
  app.post('/api/proyectos/:id/eliminar', { preHandler: requiere({ permiso: 'proyecto.eliminar' }) }, async (req) => {
    const p = PR.eliminar(db, req.ctx, req.params.id);
    A(req, 'proyecto.eliminado', p.id, { copia: p });   // copia completa de lo eliminado queda en la bitácora
    return { ok: true };
  });

  // ---- Municipio: vistas ----
  app.get('/api/pdm', { preHandler: requiere({ permiso: 'pdm.ver' }) }, async (req) => ({ pdm: vistaPdm(db, req.ctx.tenant.id, req.query.vigencia) }));
  app.get('/api/piip', { preHandler: requiere({ permiso: 'piip.ver' }) }, async (req) => ({ piip: vistaPiip(db, req.ctx.tenant.id, String(req.query.periodo || '')) }));

  // ---- Contratación ----
  const AC = (req, accion, id, detalle) => audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion, entidad: 'contrato', entidadId: id, detalle, ip: ip(req) });
  app.get('/api/contratos', { preHandler: requiere({ permiso: 'contrato.ver' }) }, async (req) =>
    ({ contratos: CT.listar(db, req.ctx, req.query.proyecto), modalidades: CT.MODALIDADES, estados: CT.ESTADOS_CONTRATO }));
  app.post('/api/contratos', { preHandler: requiere({ permiso: 'contrato.registrar' }) }, async (req, reply) => {
    const c = CT.crear(db, req.ctx, req.body || {});
    AC(req, 'contrato.creado', c.id, { proyecto: c.proyectoId, numero: c.numero, valor: c.valor, modalidad: c.modalidad });
    return reply.code(201).send(c);
  });
  app.post('/api/contratos/:id', { preHandler: requiere({ permiso: 'contrato.registrar' }) }, async (req) => {
    const r = CT.editar(db, req.ctx, req.params.id, req.body || {});
    if (Object.keys(r.diff).length) AC(req, 'contrato.editado', r.contrato.id, { cambios: r.diff });
    return r.contrato;
  });
  app.post('/api/contratos/:id/eliminar', { preHandler: requiere({ permiso: 'contrato.eliminar' }) }, async (req) => {
    const c = CT.eliminar(db, req.ctx, req.params.id);
    AC(req, 'contrato.eliminado', c.id, { copia: c });
    return { ok: true };
  });

  app.get('/api/informes/plan-accion', { preHandler: requiere({ permiso: 'pdm.ver' }) }, async (req) => {
    const r = planAccion(db, req.ctx.tenant.id, req.query.vigencia);
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'informe.descargado', detalle: { informe: 'plan-accion', vigencia: r.vigencia, filas: r.filas.length }, ip: ip(req) });
    return r;
  });
  app.get('/api/matriz/resumen', { preHandler: requiere({ permiso: 'pdm.ver' }) }, async (req) => MZ.calcular(db, req.ctx.tenant.id, req.query.vigencia).resumen);
  app.get('/api/informes/matriz-indicadores', { preHandler: requiere({ permiso: 'pdm.ver' }) }, async (req, reply) => {
    const r = MZ.excelActualizado(db, req.ctx.tenant.id, uploadsDir, req.query.vigencia);
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'informe.descargado', detalle: { informe: 'matriz-indicadores', vigencia: r.resumen.vigencia, metas: r.resumen.metasActualizadas }, ip: ip(req) });
    reply.header('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    reply.header('Content-Disposition', 'attachment; filename="' + r.nombre + '"');
    return reply.send(r.buffer);
  });
  app.get('/api/exportar/html', { preHandler: requiere({ permiso: 'pdm.ver' }) }, async (req, reply) => {
    const modo = req.query.modo === 'formulador' ? 'formulador' : 'consulta';
    if (modo === 'formulador' && !puede(req.ctx.roles, 'proyecto.editar')) throw new ErrorUsuario('Su rol no puede editar proyectos; descargue la copia de consulta.', 403);
    const html = htmlEntidad(db, req.ctx.tenant.id, modo, req.query.vigencia);
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'informe.descargado', detalle: { informe: 'banco-html', modo }, ip: ip(req) });
    reply.header('Content-Type', 'text/html; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="Banco_Proyectos_' + req.ctx.tenant.codigo_dane + (modo === 'formulador' ? '_formulador' : '') + '.html"');
    return reply.send(html);
  });
  // Cambios hechos sin conexión en el HTML de formulador: vista previa y aplicación (con los permisos de quien los sube)
  const archivoCambios = async (req) => {
    const f = await req.file();
    if (!f) throw new ErrorUsuario('Adjunte el archivo de cambios (.json) descargado del HTML.');
    if (!/\.json$/i.test(f.filename)) throw new ErrorUsuario('El archivo de cambios debe ser .json.');
    return { nombre: f.filename, buf: await f.toBuffer() };
  };
  app.post('/api/exportar/cambios/leer', { preHandler: requiere({ permiso: 'proyecto.editar' }) }, async (req) => {
    const a = await archivoCambios(req);
    return CH.previsualizar(db, req.ctx, a.buf);
  });
  app.post('/api/exportar/cambios/aplicar', { preHandler: requiere({ permiso: 'proyecto.editar' }) }, async (req) => {
    const a = await archivoCambios(req);
    const r = CH.aplicar(db, req.ctx, a.buf, (accion, pid, detalle) => A(req, accion, pid, { ...detalle, origen: 'archivo-html', archivo: a.nombre }));
    audit(db, { tenantId: req.ctx.tenant.id, user: req.ctx.user, accion: 'html.cambios_aplicados', detalle: { archivo: a.nombre, aplicados: r.aplicados, sinCambio: r.sinCambio, errores: r.errores }, ip: ip(req) });
    return r;
  });
  app.get('/api/fuentes', { preHandler: requiere({ permiso: 'pdm.ver' }) }, async (req) => vistaFuentes(db, req.ctx.tenant.id));
  app.get('/api/auditoria', { preHandler: requiere({ permiso: 'auditoria.ver' }) }, async (req) =>
    db.prepare('SELECT id, user_email, accion, entidad, entidad_id, detalle_json, ip, creado_en FROM audit_log WHERE tenant_id = ? ORDER BY id DESC LIMIT 500').all(req.ctx.tenant.id));

  app.get('/api/salud', async () => ({ ok: true, core: CORE.CORE_SHA256.slice(0, 12) }));

  return app;
}

// Arranque directo: node src/server.js
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const port = Number(process.env.PORT || 3000);
  const app = buildApp({ secure: process.env.NODE_ENV === 'production', logger: { level: 'info' } });
  app.listen({ port, host: process.env.HOST || '127.0.0.1' }).then(() => {
    console.log(`Banco de Proyectos escuchando en http://localhost:${port}`);
  });
}
