// Fichas desde el reporte PIIP "Proyecto seguimiento actividades acumulado" (Excel o CSV):
// proyecto → producto (código de catálogo MGA) → actividad, con el costo vigente y lo obligado de cada actividad.
// También repara el BPIN cuando el CSV se abrió en Excel y quedó en notación científica (2.02476E+12).
import { createRequire } from 'node:module';
import { emparejar } from './presupuesto.js';
const CORE = createRequire(import.meta.url)('./core/core.cjs');

const nk = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const str = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
export const bpinDanado = (b) => /e\+?\d/i.test(String(b)) || !/^\d{8,15}$/.test(String(b).replace(/\D/g, '') || 'x');

export function leerFichasPiip(rows) {
  const h = (rows[0] || []).map(nk);
  const col = (k) => h.indexOf(k);
  const C = { pid: col('proyectoid'), prod: col('productoid'), act: col('actividadid'), bpin: col('bpin'), nombre: col('nombreproyecto'), sector: col('sector'),
    objetivo: col('objetivoespecifico'), codProd: col('codigoproducto'), producto: col('producto'), indicador: col('indicador'), ump: col('ump'),
    meta: col('metavigencia'), etapa: col('etapa'), actividad: col('nombreentregableactividad'), vigente: col('costovigente'), obligado: col('obligadovigente'),
    vigencia: col('vigencia'), periodo: col('periodo') };
  if (C.pid < 0 || C.act < 0 || C.codProd < 0) return null;
  const P = {};
  for (const r of rows.slice(1)) {
    if (!r || !r.some((v) => str(v))) continue;
    const pid = str(r[C.pid]); if (!pid) continue;
    const p = P[pid] || (P[pid] = { proyectoId: pid, bpin: str(r[C.bpin]), nombre: str(r[C.nombre]), sector: str(r[C.sector]), productos: {} });
    const prid = str(r[C.prod]);
    const pr = p.productos[prid] || (p.productos[prid] = { codigoCatalogo: str(r[C.codProd]).replace(/\D/g, ''), nombre: str(r[C.producto]), indicador: str(r[C.indicador]),
      unidad: str(r[C.ump]), meta: CORE.num(r[C.meta]), objetivoEspecifico: str(r[C.objetivo]), actividades: {} });
    const aid = str(r[C.act]);
    pr.actividades[aid] = { piipId: aid, nombre: str(r[C.actividad]) || 'Actividad ' + aid, etapa: str(r[C.etapa]),
      vigente: CORE.num(r[C.vigente]), obligado: CORE.num(r[C.obligado]) };
  }
  return Object.values(P).map((p) => ({ ...p, productos: Object.values(p.productos).map((x) => ({ ...x, actividades: Object.values(x.actividades) })) }));
}

// Repara BPIN dañados: con el catálogo PIIP ya guardado (ProyectoId → BPIN) o por el nombre del proyecto en el banco
export function repararBpin(db, tenantId, fichas, cat) {
  const prev = db.prepare('SELECT data_json FROM piip_catalogo WHERE tenant_id = ?').get(tenantId);
  const mapa = {};
  if (prev) Object.entries(JSON.parse(prev.data_json).proyectos || {}).forEach(([pid, x]) => { if (!bpinDanado(x.b)) mapa[pid] = x.b; });
  const banco = db.prepare("SELECT id, nombre, bpin FROM proyectos WHERE tenant_id = ? AND bpin <> ''").all(tenantId);
  let reparados = 0; const sinReparar = [];
  for (const f of fichas) {
    if (!bpinDanado(f.bpin)) { f.bpin = f.bpin.replace(/\D/g, ''); continue; }
    let b = mapa[f.proyectoId];
    if (!b) { const m = emparejar(banco, f.nombre).actividad; if (m) b = m.bpin; }
    if (b) { f.bpin = b; reparados++; if (cat && cat.proyectos[f.proyectoId]) cat.proyectos[f.proyectoId].b = b; }
    else { f.bpin = ''; sinReparar.push(f.nombre); }
  }
  return { reparados, sinReparar };
}

// Crea las fichas que no existen y completa las existentes (sin borrar nada): productos por código de catálogo, actividades por nombre
export function crearOCompletarFichas(db, tenantId, fichas, userId) {
  const out = { creadas: 0, completadas: 0, productosNuevos: 0, actividadesNuevas: 0, actividadesActualizadas: 0 };
  for (const f of fichas) {
    if (!f.bpin) continue;
    let p = db.prepare('SELECT id FROM proyectos WHERE tenant_id = ? AND bpin = ?').get(tenantId, f.bpin);
    if (!p) {
      const r = db.prepare("INSERT INTO proyectos (tenant_id, bpin, nombre, sector, origen, creado_por, actualizado_por) VALUES (?,?,?,?, 'PIIP', ?, ?)")
        .run(tenantId, f.bpin, f.nombre.slice(0, 300) || 'Proyecto BPIN ' + f.bpin, f.sector.slice(0, 120), userId, userId);
      p = { id: Number(r.lastInsertRowid) }; out.creadas++;
    } else out.completadas++;
    const prods = db.prepare('SELECT * FROM proyecto_productos WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, p.id);
    f.productos.forEach((x, i) => {
      let pr = prods.find((y) => x.codigoCatalogo && y.codigo_catalogo === x.codigoCatalogo) || emparejar(prods, x.nombre).actividad;
      if (!pr) {
        const r = db.prepare('INSERT INTO proyecto_productos (tenant_id, proyecto_id, orden, nombre, unidad, meta, indicador, objetivo_especifico, codigo_catalogo) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(tenantId, p.id, prods.length + i, x.nombre.slice(0, 400), x.unidad, x.meta, x.indicador, x.objetivoEspecifico.slice(0, 600), x.codigoCatalogo);
        pr = { id: Number(r.lastInsertRowid) }; out.productosNuevos++;
      } else if (!pr.codigo_catalogo && x.codigoCatalogo) db.prepare('UPDATE proyecto_productos SET codigo_catalogo = ? WHERE id = ?').run(x.codigoCatalogo, pr.id);
      const acts = db.prepare('SELECT * FROM proyecto_actividades WHERE tenant_id = ? AND proyecto_id = ?').all(tenantId, p.id);
      x.actividades.forEach((a, j) => {
        let ac = acts.find((y) => y.piip_id === a.piipId) || emparejar(acts.filter((y) => y.producto_id === pr.id), a.nombre).actividad;
        if (!ac) {
          db.prepare('INSERT INTO proyecto_actividades (tenant_id, proyecto_id, producto_id, orden, nombre, etapa, costo, piip_id, piip_vigente, piip_obligado, en_mga) VALUES (?,?,?,?,?,?,?,?,?,?,1)')
            .run(tenantId, p.id, pr.id, acts.length + j, a.nombre.slice(0, 400), a.etapa, a.vigente, a.piipId, a.vigente, a.obligado);
          out.actividadesNuevas++;
        } else {
          db.prepare('UPDATE proyecto_actividades SET piip_id = ?, piip_vigente = ?, piip_obligado = ? WHERE id = ?').run(a.piipId, a.vigente, a.obligado, ac.id);
          out.actividadesActualizadas++;
        }
      });
    });
  }
  return out;
}
