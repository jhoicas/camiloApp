// Base de datos local del esqueleto: SQLite integrado en Node (node:sqlite).
// En producción se reemplaza por PostgreSQL + Row-Level Security (ver docs/01).
// REGLA: toda tabla de negocio lleva tenant_id y toda consulta de negocio
// filtra por el tenant_id de la SESIÓN, nunca por uno recibido del navegador.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS tenants (
  id            INTEGER PRIMARY KEY,
  codigo_dane   TEXT NOT NULL UNIQUE,
  nombre        TEXT NOT NULL,
  departamento  TEXT NOT NULL DEFAULT '',
  categoria     TEXT NOT NULL DEFAULT '',      -- Ley 617/2000: especial, 1..6
  plan          TEXT NOT NULL DEFAULT 'esencial',
  estado        TEXT NOT NULL DEFAULT 'activo',
  creado_en     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS users (
  id               INTEGER PRIMARY KEY,
  tenant_id        INTEGER REFERENCES tenants(id),   -- NULL = administrador de la plataforma
  email            TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre           TEXT NOT NULL,
  cargo            TEXT NOT NULL DEFAULT '',
  dependencia      TEXT NOT NULL DEFAULT '',
  password_hash    TEXT NOT NULL,
  debe_cambiar     INTEGER NOT NULL DEFAULT 1,
  activo           INTEGER NOT NULL DEFAULT 1,
  intentos_fallidos INTEGER NOT NULL DEFAULT 0,
  bloqueado_hasta  TEXT,
  ultimo_acceso    TEXT,
  creado_en        TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id  INTEGER REFERENCES tenants(id),
  rol        TEXT NOT NULL,
  PRIMARY KEY (user_id, rol)
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash     TEXT PRIMARY KEY,                 -- sha256 del token; el token solo vive en la cookie
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tenant_id   INTEGER REFERENCES tenants(id),
  csrf        TEXT NOT NULL,
  creada_en   TEXT NOT NULL,
  ultimo_uso  TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT
);

CREATE TABLE IF NOT EXISTS consentimientos (
  id               INTEGER PRIMARY KEY,
  tenant_id        INTEGER REFERENCES tenants(id),
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_politica TEXT NOT NULL,
  aceptado_en      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  ip               TEXT
);

-- Cada archivo importado queda registrado, con su hash, aunque luego se descarte.
CREATE TABLE IF NOT EXISTS imports (
  id             INTEGER PRIMARY KEY,
  tenant_id      INTEGER NOT NULL REFERENCES tenants(id),
  tipo           TEXT NOT NULL,                 -- 'anexo' | 'piip'
  estado         TEXT NOT NULL DEFAULT 'pendiente', -- pendiente | guardado | descartado
  archivo        TEXT NOT NULL,
  sha256         TEXT NOT NULL,
  periodo        TEXT,                          -- PIIP: AAAA-MM ; Anexo: fecha de corte
  resumen_json   TEXT NOT NULL,
  data_json      TEXT NOT NULL,                 -- salida exacta del parser CORE
  importado_por  INTEGER NOT NULL REFERENCES users(id),
  importado_en   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  confirmado_en  TEXT
);
CREATE INDEX IF NOT EXISTS imports_tenant ON imports(tenant_id, tipo, estado);

-- Anexo 1 vigente del municipio (apunta al último import confirmado)
CREATE TABLE IF NOT EXISTS pdm_vigente (
  tenant_id  INTEGER PRIMARY KEY REFERENCES tenants(id),
  import_id  INTEGER NOT NULL REFERENCES imports(id)
);

-- Ediciones de avance por meta (misma estructura "edits" del prototipo)
CREATE TABLE IF NOT EXISTS meta_edits (
  tenant_id  INTEGER NOT NULL REFERENCES tenants(id),
  meta_key   TEXT NOT NULL,
  data_json  TEXT NOT NULL,
  editado_por INTEGER REFERENCES users(id),
  editado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (tenant_id, meta_key)
);

