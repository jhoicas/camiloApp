// Utilidades compartidas por las páginas.
window.BP = (function () {
  let csrf = '';
  async function api(url, opts = {}) {
    const o = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (o.method !== 'GET') o.headers['X-CSRF'] = csrf;
    if (opts.form) o.body = opts.form;
    else if (opts.body !== undefined) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
    const r = await fetch(url, o);
    let data = null; try { data = await r.json(); } catch { /* sin cuerpo */ }
    if (r.status === 401 && !opts.noRedirect) { location.href = '/ingresar'; throw new Error('Sesión vencida'); }
    if (!r.ok) { const e = new Error((data && data.error) || ('Error ' + r.status)); e.status = r.status; e.data = data; throw e; }
    return data;
  }
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => n == null ? '—' : '$' + Math.round(n).toLocaleString('es-CO');
  const short = (n) => {
    if (n == null) return '—';
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' mil M';
    if (a >= 1e6) return '$' + (n / 1e6).toLocaleString('es-CO', { maximumFractionDigits: 0 }) + ' M';
    return money(n);
  };
  const pct = (x) => x == null ? '—' : (x * 100).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' %';
  const ancho = (x) => Math.max(0, Math.min(100, x * 100)).toFixed(1) + '%';
  const bar = (x, acc) => x == null ? '<span class="mut">—</span>'
    : '<div class="cellbar"><div class="track' + (acc ? ' acc' : '') + '"><i style="width:' + ancho(x) + '"></i></div><span class="pct">' + pct(x) + '</span></div>';
  const fecha = (s) => s ? new Date(s).toLocaleString('es-CO') : '—';
  const msg = (el, tipo, texto) => { el.innerHTML = texto ? '<div class="msg ' + tipo + '">' + esc(texto) + '</div>' : ''; };
  return { api, esc, money, short, pct, ancho, bar, fecha, msg, setCsrf: (c) => { csrf = c; } };
})();
