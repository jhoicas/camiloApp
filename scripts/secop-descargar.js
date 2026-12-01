#!/usr/bin/env node
// Descarga contratos de SECOP II (datos abiertos, datos.gov.co) a carpetas en el PC.
//
// Uso:
//   node scripts/secop-descargar.js --departamento "Valle del Cauca" --desde 2023
//   node scripts/secop-descargar.js --departamento "Valle del Cauca" --desde 2024 --hasta 2025 --tipo "Prestación de servicios"
//
// Opciones:
//   --departamento  nombre como aparece en SECOP (obligatorio)
//   --desde, --hasta  años de firma del contrato (por defecto: año actual)
//   --tipo          solo un tipo de contrato (por defecto: todos)
//   --carpeta       carpeta destino (por defecto: ./SECOP)
//   --dataset       id del conjunto en datos.gov.co (por defecto jbjy-vk9h, SECOP II - Contratos Electrónicos)
//   --base          URL base (por defecto https://www.datos.gov.co)
//
// Resultado: <carpeta>/<departamento>/<año>/<tipo de contrato>.csv
// Variable opcional SOCRATA_TOKEN: token gratuito de datos.gov.co para descargar más rápido.
// Sin dependencias: requiere Node 18 o superior.

import { mkdir, writeFile, appendFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

const PAGINA = 50000;

function opciones(argv) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) o[argv[i].slice(2)] = argv[i + 1], i++;
  }
  const actual = new Date().getFullYear();
  return {
    departamento: o.departamento,
    desde: Number(o.desde || actual),
    hasta: Number(o.hasta || o.desde || actual),
    tipo: o.tipo || null,
    carpeta: o.carpeta || 'SECOP',
    dataset: o.dataset || 'jbjy-vk9h',
    base: (o.base || 'https://www.datos.gov.co').replace(/\/$/, ''),
  };
}

// Cuenta registros de un CSV respetando saltos de línea dentro de comillas (las descripciones los traen).
function contarFilas(csv) {
  let n = 0, enComillas = false, hayDato = false;
  for (const c of csv) {
    if (c === '"') enComillas = !enComillas;
    if (c === '\n' && !enComillas) { if (hayDato) n++; hayDato = false; } else if (c !== '\r') hayDato = true;
  }
  return n + (hayDato ? 1 : 0);
}

const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const limpio = (s) => String(s || 'Sin tipo').replace(/[\\/:*?"<>|]/g, '-').trim().slice(0, 80);

async function pedir(o, ext, params) {
  const url = `${o.base}/resource/${o.dataset}.${ext}?` + new URLSearchParams(params);
  const headers = process.env.SOCRATA_TOKEN ? { 'X-App-Token': process.env.SOCRATA_TOKEN } : {};
  for (let intento = 1; ; intento++) {
    const r = await fetch(url, { headers });
    if (r.ok) return ext === 'json' ? r.json() : r.text();
    const cuerpo = await r.text();
    if (r.status >= 500 && intento < 4) { await new Promise((ok) => setTimeout(ok, 3000 * intento)); continue; }
    throw new Error(`SECOP respondió ${r.status}: ${cuerpo.slice(0, 300)}`);
  }
}

export async function descargar(o, log = console.log) {
  if (!o.departamento) throw new Error('Falta --departamento, por ejemplo --departamento "Valle del Cauca"');
  const resumen = [];
  for (let anio = o.desde; anio <= o.hasta; anio++) {
    const donde = [
      `departamento = ${lit(o.departamento)}`,
      `fecha_de_firma >= '${anio}-01-01T00:00:00'`,
      `fecha_de_firma < '${anio + 1}-01-01T00:00:00'`,
    ];
    let tipos = o.tipo ? [{ tipo_de_contrato: o.tipo }] : await pedir(o, 'json', {
      $select: 'tipo_de_contrato, count(*) AS n', $where: donde.join(' AND '), $group: 'tipo_de_contrato',
    });
    const dir = join(o.carpeta, limpio(o.departamento), String(anio));
    await mkdir(dir, { recursive: true });
    for (const t of tipos) {
      const w = [...donde, t.tipo_de_contrato == null ? 'tipo_de_contrato IS NULL' : `tipo_de_contrato = ${lit(t.tipo_de_contrato)}`];
      const archivo = join(dir, limpio(t.tipo_de_contrato) + '.csv');
      await rm(archivo, { force: true });
      let filas = 0;
      for (let offset = 0; ; offset += PAGINA) {
        const csv = await pedir(o, 'csv', { $where: w.join(' AND '), $order: ':id', $limit: PAGINA, $offset: offset });
        const fin = csv.indexOf('\n');
        const cuerpo = offset === 0 ? csv : (fin < 0 ? '' : csv.slice(fin + 1));
        const n = Math.max(0, contarFilas(csv) - 1);
        if (n === 0 && offset > 0) break;
        await (offset === 0 ? writeFile : appendFile)(archivo, cuerpo.endsWith('\n') || !cuerpo ? cuerpo : cuerpo + '\n');
        filas += n;
        if (n < PAGINA) break;
      }
      log(`${anio} · ${t.tipo_de_contrato ?? 'Sin tipo'}: ${filas} contratos → ${archivo}`);
      resumen.push({ anio, tipo: t.tipo_de_contrato, filas, archivo });
    }
  }
  return resumen;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('secop-descargar.js')) {
  descargar(opciones(process.argv.slice(2))).catch((e) => { console.error('Error:', e.message); process.exit(1); });
}