-- PIIP: catálogo acumulado (proyectos/productos/actividades) y un registro por mes
CREATE TABLE IF NOT EXISTS piip_catalogo (
  tenant_id  INTEGER PRIMARY KEY REFERENCES tenants(id),
  data_json  TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS piip_periodos (
  tenant_id  INTEGER NOT NULL REFERENCES tenants(id),
  periodo    TEXT NOT NULL,
  import_id  INTEGER NOT NULL REFERENCES imports(id),
  data_json  TEXT NOT NULL,                     -- {periodo, archivo, corte, act, ind}
  PRIMARY KEY (tenant_id, periodo)
);

-- Proyectos registrados en el banco (ficha + árbol de problemas)
CREATE TABLE IF NOT EXISTS proyectos (
  id             INTEGER PRIMARY KEY,
  tenant_id      INTEGER NOT NULL REFERENCES tenants(id),
  bpin           TEXT NOT NULL DEFAULT '',
  nombre         TEXT NOT NULL,
  estado         TEXT NOT NULL DEFAULT 'En formulación',
  sector         TEXT NOT NULL DEFAULT '',
  linea          TEXT NOT NULL DEFAULT '',
  dependencia    TEXT NOT NULL DEFAULT '',      -- secretaría dueña del proyecto
  responsable    TEXT NOT NULL DEFAULT '',
  territorio     TEXT NOT NULL DEFAULT '',
  costo_total    REAL,
  objetivo       TEXT NOT NULL DEFAULT '',
  pob_afectada   TEXT NOT NULL DEFAULT '',
  pob_objetivo   TEXT NOT NULL DEFAULT '',
  arbol_json     TEXT,                          -- {problema, descripcion, causas:[{t,ind:[]}], efectos:[{t,ind:[]}]}
  productos_json TEXT,                          -- cadena de valor MGA: [{nombre, unidad, meta, indicador, costo}]
  bitacora       TEXT NOT NULL DEFAULT '',
  origen         TEXT NOT NULL DEFAULT 'Manual',
  creado_por     INTEGER REFERENCES users(id),
  creado_en      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_por INTEGER REFERENCES users(id),
  actualizado_en TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS proyectos_tenant ON proyectos(tenant_id);
CREATE UNIQUE INDEX IF NOT EXISTS proyectos_bpin ON proyectos(tenant_id, bpin) WHERE bpin <> '';

-- Cadena de valor del proyecto (desde la MGA): productos → actividades
CREATE TABLE IF NOT EXISTS proyecto_productos (
  id           INTEGER PRIMARY KEY,
  tenant_id    INTEGER NOT NULL REFERENCES tenants(id),
  proyecto_id  INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  orden        INTEGER NOT NULL DEFAULT 0,
  nombre       TEXT NOT NULL,
  unidad       TEXT NOT NULL DEFAULT '',
  meta         REAL,
  indicador    TEXT NOT NULL DEFAULT '',
  costo        REAL,
  en_mga       INTEGER NOT NULL DEFAULT 1,      -- 0 = ya no viene en el último XML, se conserva por tener datos
  -- Homologación con la meta de producto del plan de desarrollo (Anexo 1)
  objetivo_especifico TEXT NOT NULL DEFAULT '',
  codigo_catalogo TEXT NOT NULL DEFAULT '',      -- código del producto en el catálogo MGA (llave con el presupuesto municipal)
  meta_key     TEXT, meta_codigo TEXT, meta_texto TEXT, meta_linea TEXT,
  meta_transcripcion TEXT,                     -- texto literal de la meta tal como está escrita en el plan de desarrollo
  homologado_por INTEGER REFERENCES users(id), homologado_en TEXT
);
CREATE INDEX IF NOT EXISTS prod_proyecto ON proyecto_productos(tenant_id, proyecto_id);

CREATE TABLE IF NOT EXISTS proyecto_actividades (
  id           INTEGER PRIMARY KEY,
  tenant_id    INTEGER NOT NULL REFERENCES tenants(id),
  proyecto_id  INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  producto_id  INTEGER NOT NULL REFERENCES proyecto_productos(id) ON DELETE CASCADE,
  orden        INTEGER NOT NULL DEFAULT 0,
  nombre       TEXT NOT NULL,
  etapa        TEXT NOT NULL DEFAULT '',
  costo        REAL,                          -- costo total de la actividad en la MGA
  periodos_json TEXT,                         -- costo MGA por periodo: [{periodo, valor}]
  en_mga       INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS act_proyecto ON proyecto_actividades(tenant_id, proyecto_id);

-- Fuentes de financiación de cada actividad. "pep" = elemento PEP / código de apropiación en el sistema
-- financiero (SAP): con PEP + fondo, la importación del reporte de ejecución llena los meses sola.
CREATE TABLE IF NOT EXISTS actividad_fuentes (
  id            INTEGER PRIMARY KEY,
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  proyecto_id   INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  actividad_id  INTEGER NOT NULL REFERENCES proyecto_actividades(id) ON DELETE CASCADE,
  fuente_codigo TEXT NOT NULL DEFAULT '',     -- p. ej. código del fondo en SAP
  fuente_nombre TEXT NOT NULL DEFAULT '',     -- p. ej. "SGP Educación", "Recursos propios"
  pep           TEXT NOT NULL DEFAULT '',
  ccpet_codigo  TEXT NOT NULL DEFAULT '',     -- cuenta CCPET (presupuesto detallado)
  ccpet_nombre  TEXT NOT NULL DEFAULT '',
  unidad        TEXT NOT NULL DEFAULT '',
  cantidad      REAL,
  creado_por    INTEGER REFERENCES users(id),
  creado_en     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS af_actividad ON actividad_fuentes(tenant_id, actividad_id);
CREATE INDEX IF NOT EXISTS af_pep ON actividad_fuentes(tenant_id, pep, fuente_codigo);

-- Ejecución mensual por actividad y fuente: valores ACUMULADOS al corte de cada mes
CREATE TABLE IF NOT EXISTS fuente_ejecucion (
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  fuente_id     INTEGER NOT NULL REFERENCES actividad_fuentes(id) ON DELETE CASCADE,
  vigencia      INTEGER NOT NULL,
  mes           INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
  definitivo    REAL,
  compromisos   REAL,
  obligaciones  REAL,
  pagos         REAL,
  origen        TEXT NOT NULL DEFAULT 'manual',  -- 'manual' o 'sap:<import_id>'
  actualizado_por INTEGER REFERENCES users(id),
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (fuente_id, vigencia, mes)
);

-- Filas del reporte de ejecución presupuestal (SAP Z080 u otro) importado, por corte
CREATE TABLE IF NOT EXISTS sap_ejecucion (
  id            INTEGER PRIMARY KEY,
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  import_id     INTEGER NOT NULL REFERENCES imports(id),
  vigencia      INTEGER NOT NULL,
  mes           INTEGER NOT NULL,
  bpin          TEXT NOT NULL DEFAULT '',
  proyecto_sap  TEXT NOT NULL DEFAULT '',
  pep           TEXT NOT NULL DEFAULT '',
  pep_desc      TEXT NOT NULL DEFAULT '',
  fondo         TEXT NOT NULL DEFAULT '',
  fondo_nombre  TEXT NOT NULL DEFAULT '',
  mascara       TEXT NOT NULL DEFAULT '',     -- máscara del fondo (= código de fuente del presupuesto detallado)
  meta_codigo   TEXT NOT NULL DEFAULT '',
  meta_desc     TEXT NOT NULL DEFAULT '',
  definitivo    REAL NOT NULL DEFAULT 0,
  compromisos   REAL,
  obligaciones  REAL NOT NULL DEFAULT 0,
  pagos         REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sap_corte ON sap_ejecucion(tenant_id, vigencia, mes);
CREATE INDEX IF NOT EXISTS sap_bpin ON sap_ejecucion(tenant_id, bpin);

-- Contratos de cada proyecto (opcionalmente de una actividad)
CREATE TABLE IF NOT EXISTS contratos (
  id            INTEGER PRIMARY KEY,
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  proyecto_id   INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  actividad_id  INTEGER REFERENCES proyecto_actividades(id) ON DELETE SET NULL,
  numero        TEXT NOT NULL DEFAULT '',
  modalidad     TEXT NOT NULL,
  estado        TEXT NOT NULL,
  objeto        TEXT NOT NULL,
  contratista   TEXT NOT NULL DEFAULT '',
  nit           TEXT NOT NULL DEFAULT '',       -- NIT o C.C.: dato personal si es persona natural
  valor         REAL,
  pagado        REAL,
  inicio        TEXT NOT NULL DEFAULT '',
  plazo_meses   REAL,
  avance        REAL,
  supervisor    TEXT NOT NULL DEFAULT '',
  fuente        TEXT NOT NULL DEFAULT '',
  secop         TEXT NOT NULL DEFAULT '',
  creado_por    INTEGER REFERENCES users(id),
  creado_en     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  actualizado_por INTEGER REFERENCES users(id),
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS contratos_proyecto ON contratos(tenant_id, proyecto_id);

-- Ejecución presupuestal por PRODUCTO (formato del municipio: BPIN + código de producto MGA), acumulada al corte
CREATE TABLE IF NOT EXISTS ppto_producto (
  id            INTEGER PRIMARY KEY,
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  import_id     INTEGER NOT NULL REFERENCES imports(id),
  vigencia      INTEGER NOT NULL,
  mes           INTEGER NOT NULL,
  bpin          TEXT NOT NULL,
  codigo        TEXT NOT NULL,
  producto      TEXT NOT NULL DEFAULT '',
  fuentes       TEXT NOT NULL DEFAULT '',
  definitivo REAL, compromisos REAL, obligaciones REAL, pagos REAL,
  spi_vigente REAL, spi_obligado REAL, meta_vigencia REAL, avance_fisico REAL,
  estado_cruce  TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS ppto_corte ON ppto_producto(tenant_id, vigencia, mes);
CREATE INDEX IF NOT EXISTS ppto_llave ON ppto_producto(tenant_id, bpin, codigo);

CREATE TABLE IF NOT EXISTS producto_ejecucion (
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  producto_id   INTEGER NOT NULL REFERENCES proyecto_productos(id) ON DELETE CASCADE,
  vigencia      INTEGER NOT NULL,
  mes           INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
  definitivo REAL, compromisos REAL, obligaciones REAL, pagos REAL,
  spi_vigente REAL, spi_obligado REAL, meta_vigencia REAL, avance_fisico REAL,
  fuentes       TEXT NOT NULL DEFAULT '',
  estado_cruce  TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT '',
  origen        TEXT NOT NULL,                  -- 'ppto:<import_id>'
  actualizado_por INTEGER REFERENCES users(id),
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (producto_id, vigencia, mes)
);

-- Ejecución por PROYECTO × FUENTE (se prorratea a las actividades × fuente según su valor definitivo)
CREATE TABLE IF NOT EXISTS ppto_fuente (
  id            INTEGER PRIMARY KEY,
  tenant_id     INTEGER NOT NULL REFERENCES tenants(id),
  import_id     INTEGER NOT NULL REFERENCES imports(id),
  vigencia      INTEGER NOT NULL,
  mes           INTEGER NOT NULL,
  bpin          TEXT NOT NULL,
  proyecto_sap  TEXT NOT NULL DEFAULT '',
  mascara       TEXT NOT NULL DEFAULT '',
  codigo_fondo  TEXT NOT NULL DEFAULT '',
  fuente        TEXT NOT NULL DEFAULT '',
  definitivo REAL, compromisos REAL, obligaciones REAL, pagos REAL
);
CREATE INDEX IF NOT EXISTS ppto_fuente_corte ON ppto_fuente(tenant_id, vigencia, mes, bpin);

-- Visto bueno del viabilizador (historial: cada decisión es una fila)
CREATE TABLE IF NOT EXISTS vobos (
  id           INTEGER PRIMARY KEY,
  tenant_id    INTEGER NOT NULL REFERENCES tenants(id),
  proyecto_id  INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  tipo         TEXT NOT NULL CHECK (tipo IN ('registro', 'mes')),
  vigencia     INTEGER,
  mes          INTEGER,
  decision     TEXT NOT NULL CHECK (decision IN ('aprobado', 'devuelto')),
  observacion  TEXT NOT NULL DEFAULT '',
  usuario_id   INTEGER NOT NULL REFERENCES users(id),
  creado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS vobos_proyecto ON vobos(tenant_id, proyecto_id, tipo, vigencia, mes);

-- Consecutivo del PI del banco por municipio y año (nunca se reutiliza un número)
CREATE TABLE IF NOT EXISTS pi_secuencia (
  tenant_id  INTEGER NOT NULL REFERENCES tenants(id),
  anio       INTEGER NOT NULL,
  ultimo     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, anio)
);

-- Base del Plan de Desarrollo Territorial (PDT): metas de producto con su texto literal (transcripción)
CREATE TABLE IF NOT EXISTS pdt_metas (
  id INTEGER PRIMARY KEY, tenant_id INTEGER NOT NULL REFERENCES tenants(id), import_id INTEGER NOT NULL REFERENCES imports(id),
  linea_num TEXT, linea TEXT, objetivo TEXT, cod_mr TEXT, mr TEXT, cod_sector TEXT, sector TEXT, cod_programa TEXT, programa TEXT, ods TEXT,
  cod_producto TEXT, producto TEXT, cod_indicador TEXT, indicador TEXT, unidad TEXT, meta_codigo TEXT, meta_texto TEXT, responsable TEXT
);
CREATE INDEX IF NOT EXISTS pdt_producto ON pdt_metas(tenant_id, cod_producto);

-- Meta del producto por vigencia: lo que se debe alcanzar en cada vigencia (la meta total del producto sigue en proyecto_productos.meta)
CREATE TABLE IF NOT EXISTS producto_metas (
  tenant_id    INTEGER NOT NULL REFERENCES tenants(id),
  producto_id  INTEGER NOT NULL REFERENCES proyecto_productos(id) ON DELETE CASCADE,
  vigencia     INTEGER NOT NULL,
  meta         REAL NOT NULL,
  actualizado_por INTEGER REFERENCES users(id),
  actualizado_en  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY (producto_id, vigencia)
);

-- Adiciones sumadas a un registro actividad × fuente existente (misma fuente): se suman al definitivo de la vigencia
-- sin crear un elemento PEP nuevo; aquí queda el historial con su explicación
CREATE TABLE IF NOT EXISTS fuente_adiciones (
  id           INTEGER PRIMARY KEY,
  tenant_id    INTEGER NOT NULL REFERENCES tenants(id),
  fuente_id    INTEGER NOT NULL REFERENCES actividad_fuentes(id) ON DELETE CASCADE,
  vigencia     INTEGER NOT NULL,
  valor        REAL NOT NULL,
  antes        REAL,
  despues      REAL,
  observacion  TEXT NOT NULL DEFAULT '',
  usuario_id   INTEGER REFERENCES users(id),
  creado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

-- Versiones del registro: al aprobar el registro (visto bueno) se guarda la foto de los valores definitivos por actividad × fuente.
-- El concepto favorable de cada modificación sale de comparar una versión con la anterior.
CREATE TABLE IF NOT EXISTS registro_versiones (
  id           INTEGER PRIMARY KEY,
  tenant_id    INTEGER NOT NULL REFERENCES tenants(id),
  proyecto_id  INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  numero       INTEGER NOT NULL,
  vobo_id      INTEGER,
  base         INTEGER NOT NULL DEFAULT 0,      -- 1 = foto de partida (proyectos ya aprobados antes de esta función): no genera concepto
  aprobado_por INTEGER REFERENCES users(id),
  creado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS registro_valores (
  version_id   INTEGER NOT NULL REFERENCES registro_versiones(id) ON DELETE CASCADE,
  fuente_id    INTEGER NOT NULL,
  vigencia     INTEGER NOT NULL,
  definitivo   REAL NOT NULL,
  elemento     TEXT NOT NULL DEFAULT '',
  fuente_codigo TEXT NOT NULL DEFAULT '',
  fuente_nombre TEXT NOT NULL DEFAULT '',
  actividad    TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (version_id, fuente_id, vigencia)
);

-- Documentos del proyecto por vigencia (POAI) en las carpetas de SAP: 1 Carta … 7 Anexos. El archivo se guarda por su SHA-256;
-- quitar un documento lo marca como eliminado (no se borra el archivo, queda para la auditoría).
CREATE TABLE IF NOT EXISTS proyecto_documentos (
  id           INTEGER PRIMARY KEY,
  tenant_id    INTEGER NOT NULL REFERENCES tenants(id),
  proyecto_id  INTEGER NOT NULL REFERENCES proyectos(id) ON DELETE CASCADE,
  vigencia     INTEGER NOT NULL,
  carpeta      INTEGER NOT NULL CHECK (carpeta BETWEEN 1 AND 7),
  nombre       TEXT NOT NULL,
  extension    TEXT NOT NULL,
  tamano       INTEGER NOT NULL,
  sha256       TEXT NOT NULL,
  observacion  TEXT NOT NULL DEFAULT '',
  subido_por   INTEGER REFERENCES users(id),
  subido_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  eliminado_por INTEGER REFERENCES users(id),
  eliminado_en TEXT
);
CREATE INDEX IF NOT EXISTS docs_proyecto ON proyecto_documentos(tenant_id, proyecto_id, vigencia, carpeta);

-- Bitácora de auditoría: SOLO INSERCIÓN (los triggers impiden modificarla)
CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY,
  tenant_id   INTEGER REFERENCES tenants(id),
  user_id     INTEGER REFERENCES users(id),
  user_email  TEXT,
  accion      TEXT NOT NULL,
  entidad     TEXT,
  entidad_id  TEXT,
  detalle_json TEXT,
  ip          TEXT,
  creado_en   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE INDEX IF NOT EXISTS audit_tenant ON audit_log(tenant_id, id);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'La bitácora de auditoría no se puede modificar'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log
  BEGIN SELECT RAISE(ABORT, 'La bitácora de auditoría no se puede borrar'); END;
`;

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  // Migraciones simples para bases creadas con versiones anteriores del esqueleto
  const vieja = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'actividad_ejecucion'").get();
  if (vieja && db.prepare('SELECT COUNT(*) n FROM actividad_ejecucion').get().n === 0) db.exec('DROP TABLE actividad_ejecucion');
  const cols = db.prepare('PRAGMA table_info(proyectos)').all().map((c) => c.name);
  if (!cols.includes('productos_json')) db.exec('ALTER TABLE proyectos ADD COLUMN productos_json TEXT');
  const pc = db.prepare('PRAGMA table_info(proyecto_productos)').all().map((c) => c.name);
  if (!pc.includes('objetivo_especifico')) db.exec("ALTER TABLE proyecto_productos ADD COLUMN objetivo_especifico TEXT NOT NULL DEFAULT ''");
  const yaBloqueo = db.prepare('PRAGMA table_info(proyecto_actividades)').all().some((c) => c.name === 'bloqueada');
  for (const [t, col, tipo] of [['fuente_ejecucion', 'compromisos', 'REAL'], ['sap_ejecucion', 'compromisos', 'REAL'], ['actividad_fuentes', 'ccpet_codigo', "TEXT NOT NULL DEFAULT ''"],
    ['actividad_fuentes', 'ccpet_nombre', "TEXT NOT NULL DEFAULT ''"], ['actividad_fuentes', 'unidad', "TEXT NOT NULL DEFAULT ''"], ['actividad_fuentes', 'cantidad', 'REAL'], ['sap_ejecucion', 'mascara', "TEXT NOT NULL DEFAULT ''"],
    ['actividad_fuentes', 'codigo_elemento', "TEXT NOT NULL DEFAULT ''"], ['actividad_fuentes', 'definitivo', 'REAL'], ['actividad_fuentes', 'definitivo_origen', "TEXT NOT NULL DEFAULT ''"],
    ['actividad_fuentes', 'definitivo_en', 'TEXT'], ['proyectos', 'codigo_pi', "TEXT NOT NULL DEFAULT ''"],
    ['proyecto_actividades', 'piip_id', "TEXT NOT NULL DEFAULT ''"], ['proyecto_actividades', 'piip_vigente', 'REAL'], ['proyecto_actividades', 'piip_obligado', 'REAL'],
    // Ficha de la tarea en SAP PPM: «Datos básicos» (número, clasificación, fechas, status) y «Datos Plan de Desarrollo»
    ['proyectos', 'sap_numero', "TEXT NOT NULL DEFAULT ''"], ['proyecto_productos', 'sap_numero', "TEXT NOT NULL DEFAULT ''"],
    ...['sap_numero', 'sap_clasificacion', 'sap_status', 'fecha_inicio', 'fecha_fin', 'ccpet', 'politica_publica', 'tipo_gasto', 'pasivo_exigible',
      'gasto_social', 'presupuesto_participativo', 'tipo_inversion', 'trazador_01', 'trazador_02', 'trazador_03', 'trazador_04', 'trazador_05']
      .map((c) => ['proyecto_actividades', c, "TEXT NOT NULL DEFAULT ''"]),
    // Vigencia de la actividad (como la tarea en SAP). NULL = actividad anterior a este campo: vale para las vigencias en que tenga valor
    ['proyecto_actividades', 'vigencia', 'INTEGER'], ['proyecto_actividades', 'origen_actividad_id', 'INTEGER'],
    // Adición: más dinero para una misma actividad (de otra fuente o de la misma), con su explicación
    ['actividad_fuentes', 'tipo', "TEXT NOT NULL DEFAULT 'inicial'"], ['actividad_fuentes', 'observacion', "TEXT NOT NULL DEFAULT ''"],
    // Elemento PEP de la actividad: PI del proyecto + número del producto + orden de la actividad (o el que asigne el sistema financiero)
    ['proyecto_actividades', 'pep', "TEXT NOT NULL DEFAULT ''"],
    // Bloqueo al aprobar el registro: lo registrado no se edita; solo se adicionan actividades y fuentes nuevas
    ['proyecto_actividades', 'bloqueada', 'INTEGER NOT NULL DEFAULT 0'], ['actividad_fuentes', 'bloqueada', 'INTEGER NOT NULL DEFAULT 0']]) {
    if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === col)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${col} ${tipo}`);
  }
  // Foto de partida para proyectos con el registro ya aprobado: los conceptos favorables comparan contra ella
  db.prepare(`SELECT DISTINCT v.proyecto_id AS p, v.tenant_id AS t FROM vobos v WHERE v.tipo = 'registro' AND v.decision = 'aprobado'
    AND NOT EXISTS (SELECT 1 FROM registro_versiones r WHERE r.proyecto_id = v.proyecto_id)`).all().forEach(({ p, t }) => {
    const r = db.prepare('INSERT INTO registro_versiones (tenant_id, proyecto_id, numero, base) VALUES (?,?,1,1)').run(t, p);
    db.prepare(`INSERT INTO registro_valores (version_id, fuente_id, vigencia, definitivo, elemento, fuente_codigo, fuente_nombre, actividad)
      SELECT ?, f.id, d.vigencia, d.definitivo, f.codigo_elemento, f.fuente_codigo, f.fuente_nombre, a.nombre FROM fuente_definitivo d
      JOIN actividad_fuentes f ON f.id = d.fuente_id JOIN proyecto_actividades a ON a.id = f.actividad_id WHERE f.proyecto_id = ? AND d.definitivo IS NOT NULL`).run(Number(r.lastInsertRowid), p);
  });
  if (!yaBloqueo) {   // proyectos con el registro ya aprobado: lo existente queda bloqueado desde esta versión
    db.exec("UPDATE proyecto_actividades SET bloqueada = 1 WHERE proyecto_id IN (SELECT proyecto_id FROM vobos WHERE tipo = 'registro' AND decision = 'aprobado')");
    db.exec("UPDATE actividad_fuentes SET bloqueada = 1 WHERE proyecto_id IN (SELECT proyecto_id FROM vobos WHERE tipo = 'registro' AND decision = 'aprobado')");
  }
  if (!pc.includes('codigo_catalogo')) db.exec("ALTER TABLE proyecto_productos ADD COLUMN codigo_catalogo TEXT NOT NULL DEFAULT ''");
  if (!pc.includes('meta_transcripcion')) db.exec('ALTER TABLE proyecto_productos ADD COLUMN meta_transcripcion TEXT');
  // PI del banco: código propio de cada proyecto (PI-AAAA-NNNN), asignado al crearlo
  const colsP = db.prepare('PRAGMA table_info(proyectos)').all().map((c) => c.name);
  if (!colsP.includes('codigo_banco')) {
    db.exec("ALTER TABLE proyectos ADD COLUMN codigo_banco TEXT NOT NULL DEFAULT ''");
    db.exec("UPDATE actividad_fuentes SET codigo_elemento = ''");   // los códigos de elemento pasan a basarse en el PI del banco
  }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS proyectos_codigo_banco ON proyectos(tenant_id, codigo_banco) WHERE codigo_banco <> '';
    CREATE TRIGGER IF NOT EXISTS proyectos_pi_banco AFTER INSERT ON proyectos WHEN NEW.codigo_banco = '' BEGIN
      INSERT OR IGNORE INTO pi_secuencia (tenant_id, anio, ultimo) VALUES (NEW.tenant_id, CAST(strftime('%Y', NEW.creado_en) AS INTEGER), 0);
      UPDATE pi_secuencia SET ultimo = ultimo + 1 WHERE tenant_id = NEW.tenant_id AND anio = CAST(strftime('%Y', NEW.creado_en) AS INTEGER);
      UPDATE proyectos SET codigo_banco = 'PI-' || strftime('%Y', NEW.creado_en) || '-' || printf('%04d',
        (SELECT ultimo FROM pi_secuencia WHERE tenant_id = NEW.tenant_id AND anio = CAST(strftime('%Y', NEW.creado_en) AS INTEGER))) WHERE id = NEW.id;
    END;`);
  // Proyectos creados antes: se les asigna su PI en el orden en que se crearon
  for (const p of db.prepare("SELECT id, tenant_id, creado_en FROM proyectos WHERE codigo_banco = '' ORDER BY creado_en, id").all()) {
    const anio = Number(String(p.creado_en).slice(0, 4)) || new Date().getFullYear();
    db.prepare('INSERT OR IGNORE INTO pi_secuencia (tenant_id, anio, ultimo) VALUES (?,?,0)').run(p.tenant_id, anio);
    db.prepare('UPDATE pi_secuencia SET ultimo = ultimo + 1 WHERE tenant_id = ? AND anio = ?').run(p.tenant_id, anio);
    const n = db.prepare('SELECT ultimo FROM pi_secuencia WHERE tenant_id = ? AND anio = ?').get(p.tenant_id, anio).ultimo;
    db.prepare('UPDATE proyectos SET codigo_banco = ? WHERE id = ?').run('PI-' + anio + '-' + String(n).padStart(4, '0'), p.id);
  }
  // Filas antiguas del presupuesto detallado en el seguimiento mensual: el definitivo pasa al registro (proyecto) y la fila se retira
  db.exec(`UPDATE actividad_fuentes SET definitivo = (SELECT e.definitivo FROM fuente_ejecucion e WHERE e.fuente_id = actividad_fuentes.id AND e.origen LIKE 'presupuesto:%' ORDER BY e.vigencia DESC, e.mes DESC LIMIT 1),
      definitivo_origen = 'presupuesto' WHERE definitivo IS NULL AND EXISTS (SELECT 1 FROM fuente_ejecucion e WHERE e.fuente_id = actividad_fuentes.id AND e.origen LIKE 'presupuesto:%')`);
  db.exec("DELETE FROM fuente_ejecucion WHERE origen LIKE 'presupuesto:%' AND compromisos IS NULL AND obligaciones IS NULL AND pagos IS NULL");
  // Valor definitivo POR VIGENCIA de cada registro actividad × fuente (cuatrienio: cada año tiene su apropiación).
  // actividad_fuentes.definitivo queda como copia del de la vigencia más reciente.
  db.exec(`CREATE TABLE IF NOT EXISTS fuente_definitivo (
    tenant_id      INTEGER NOT NULL REFERENCES tenants(id),
    fuente_id      INTEGER NOT NULL REFERENCES actividad_fuentes(id) ON DELETE CASCADE,
    vigencia       INTEGER NOT NULL,
    definitivo     REAL NOT NULL,
    origen         TEXT NOT NULL DEFAULT '',
    actualizado_en TEXT NOT NULL,
    PRIMARY KEY (fuente_id, vigencia));
    CREATE INDEX IF NOT EXISTS fuente_definitivo_tenant ON fuente_definitivo (tenant_id, vigencia);`);
  // Datos anteriores: el definitivo único pasa a la vigencia de su seguimiento (o del año en que se registró)
  db.prepare(`INSERT INTO fuente_definitivo (tenant_id, fuente_id, vigencia, definitivo, origen, actualizado_en)
    SELECT f.tenant_id, f.id, COALESCE((SELECT MAX(e.vigencia) FROM fuente_ejecucion e WHERE e.fuente_id = f.id), CAST(substr(f.definitivo_en, 1, 4) AS INTEGER), ?),
      f.definitivo, f.definitivo_origen, COALESCE(f.definitivo_en, ?)
    FROM actividad_fuentes f WHERE f.definitivo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM fuente_definitivo d WHERE d.fuente_id = f.id)`).run(new Date().getFullYear(), new Date().toISOString());
  // Fichas importadas antes de existir la tabla de productos: pasar productos_json a proyecto_productos
  db.prepare("SELECT id, tenant_id, productos_json FROM proyectos WHERE productos_json IS NOT NULL AND productos_json <> '[]' AND NOT EXISTS (SELECT 1 FROM proyecto_productos x WHERE x.proyecto_id = proyectos.id)").all().forEach((p) => {
    JSON.parse(p.productos_json).forEach((x, i) => db.prepare('INSERT INTO proyecto_productos (tenant_id, proyecto_id, orden, nombre, unidad, meta, indicador, costo) VALUES (?,?,?,?,?,?,?,?)').run(p.tenant_id, p.id, i, x.nombre || 'Producto', x.unidad || '', x.meta ?? null, x.indicador || '', x.costo ?? null));
  });
  return db;
}

// Ejecuta fn dentro de una transacción.
export function tx(db, fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
