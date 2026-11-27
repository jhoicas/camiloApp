// Carga los archivos FICTICIOS del municipio demo en un servidor ya en marcha,
// usando la API real (login → consentimiento → importar → confirmar).
// Uso: npm start   (en otra terminal)   y luego   npm run cargar-demo
import { anexoDemo, piipDemo } from './demo-files.js';
import { DEMO_PASSWORD } from './seed-demo.js';

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const email = 'planeacion@demo.test';

const login = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: DEMO_PASSWORD }) });
if (!login.ok) { console.error('No se pudo ingresar:', await login.text()); process.exit(1); }
const cookie = login.headers.get('set-cookie').split(';')[0];
const yo = await (await fetch(BASE + '/api/yo', { headers: { cookie } })).json();
const h = { cookie, 'x-csrf': yo.csrf };
await fetch(BASE + '/api/consentimiento', { method: 'POST', headers: h });

async function subir(tipo, nombre, buf) {
  const fd = new FormData();
  fd.append('archivo', new Blob([buf]), nombre);
  const r = await fetch(BASE + '/api/imports/' + tipo, { method: 'POST', headers: h, body: fd });
  const j = await r.json();
  if (!r.ok) throw new Error(nombre + ': ' + j.error);
  const c = await fetch(BASE + '/api/imports/' + j.id + '/confirmar', { method: 'POST', headers: h });
  if (!c.ok) throw new Error(nombre + ': ' + (await c.json()).error);
  console.log('✔', nombre, JSON.stringify(j.resumen));
}

await subir('anexo', 'DEMO_Anexo1_Matriz_seguimiento_PDM.xlsx', anexoDemo());
await subir('piip', 'DEMO_PIIP_seguimiento_actividades_2026-09.xlsx', piipDemo(9));
await subir('piip', 'DEMO_PIIP_seguimiento_actividades_2026-10.xlsx', piipDemo(10));
console.log('Listo. Ingrese a ' + BASE + ' con un usuario demo (ver scripts/seed-demo.js).');
