// Genera archivos Excel FICTICIOS con la misma estructura de columnas del
// "Anexo 1 – Matriz de seguimiento del PDM" y del reporte PIIP
// "Proyecto seguimiento actividades acumulado", para el municipio demo.
// Ninguna cifra corresponde a un municipio real.
//
// Uso: npm run demo-files   → escribe en demo/
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const XLSX = require('xlsx');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DEMO_DANE = '00000';

// Generador pseudoaleatorio determinístico (mismos archivos en cada ejecución)
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

const LINEAS = ['Bienestar social (demo)', 'Desarrollo económico (demo)', 'Territorio y ambiente (demo)', 'Buen gobierno (demo)'];
const SECTORES = [['Educación', '22'], ['Salud', '19'], ['Agricultura', '17'], ['Vivienda', '40'], ['Ambiente', '32'], ['Gobierno territorial', '45']];
const ODS = { 1: 'Fin de la pobreza', 3: 'Salud y bienestar', 4: 'Educación de calidad', 6: 'Agua limpia y saneamiento', 8: 'Trabajo decente y crecimiento económico', 11: 'Ciudades y comunidades sostenibles', 13: 'Acción por el clima', 16: 'Paz, justicia e instituciones sólidas' };
const BPINS = Array.from({ length: 8 }, (_, i) => '20269999000' + String(i + 1).padStart(2, '0'));

export function anexoDemo() {
  const r = rng(42);
  const head = ['Cód. línea', 'Línea estratégica', 'Sector', 'Cód. programa', 'Programa', 'Cód. producto', 'Meta de producto', 'Indicador', 'Responsable',
    'Proyectos BPPIM', 'Línea base', 'Meta cuatrienio', 'Prog. 2024', 'Inversión 2024', 'Prog. 2025', 'Inversión 2025', 'Prog. 2026',
    'Inversión programada 2026', 'Meta acumulada 2026', 'Compromisos 2026', 'Obligaciones 2026', 'Pagos 2026', 'Prog. 2027',
    'Presupuesto definitivo 2026', 'Territorio', 'Observaciones', 'ODS', 'Meta ODS'];
  const rows = [head];
  const odsKeys = Object.keys(ODS);
  for (let i = 0; i < 24; i++) {
    const l = (i % 4) + 1, [sec, cs] = SECTORES[i % SECTORES.length];
    const p = [0.5, 1, 1, 1].map(() => Math.round(r() * 3));
    const inv = p.map((x) => (x ? Math.round(20 + r() * 380) * 1e6 : 0));
    const acum = p[2] ? Math.round(p[2] * r() * 10) / 10 : 0;
    const comp = Math.round(inv[2] * r());
    rows.push([String(l), LINEAS[l - 1], sec, cs + '0' + (i % 3 + 1), 'Programa demo ' + (i + 1), cs + '0' + String(1000 + i), 'Meta demo ' + (i + 1) + ': unidades atendidas',
      'Unidades atendidas (demo)', 'Secretaría demo ' + ((i % 3) + 1), BPINS[i % BPINS.length], Math.round(r() * 10), p.reduce((a, b) => a + b, 0),
      p[0], inv[0], p[1], inv[1], p[2], inv[2], acum, comp, Math.round(comp * 0.6), Math.round(comp * 0.4), p[3], inv[2], i % 2 ? 'Urbano' : 'Rural', '',
      odsKeys[i % odsKeys.length], odsKeys[i % odsKeys.length] + '.1']);
  }
  const instr = [['Anexo 1 – Matriz de seguimiento del Plan de Desarrollo Municipal — MUNICIPIO DEMO (datos ficticios)'], ['Fecha de corte: 31 de octubre de 2026.'], ['Archivo de demostración generado automáticamente.']];
  const odsSheet = [['Resumen por ODS'], ['ODS', 'Objetivo'], ...Object.entries(ODS).map(([k, v]) => [k, v])];
  const proy = [['Cód. BPPIM', 'Proyecto', 'Estado', 'Año', 'Línea', 'Sector', 'Responsable', 'Presupuesto definitivo', 'Compromisos', 'Pagos', 'Territorio', 'ODS al que aporta'],
    ...BPINS.map((b, i) => [b, 'Proyecto demo ' + (i + 1), 'En ejecución', '2026', String((i % 4) + 1), SECTORES[i % 6][0], 'Secretaría demo', 100e6 * (i + 1), 60e6 * (i + 1), 30e6 * (i + 1), 'Municipal', ''])];
  const fuentes = [['Grupo', 'Cód. fuente', 'Fuente de financiación', 'Presupuesto inicial', 'Presupuesto definitivo', 'Compromisos', 'Obligaciones', 'Pagos', 'Observación'],
    ['Propios', 'F01', 'Recursos propios (demo)', 500e6, 520e6, 300e6, 200e6, 150e6, ''], ['SGP', 'F02', 'SGP demo', 900e6, 950e6, 700e6, 500e6, 400e6, '']];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(instr), 'Instrucciones');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(odsSheet), 'Resumen por ODS');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Matriz indicadores');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(proy), 'Proyectos');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(fuentes), 'Fuentes');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

