// Lectura del XML "ProjectSummary" exportado de la MGA Web / PIIP → ficha del proyecto + árbol de problemas.
// Solo se toman datos del proyecto. NO se leen los identificadores de formuladores ni usuarios
// (Formulator, CreatedBy, ModifiedBy), que son datos personales (Ley 1581).
import { parseXml, hijo, hijos, texto } from './xml.js';
import { CORE } from './importar.js';

const TERR = (s) => {
  const k = String(s || '').toLowerCase();
  const u = /urban/.test(k), r = /rural/.test(k);
  return u && r ? 'Urbano y rural' : u ? 'Urbano' : r ? 'Rural' : '';
};

export function leerMgaXml(buf) {
  let t;
  try { t = parseXml(buf.toString('utf8')); } catch (e) { throw new Error('No se pudo leer el XML: ' + e.message); }
  if (t.tag !== 'Project' || !hijo(t, 'CentralProblem')) {
    throw new Error('No parece el XML de resumen de proyecto de la MGA (ProjectSummary): falta el problema central.');
  }
  const cp = hijo(t, 'CentralProblem');

  // Árbol: causas/efectos directos y sus indirectos (ParentCauseId / ParentEffectId)
  const rama = (lista, item, padre, tipo) => {
    const xs = hijos(hijo(cp, lista), item);
    const directos = xs.filter((x) => !texto(x, padre) && !/indirect/i.test(texto(x, tipo + '/Description')));
    const out = directos.map((d) => ({ id: texto(d, 'Id'), t: texto(d, 'Description'), ind: [] }));
    const porId = Object.fromEntries(out.map((o) => [o.id, o]));
    const huerfanos = [];
    xs.filter((x) => !directos.includes(x)).forEach((x) => {
      const p = porId[texto(x, padre)];
      if (p) p.ind.push(texto(x, 'Description')); else huerfanos.push(texto(x, 'Description'));
    });
    if (huerfanos.length) out.push({ t: '', ind: huerfanos });
    return out.map(({ t: tt, ind }) => ({ t: tt, ind: ind.filter(Boolean) }));
  };
  const arbol = {
    problema: texto(cp, 'CentralProblem'),
    descripcion: [texto(cp, 'Situation'), texto(cp, 'Magnitude') && 'Magnitud: ' + texto(cp, 'Magnitude')].filter(Boolean).join('\n\n'),
    causas: rama('Causes', 'Cause', 'ParentCauseId', 'CauseType'),
    efectos: rama('Effects', 'Effect', 'ParentEffectId', 'EffectType'),
  };

  // Productos y costo de la alternativa seleccionada (cadena de valor)
  // Objetivos específicos (cuelgan de las causas directas) para ubicar cada producto
  const objetivos = {};
  hijos(hijo(cp, 'Causes'), 'Cause').forEach((c) => { const so = hijo(c, 'SpecificObjective'); if (so) objetivos[texto(so, 'Id')] = texto(so, 'SpecificObjective'); });
  const alts = hijos(hijo(t, 'Alternatives'), 'Alternative');
  const alt = alts.find((a) => texto(a, 'IsSelected') === '1') || alts[0];
  const productos = hijos(hijo(alt, 'Products'), 'Product').map((p) => {
    const acts = hijos(hijo(p, 'Activities'), 'Activity').map((a) => {
      const per = {};
      hijos(hijo(a, 'Inputs'), 'Input').forEach((i) => { const k = texto(i, 'Period'); if (k !== '') per[k] = (per[k] || 0) + CORE.num(texto(i, 'WeightValue')); });
      return { nombre: texto(a, 'Name') || texto(a, 'Description') || 'Actividad ' + texto(a, 'Id'), etapa: texto(a, 'Stage/Description'),
        costo: CORE.num(texto(a, 'Cost')), periodos: Object.keys(per).sort((x, y) => x - y).map((k) => ({ periodo: +k, valor: per[k] })) };
    });
    const costo = acts.reduce((s, a) => s + a.costo, 0);
    return { nombre: texto(p, 'ProductName'), unidad: texto(p, 'MeasureType/Description'), meta: CORE.num(texto(p, 'Amount')),
      objetivoEspecifico: objetivos[texto(p, 'SpecificObjectiveId')] || '',
      codigoCatalogo: texto(p, 'ProductCatalog/codigo') || texto(p, 'ProductCatalog/Code'),
      indicador: texto(p, 'AutoIndicatorName'), costo, actividades: acts };
  });
  const costoTotal = productos.reduce((s, p) => s + p.costo, 0) || null;

  const pob = (n, fuente) => { const v = texto(t, n); return v ? Number(v).toLocaleString('es-CO') + ' ' + (texto(t, n + 'PopulationType/Description') || 'personas').toLowerCase() + (texto(t, fuente) ? ' (fuente: ' + texto(t, fuente).replace(/\.$/, '') + ')' : '') : ''; };
  const datos = {
    nombre: texto(t, 'Name').replace(/\s+/g, ' '),
    bpin: texto(t, 'BPIN').replace(/\D/g, ''),
    sector: texto(t, 'Sector/Description'),
    objetivo: texto(t, 'GeneralObjective/GeneralObjective'),
    pobAfectada: pob('AffectedPeople', 'AffectedPeopleSource'),
    pobObjetivo: pob('ObjectivePeople', 'ObjectivePeopleSource'),
    territorio: TERR(texto(t, 'Localizations/Localization/SpecificLocalization')),
    costoTotal,
  };
  const info = {
    entidad: texto(t, 'Entity/Name'), entidadDane: texto(t, 'Entity/Code'), programa: texto(t, 'Program'),
    fase: texto(t, 'Phase/Name'), vigenciaInicial: texto(t, 'PeriodZero'),
    // hay dos <Status>: el código (101) y el objeto con DisplayName
    estadoMga: texto(hijos(t, 'Status').find((s) => s.children.length), 'DisplayName'),
    alternativa: texto(alt, 'Name'),
  };
  return { datos, arbol, productos, info };
}
