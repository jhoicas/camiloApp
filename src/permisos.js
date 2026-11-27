// Roles y permisos (ver docs/01-arquitectura-y-plan.md, sección 6).
export const ROLES = {
  admin:          'Administrador del municipio',
  planeacion:     'Planeación',
  formulador:     'Formulador',      // actualiza la plataforma: cargas y cambios manuales en cualquier proyecto
  viabilizador:   'Viabilizador',    // da el visto bueno (VoBo) al registro inicial y a cada mes
  secretaria:     'Secretaría sectorial',
  hacienda:       'Hacienda',
  control:        'Control interno',
  consulta:       'Concejo / consulta',
};

const TODOS = ['admin', 'planeacion', 'formulador', 'viabilizador', 'secretaria', 'hacienda', 'control', 'consulta'];

const P = {
  'tablero.ver':          TODOS,
  'pdm.ver':              TODOS,
  'pdm.importar':         ['admin', 'planeacion', 'formulador'],
  'piip.ver':             TODOS,
  'piip.importar':        ['admin', 'planeacion', 'formulador'],
  'proyecto.ver':         TODOS,
  'proyecto.crear':       ['admin', 'planeacion', 'formulador', 'secretaria'],
  'proyecto.editar':      ['admin', 'planeacion', 'formulador', 'secretaria'],  // secretaría: solo su dependencia
  'proyecto.alcance_total': ['admin', 'planeacion', 'formulador', 'viabilizador'], // actúa sobre todos los proyectos del municipio
  'proyecto.viabilizar':  ['admin', 'planeacion', 'viabilizador'],                // estados Viabilizado en adelante
  'proyecto.eliminar':    ['admin', 'planeacion'],
  'proyecto.homologar':   ['admin', 'planeacion', 'formulador', 'secretaria'],  // meta PDM ↔ producto (secretaría: su dependencia)
  'proyecto.ejecucion':   ['admin', 'planeacion', 'formulador', 'hacienda', 'secretaria'], // definitivo/obligaciones/pagos por mes
  'vobo.dar':             ['admin', 'viabilizador'],                            // visto bueno del registro inicial y de cada mes
  'contrato.ver':         TODOS,
  'contrato.registrar':   ['admin', 'planeacion', 'formulador', 'secretaria'],  // secretaría: proyectos de su dependencia
  'contrato.eliminar':    ['admin', 'planeacion'],
  'ejecucion.importar':   ['admin', 'hacienda', 'planeacion', 'formulador'],
  'imports.historial':    ['admin', 'planeacion', 'formulador', 'viabilizador', 'hacienda', 'control'],
  'usuarios.administrar': ['admin'],
  'auditoria.ver':        ['admin', 'control'],
};

export function permisosDe(roles) {
  return Object.keys(P).filter((p) => P[p].some((r) => roles.includes(r)));
}

export function puede(roles, permiso) {
  return (P[permiso] || []).some((r) => roles.includes(r));
}