export function piipDemo(mes) {
  const r = rng(7);
  const head = ['ProyectoId', 'ProductoId', 'ActividadId', 'BPIN', 'NombreProyecto', 'Sector', 'CodigoEntidad', 'Vigencia', 'Periodo', 'FechaCorte',
    'CodigoProducto', 'Producto', 'CodigoIndicador', 'Indicador', 'Acumula', 'MetaVigencia', 'AvanceEjecutado', 'NombreEntregableActividad',
    'CostoVigente', 'ObligadoVigente', 'ObligadoReserva'];
  const rows = [head];
  const factor = mes / 12;
  BPINS.forEach((b, i) => {
    for (let a = 1; a <= 3; a++) {
      const costo = Math.round(30 + r() * 200) * 1e6;
      const meta = Math.round(1 + r() * 9);
      rows.push([String(9000 + i), String(9100 + i), String(9000 + i * 10 + a), b, 'Proyecto demo ' + (i + 1), SECTORES[i % 6][0], DEMO_DANE, 2026, mes,
        '2026-' + String(mes).padStart(2, '0') + '-28', '0' + (1000 + i), 'Producto demo ' + (i + 1), 'IND' + i, 'Unidades entregadas (demo)', 'Sí', meta,
        Math.round(meta * factor * r() * 10) / 10, 'Actividad demo ' + a, costo, Math.round(costo * factor * (0.5 + r() * 0.5)), 0]);
    }
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Reporte');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

// XML FICTICIO con la estructura del "ProjectSummary" de la MGA Web (solo las partes que se leen).
export function mgaDemoXml({ bpin = '202699990009', dane = DEMO_DANE } = {}) {
  const causa = (id, d, tipo, padre) => `<Cause><Id>${id}</Id><Description>${d}</Description>${padre ? `<ParentCauseId>${padre}</ParentCauseId>` : ''}<CauseType><Description>${tipo}</Description></CauseType></Cause>`;
  const efecto = (id, d, tipo, padre) => `<Effect><Id>${id}</Id><Description>${d}</Description>${padre ? `<ParentEffectId>${padre}</ParentEffectId>` : ''}<EffectType><Description>${tipo}</Description></EffectType></Effect>`;
  const prod = (n, u, meta, costos, cod) => `<Product><ProductName>${n}</ProductName><Amount>${meta}</Amount><AutoIndicatorName>${n} (indicador demo)</AutoIndicatorName><Activities>${costos.map((c, i) => `<Activity><Id>${i}</Id><Name>${n}: actividad ${i + 1} (demo)</Name><Cost>${c}.00</Cost><Stage><Description>Inversión</Description></Stage><Inputs><Input><Period>1</Period><WeightValue>${c}.00</WeightValue></Input></Inputs></Activity>`).join('')}</Activities><MeasureType><Description>${u}</Description></MeasureType><ProductCatalog><codigo>${cod}</codigo></ProductCatalog></Product>`;
  return Buffer.from(`﻿<?xml version="1.0" encoding="utf-8"?><Project><Id>1</Id><Name>Mejoramiento de la movilidad rural en el Municipio Demo (ficticio)</Name>
<SectorId>24</SectorId><AffectedPeople>12000</AffectedPeople><AffectedPeopleSource>Datos demo</AffectedPeopleSource><ObjectivePeople>3000</ObjectivePeople><ObjectivePeopleSource>Datos demo</ObjectivePeopleSource>
<BPIN>${bpin}</BPIN><Status>101</Status><PeriodZero>2026</PeriodZero><Formulator>itcert:#00000000</Formulator><CreatedBy>itcert:#00000000</CreatedBy>
<Program>2402 - Infraestructura red vial regional (demo)</Program><Sector><Id>24</Id><Description>Transporte</Description></Sector><Phase><Id>3</Id><Name>Factibilidad</Name></Phase>
<Entity><Id>1</Id><Name>MUNICIPIO DEMO</Name><Code>${dane}</Code></Entity><Status><Id>101</Id><DisplayName>Viable</DisplayName></Status>
<AffectedPeoplePopulationType><Description>Personas</Description></AffectedPeoplePopulationType><ObjectivePeoplePopulationType><Description>Personas</Description></ObjectivePeoplePopulationType>
<Localizations><Localization><SpecificLocalization>Rural</SpecificLocalization></Localization></Localizations>
<CentralProblem><CentralProblem>Deficientes condiciones de transitabilidad en las vías terciarias (demo)</CentralProblem><Situation>Situación ficticia &amp; de ejemplo.</Situation><Magnitude>20 km en mal estado (demo)</Magnitude>
<Causes>${causa(1, 'Falta de mantenimiento periódico', 'Direct Cause')}${causa(2, 'Drenajes insuficientes', 'Direct Cause')}${causa(3, 'Recursos limitados para maquinaria', 'Indirect Cause', 1)}</Causes>
<Effects>${efecto(4, 'Mayores tiempos de viaje', 'Direct Effect')}${efecto(5, 'Pérdida de cosechas', 'Indirect Effect', 4)}</Effects></CentralProblem>
<GeneralObjective><GeneralObjective>Mejorar la transitabilidad de las vías terciarias del municipio demo</GeneralObjective></GeneralObjective>
<Alternatives><Alternative><Name>Alternativa demo</Name><IsSelected>1</IsSelected><Products>${prod('Vía terciaria mejorada', 'Kilómetros', 20, [150000000, 50000000], '2402114')}${prod('Obras de drenaje construidas', 'Número de obras', 8, [40000000], '2402041')}</Products></Alternative></Alternatives></Project>`);
}

// Reporte FICTICIO de ejecución presupuestal por elemento PEP con las columnas de la transacción SAP Z080.
// factor = fracción ejecutada al corte (para simular meses distintos).
export function sapDemo({ bpin = '202699990009', factor = 0.5 } = {}) {
  const head = ['C.Gestor', 'Nombre C.Gestor', 'Fondo', 'Nombre Fondo', 'Proyecto', 'Desc. Proyecto', 'Programa', 'Desc. PEP', 'Presup. Definitivo', 'RPC Ejecutado', 'Total Pagos', 'Total Oblig.', 'Cod.BPIN DNP', 'Meta Producto', 'Desc. MP'];
  const fila = (fondo, nf, pep, desc, def, mp) => ['9999', 'SECRETARÍA DEMO', fondo, nf, 'PD-0001', 'Proyecto demo', pep, desc, def, Math.round(def * factor), Math.round(def * factor * 0.6), Math.round(def * factor * 0.8), bpin, mp, mp === 'MP-DEMO-1' ? 'MEJORAR 20 KM DE VÍAS TERCIARIAS (DEMO)' : 'CONSTRUIR 8 OBRAS DE DRENAJE (DEMO)'];
  const rows = [head,
    fila('F-01', 'RECURSOS PROPIOS DEMO', 'PD-0001/1/1/01/01', 'Mejoramiento de vía (demo)', 120000000, 'MP-DEMO-1'),
    fila('F-02', 'SGP DEMO', 'PD-0001/1/1/01/01', 'Mejoramiento de vía (demo)', 30000000, 'MP-DEMO-1'),
    fila('F-01', 'RECURSOS PROPIOS DEMO', 'PD-0001/1/2/01/01', 'Obras de drenaje (demo)', 40000000, 'MP-DEMO-2'),
    ['', '', '', '', '', '', '', '', 190000000, '', '', '', '', '', ''],   // fila de totales sin PEP: se ignora
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Resumen demo'], ['x']]), 'Hoja3');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

// Cruce FICTICIO de ejecución presupuestal por producto vs. SPI, con las columnas del formato del municipio
export function cruceProductoDemo({ bpin = '202699990009', factor = 0.5 } = {}) {
  const head = ['BPIN', 'Proyecto', 'Sector', 'Cód. producto', 'Producto', 'Fuentes', 'Ppto definitivo', 'Compromisos', 'Obligaciones ppto', 'Pagos', 'Valor vigente SPI', 'Obligado SPI',
    'Dif. valor (Ppto−SPI)', 'Dif. obligado (Ppto−SPI)', 'Meta vigencia', 'Avance físico', '% avance físico', '% ejec. financiera SPI', '% ejec. financiera ppto', 'Estado del cruce', 'Observaciones'];
  const fila = (cod, prod, fuentes, def, meta, av) => [bpin, 'Proyecto demo', 'Transporte', cod, prod, fuentes, def, Math.round(def * factor * 1.2), Math.round(def * factor), Math.round(def * factor * 0.7),
    def, Math.round(def * factor), 0, 0, meta, av, av / meta, factor, factor, 'Cruza', ''];
  const rows = [head,
    fila('2402114', 'Vía terciaria mejorada', 'RECURSOS PROPIOS, SGP LIBRE INVERSION', 180000000, 20, 8),
    fila('2402041', 'Obras de drenaje construidas', 'RECURSOS PROPIOS', 40000000, 8, 3),
    ['209900000001', 'Otro proyecto', 'X', '9999999', 'Otro', 'X', 1000, 0, 0, 0, 1000, 0, 0, 0, 1, 0, 0, 0, 0, 'Cruza', ''],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Cruce demo (ficticio)'], [], ['Concepto', 'Presupuesto', 'SPI']]), 'Resumen');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Cruce_Producto');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

// Presupuesto detallado FICTICIO con la estructura del formato FO-M1-P1-24 (una fila por actividad × fuente)
export function presupuestoDetalladoDemo({ bpin = '202699990009', vigencia = 2026, valor1 = 100000000 } = {}) {
  const P = 'Vía terciaria mejorada', D = 'Obras de drenaje construidas';
  const rows = [
    ['PRESUPUESTO DETALLADO DEL PROYECTO DE INVERSIÓN (DEMO)', '', '', '', '', '', '', '', '', '', '', 'Código: FO-M1-P1-24'],
    ['Versión: 02'], [], [], [],
    ['NOMBRE DEL PROYECTO:', 'Mejoramiento de la movilidad rural en el Municipio Demo (ficticio)'],
    ['ENTIDAD / DEPENDENCIA', 'Secretaría demo'],
    ['VIGENCIA', vigencia, '', 'CÓDIGO PI:', 'PD-0001', '', '', 'ID MGA O CÓDIGO BPIN:', bpin],
    [],
    ['CADENA DE VALOR PROYECTO', '', '', '', '', 'CCPT-CLASIFICACION CENTRAL PRODUCTO - DANE (CUENTA GASTO)', '', 'PRESUPUESTO', '', '', '', 'RECURSOS POR GESTIONAR / ASIGNAR', 'VALOR TOTAL DEL PROYECTO'],
    ['OBJETIVOS ESPECÍFICOS', 'PRODUCTO MGA', 'ENTREGABLE EN MGA', 'ACTIVIDAD DEL PROYECTO', 'FUENTE DE FINANCIACIÓN', 'CÓDIGO ', 'NOMBRE CUENTA', 'UNIDAD DE MEDIDA', 'CANTIDAD', 'VALOR DE LA ACTIVIDAD APROPIADOS (DEPTO O PROPIOS)', 'VALOR DE LA ACTIVIDAD (APLICA PARA RECURSOS NACIÓN)', '', ''],
    ['Mejorar vías (demo)', P, '', P + ': actividad 1 (demo)', '1.2.1.0.00 Ingresos corrientes de libre destinación', '2.3.2.02.02.005', 'Servicios de construcción', 'Kilómetros', 20, valor1, '', 10000000, 190000000],
    ['', '', '', '', '1.2.3.1.06.01 Impuesto de Registro 20%', '', '', '', '', 80000000, '', '', ''],
    ['', '', '', P + ': actividad 2 (demo)', '1.2.1.0.00 Ingresos corrientes de libre destinación', '2.3.2.02.02.008', 'Servicios prestados a las empresas', 'Número', 2, 50000000, '', '', 50000000],
    ['', D, '', D + ': actividad 1 (demo)', '1.2.3.2.29.05.01 Destinación preferente', '2.3.2.02.02.005', 'Servicios de construcción', 'Número', 8, 40000000, '', '', 40000000],
    ['', '', '', 'Actividad que no está en la MGA (demo)', '1.2.1.0.00 Ingresos corrientes de libre destinación', '2.3.2.02.02.009', 'Servicios para la comunidad', 'Número', 1, 5000000, '', '', 5000000],
    ['', '', '', 'Diseñar distintivos (demo)', 'Por asignar', '2.3.2.02.02.008', 'Servicios prestados a las empresas', 'Número', 1, '', '', 30000000, 30000000],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Ppto General ' + vigencia);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { writeFileSync } = await import('node:fs');
  const dir = resolve(ROOT, 'demo');
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, 'DEMO_Anexo1_Matriz_seguimiento_PDM.xlsx'), anexoDemo());
  writeFileSync(resolve(dir, 'DEMO_PIIP_seguimiento_actividades_2026-09.xlsx'), piipDemo(9));
  writeFileSync(resolve(dir, 'DEMO_PIIP_seguimiento_actividades_2026-10.xlsx'), piipDemo(10));
  writeFileSync(resolve(dir, 'DEMO_MGA_ProjectSummary.xml'), mgaDemoXml());
  console.log('Archivos ficticios escritos en demo/');
}
