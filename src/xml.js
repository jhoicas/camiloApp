// Lector XML mínimo y seguro (sin DTD ni entidades externas) → árbol {tag, attrs, text, children}.
// Es el mismo formato de árbol que usa parseProyectosXml() del prototipo.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const des = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENT[e.toLowerCase()];
});

export function parseXml(texto, { maxNodos = 200000 } = {}) {
  const s = String(texto).replace(/^﻿/, '');
  if (/<!DOCTYPE|<!ENTITY/i.test(s)) throw new Error('El XML trae declaraciones DOCTYPE/ENTITY, que no se admiten por seguridad.');
  const raiz = { tag: '#doc', attrs: {}, text: '', children: [] };
  const pila = [raiz];
  const re = /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<(\/?)([A-Za-z_][\w.:-]*)((?:\s+[\w.:-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m, n = 0;
  while ((m = re.exec(s))) {
    const top = pila[pila.length - 1];
    if (m[1] != null) { top.text += m[1]; continue; }
    if (m[6] != null) { top.text += des(m[6]); continue; }
    if (!m[3]) continue;                       // comentario o instrucción
    if (m[2]) {                                // cierre
      if (pila.length < 2 || top.tag !== m[3]) throw new Error('XML mal formado cerca de </' + m[3] + '>.');
      top.text = top.text.trim(); pila.pop(); continue;
    }
    if (++n > maxNodos) throw new Error('El XML es demasiado grande.');
    const attrs = {};
    (m[4] || '').replace(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (_, k, a, b) => { attrs[k] = des(a ?? b ?? ''); });
    const el = { tag: m[3], attrs, text: '', children: [] };
    top.children.push(el);
    if (!m[5]) pila.push(el);
  }
  if (pila.length !== 1 || raiz.children.length !== 1) throw new Error('XML incompleto o mal formado.');
  return raiz.children[0];
}

// Ayudas de navegación
export const hijo = (el, tag) => (el && el.children.find((c) => c.tag === tag)) || null;
export const hijos = (el, tag) => (el ? el.children.filter((c) => c.tag === tag) : []);
export const ruta = (el, path) => path.split('/').reduce((e, t) => hijo(e, t), el);
export const texto = (el, path) => { const e = path ? ruta(el, path) : el; return e ? e.text.replace(/\s+/g, ' ').trim() : ''; };
