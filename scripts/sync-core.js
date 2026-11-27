// Copia SIN MODIFICAR el bloque /*CORE-START*/ ... /*CORE-END*/ del prototipo
// a src/core/core.cjs, para que el servidor use exactamente las mismas reglas
// de lectura ya probadas (parseAnexo, metaCalc, resumenLineas, resumenODS,
// readPiip, piipByBpin, parseEjecucion, ...).
//
// Uso: npm run sync-core [ruta/al/banco-proyectos.html]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = resolve(process.argv[2] || resolve(root, 'prototype/banco-proyectos.html'));
const html = readFileSync(src, 'utf8');
const a = html.indexOf('/*CORE-START*/');
const b = html.indexOf('/*CORE-END*/');
if (a < 0 || b < a) {
  console.error('No se encontró el bloque /*CORE-START*/ ... /*CORE-END*/ en ' + src);
  process.exit(1);
}
const block = html.slice(a, b + '/*CORE-END*/'.length);
const sha = createHash('sha256').update(block).digest('hex');
const out =
  '// ARCHIVO GENERADO por scripts/sync-core.js — no editar a mano.\n' +
  '// Origen: prototype/banco-proyectos.html (bloque CORE), sha256 ' + sha + '\n' +
  "'use strict';\n" +
  block + '\n' +
  'module.exports = CORE;\n' +
  'module.exports.CORE_SHA256 = ' + JSON.stringify(sha) + ';\n';
mkdirSync(resolve(root, 'src/core'), { recursive: true });
writeFileSync(resolve(root, 'src/core/core.cjs'), out);
console.log('src/core/core.cjs actualizado (' + block.length + ' caracteres, sha256 ' + sha.slice(0, 12) + '…)');
