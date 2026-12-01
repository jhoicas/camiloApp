(async function () {
  const { api, esc, money, short, pct, ancho, bar, fecha, msg } = BP;
  const $main = document.getElementById('main'), $nav = document.getElementById('nav');
  let YO = null;
  const puede = (p) => YO.permisos.includes(p);
  // Vigencia que se consulta (cuatrienio 2024–2027…): definitivo, seguimiento, plan e informes de ESA vigencia
  let VIG = new Date().getFullYear(), RUTA = 'inicio';
  const VIGS = () => { const ini = 2024 + Math.floor((VIG - 2024) / 4) * 4; return [ini, ini + 1, ini + 2, ini + 3]; };
  const qv = (u) => u + (u.includes('?') ? '&' : '?') + 'vigencia=' + VIG;

  document.getElementById('salir').onclick = async () => { try { await api('/api/logout', { method: 'POST' }); } finally { location.href = '/ingresar'; } };

  async function cargarYo() {
    YO = await api('/api/yo');
    BP.setCsrf(YO.csrf);
    if (YO.plataforma) { location.href = '/plataforma'; return false; }
    const t = YO.tenant;
    document.getElementById('brandSub').textContent = t.nombre;
    VIG = Number(localStorage.getItem('bp-vig-' + t.codigo_dane)) || new Date().getFullYear();
    document.getElementById('munBox').innerHTML = '<span class="lab">' + (t.codigo_dane.length === 2 ? 'Gobernación' : 'Municipio') + '</span><b>' + esc(t.nombre) + '</b><small>DANE ' + esc(t.codigo_dane) + (t.categoria ? ' · Cat. ' + esc(t.categoria) : '') + '</small>' +
      '<label class="vigsel" style="display:flex;gap:6px;align-items:center;margin:8px 0 0;font-size:12px">Vigencia<select id="vigSel" style="width:auto;margin:0;padding:2px 6px">' + VIGS().map((v) => '<option' + (v === VIG ? ' selected' : '') + '>' + v + '</option>').join('') + '</select><small>cuatrienio ' + VIGS()[0] + '–' + VIGS()[3] + '</small></label>';
    document.getElementById('vigSel').onchange = (e) => cambiarVigencia(+e.target.value);
    document.getElementById('quien').innerHTML = '<b>' + esc(YO.user.nombre) + '</b>' + esc(YO.rolesNombres.join(', '));
    return true;
  }

  // Encabezado igual al del prototipo: rótulo pequeño + título + subtítulo + acciones
  const head = (kick, title, sub, actions) => '<div class="head"><div><div class="kick">' + esc(kick) + '</div><h1>' + esc(title) + '</h1>' + (sub ? '<p>' + sub + '</p>' : '') + '</div>' + (actions ? '<div class="row">' + actions + '</div>' : '') + '</div>';

  // ---------- Pasos previos obligatorios ----------
  function pantallaPassword() {
    $nav.innerHTML = '';
    $main.innerHTML = head('Primer ingreso', 'Cambia tu contraseña temporal', 'Por seguridad, la contraseña que te entregaron solo sirve una vez.') +
      '<form class="card" id="fp" style="max-width:460px">' +
      '<label>Contraseña actual<input type="password" name="actual" required autocomplete="current-password"></label>' +
      '<label>Nueva contraseña (mínimo 12 caracteres, letras y números)<input type="password" name="nueva" required minlength="12" autocomplete="new-password"></label>' +
      '<div id="mp"></div><button class="b pri">Guardar</button></form>';
    document.getElementById('fp').onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(e.target);
      try { await api('/api/password', { method: 'POST', body: { actual: fd.get('actual'), nueva: fd.get('nueva') } }); iniciar(); }
      catch (er) { msg(document.getElementById('mp'), 'bad', er.message); }
    };
  }
  function pantallaConsentimiento() {
    $nav.innerHTML = '';
    $main.innerHTML = head('Primer ingreso', 'Tratamiento de datos personales') +
      '<div class="card" style="max-width:680px"><p style="margin:0">Para usar la plataforma debes conocer y aceptar la <a href="/privacidad" target="_blank">política de tratamiento de datos personales</a> (Ley 1581 de 2012). ' +
      'Tus datos (nombre, correo, cargo, dependencia y registros de acceso) se usan solo para operar el banco de proyectos y la bitácora de auditoría.</p>' +
      '<div><button class="b pri" id="acepto">He leído y acepto</button></div></div>';
    document.getElementById('acepto').onclick = async () => { await api('/api/consentimiento', { method: 'POST' }); iniciar(); };
  }

  // ---------- Módulos (barra lateral, como en el prototipo) ----------
  const MODS = [
    { id: 'inicio', t: 'Inicio', ic: '◆', p: 'tablero.ver', f: vInicio },
    { id: 'formulacion', t: 'Formulación IA', ic: '✦', p: 'proyecto.ver', f: vFormulacion },
    { id: 'proyectos', t: 'Proyectos', ic: '▤', p: 'proyecto.ver', f: vProyectos },
    { id: 'actualizacion', t: 'Registro y actualización', ic: '✎', p: 'proyecto.ver', f: () => vActualizacion() },
    { id: 'pdm', t: 'Plan de desarrollo', ic: '◎', p: 'pdm.ver', f: vPdm },
    { id: 'fuentes', t: 'Fuentes', ic: '$', p: 'pdm.ver', f: vFuentes },
    { id: 'piip', t: 'Ejecución vs PIIP', ic: '↗', p: 'piip.ver', f: vPiip },
    { id: 'contratacion', t: 'Contratación', ic: '§', p: 'proyecto.ver', f: vContratacion },
    { id: 'informes', t: 'Informes', ic: '≡', p: 'pdm.ver', f: vInformes },
    { id: 'importar', t: 'Cargar datos', ic: '⇪', p: ['pdm.importar', 'piip.importar', 'ejecucion.importar'], f: vImportar },
    { id: 'vobo', t: 'Visto bueno', ic: '✔', p: 'proyecto.ver', f: () => vVobo() },
    { id: 'historial', t: 'Historial de cargas', ic: '◷', p: 'imports.historial', f: vHistorial, admin: true },
    { id: 'usuarios', t: 'Usuarios', ic: '⌂', p: 'usuarios.administrar', f: vUsuarios, admin: true },
    { id: 'auditoria', t: 'Auditoría', ic: '✓', p: 'auditoria.ver', f: vAuditoria, admin: true },
  ];
  const CUENTA = {};
  function visibles() { return MODS.filter((t) => [].concat(t.p).some(puede)); }
  function pintarNav(activa) {
    let sep = false;
    $nav.innerHTML = visibles().map((m) => (m.admin && !sep ? (sep = true, '<span class="navsep">Administración</span>') : '') + '<button type="button" class="mod" data-route="' + m.id + '"' + (m.id === activa ? ' aria-current="page"' : '') + '><span class="ic" aria-hidden="true">' + m.ic + '</span>' + esc(m.t) + (CUENTA[m.id] ? '<small>' + CUENTA[m.id] + '</small>' : '') + '</button>').join('');
  }
  $nav.addEventListener('click', (e) => { const b = e.target.closest('[data-route]'); if (b) { if (b.dataset.route === 'actualizacion') AC.id = null; ir(b.dataset.route); } });
  window.addEventListener('hashchange', () => { const r = location.hash.slice(1); if (YO && r && MODS.some((m) => m.id === r)) ir(r); });
  $main.addEventListener('click', (e) => { const b = e.target.closest('[data-go]'); if (b) ir(b.dataset.go); });
  // Cambiar de vigencia: se recarga la pantalla actual (o la ficha abierta) con los datos de esa vigencia
  async function cambiarVigencia(v) {
    VIG = v; CAD.vig = v; localStorage.setItem('bp-vig-' + YO.tenant.codigo_dane, String(v));
    const sel = document.getElementById('vigSel'); if (sel && +sel.value !== v) sel.value = String(v);
    if (sel) sel.disabled = true;   // una carga a la vez: evita que una respuesta vieja pinte otra vigencia
    try {
      if (FICHA && RUTA === 'proyectos') await abrirFicha(FICHA.proyecto.id, TAB, 'Vigencia ' + v + '.');
      else await ir(RUTA);
    } finally { if (sel) sel.disabled = false; }
  }
  async function ir(id) {
    const t = visibles().find((x) => x.id === id) || visibles()[0];
    RUTA = t.id;
    if (location.hash !== '#' + t.id) history.replaceState(null, '', '#' + t.id);
    pintarNav(t.id);
    $main.innerHTML = '<p class="help">Cargando…</p>';
    $main.onclick = null;
    window.scrollTo(0, 0);
    try { await t.f(); } catch (e) { if (e.data && e.data.codigo) return iniciar(); $main.innerHTML = '<div class="msg bad">' + esc(e.message) + '</div>'; }
  }

  const vacio = (que) => '<div class="empty"><b>Aún no hay ' + esc(que) + '</b><span>Carga el Anexo 1 – Matriz de seguimiento del PDM y el reporte PIIP en el módulo Cargar datos.</span>' +
    (puede('pdm.importar') || puede('piip.importar') ? '<button type="button" class="b pri" data-go="importar">Ir a Cargar datos</button>' : '<span class="small">Pídele a Planeación que cargue la información.</span>') + '</div>';
  const enlazarVacio = () => {};
  const barrow = (nombre, sub, x, acc) => '<div class="barrow"><div class="nm"><b title="' + esc(nombre) + '">' + esc(nombre) + '</b><small>' + esc(sub) + '</small></div>' +
    (x == null ? '<div class="track"></div>' : '<div class="track' + (acc ? ' acc' : '') + '"><i style="width:' + ancho(x) + '"></i></div>') + '<div class="pct">' + pct(x) + '</div></div>';
  const kpi = (lab, val, sub, cls) => '<div class="kpi' + (cls ? ' ' + cls : '') + '"><span>' + esc(lab) + '</span><b>' + esc(val) + '</b>' + (sub ? '<small>' + esc(sub) + '</small>' : '') + '</div>';

  async function vInicio() {
    const [{ pdm }, { piip }] = await Promise.all([api(qv('/api/pdm')), api('/api/piip')]);
    if (pdm) CUENTA.pdm = pdm.metas.length;
    pintarNav('inicio');
    let h = head('Tablero general', pdm ? 'Plan de desarrollo y banco de proyectos' : 'Banco de proyectos',
      pdm ? esc(pdm.titulo || '') + (pdm.corte ? ' · Corte: ' + esc(pdm.corte) : '') : 'Formula, registra, sigue y contrata los proyectos del municipio en un solo lugar.',
      '<button type="button" class="b" data-go="pdm">Ver plan de desarrollo</button>' + (puede('pdm.importar') ? '<button type="button" class="b pri" data-go="importar">Cargar datos</button>' : ''));
    if (!pdm && !piip) { $main.innerHTML = h + vacio('datos del plan de desarrollo'); return; }
    let cum26 = 0, prog26 = 0, rez = 0;
    if (pdm) pdm.metas.forEach((m) => { if (m.y26 !== 'na') { prog26++; if (m.y26 === 'si') cum26++; } if (m.rez) rez++; });
    const vig = piip ? piip.bpins.reduce((s, b) => s + b.vig, 0) : 0, obl = piip ? piip.bpins.reduce((s, b) => s + b.obl, 0) : 0;
    if (pdm && pdm.formato === 'pdd') {
      // Plan departamental: la ejecución viene del banco (productos homologados; Z080 / presupuesto / registro manual)
      const conP = pdm.metas.filter((m) => m.ej), sum = (k) => conP.reduce((s, m) => s + (m.ej[k] || 0), 0), i26 = pdm.metas.reduce((s, m) => s + (m.i26 || 0), 0);
      const nProy = new Set(conP.flatMap((m) => m.ej.proyectos.map((x) => x.bpin || x.nombre))).size;
      const porLinea = pdm.lineas.map((o) => { const ms = pdm.metas.filter((m) => m.l === o.l); return { o, n: ms.length, c: ms.filter((m) => m.ej).length }; });
      h += '<section class="kpis">' +
        kpi('Metas con proyectos del banco', conP.length + ' / ' + pdm.metas.length, nProy + ' proyecto(s) homologados', 'ok') +
        kpi('Inversión programada ' + (pdm.vigencia || ''), short(i26), 'plan de desarrollo (todas las metas)') +
        kpi('Definitivo de los proyectos', short(sum('definitivo')), 'metas con proyectos') +
        kpi('Compromisos · obligaciones', short(sum('compromisos')) + ' · ' + short(sum('obligaciones')), 'pagos ' + short(sum('pagos')) + ' · último corte del banco') + '</section>' +
        '<div class="grid2"><section class="card"><div class="row spread"><h2>Metas con proyectos por línea</h2><span class="help">metas con productos homologados / metas</span></div><div class="bars">' +
        porLinea.map((x) => barrow(x.o.l + '. ' + x.o.n, x.c + ' de ' + x.n + ' metas', x.n ? x.c / x.n : null)).join('') +
        '</div></section><section class="card"><div class="row spread"><h2>Avance financiero ' + (pdm.vigencia || '') + ' por línea</h2><span class="help">compromisos del banco / inversión programada</span></div><div class="bars">' +
        pdm.lineas.map((o) => barrow(o.l + '. ' + o.n, short(o.comp) + ' de ' + short(o.i26), o.fin, true)).join('') + '</div></section></div>' +
        (conP.length ? '<section class="card"><h2>Metas con ejecución en el banco</h2><div class="tw"><table><thead><tr><th>Meta</th><th>Proyectos</th><th class="n">Inversión prog.</th><th class="n">Definitivo</th><th class="n">Compromisos</th><th class="n">Obligaciones</th><th class="n">Pagos</th></tr></thead><tbody>' +
          conP.map((m) => '<tr><td>' + esc(m.m.slice(0, 160)) + '<br><small class="mut">' + esc(m.c + ' · ' + m.r) + '</small></td><td class="small">' + m.ej.proyectos.map((x) => esc(x.nombre.slice(0, 60)) + ' <small class="mut">(' + esc(x.corte) + (x.idoneo ? ', idóneo' : ', sin VoBo') + ')</small>').join('<br>') + '</td><td class="n">' + short(m.i26) + '</td><td class="n">' + short(m.ej.definitivo) + '</td><td class="n">' + short(m.ej.compromisos) + '</td><td class="n">' + short(m.ej.obligaciones) + '</td><td class="n">' + short(m.ej.pagos) + '</td></tr>').join('') + '</tbody></table></div></section>' : '');
      $main.innerHTML = h; return;
    }
    h += '<section class="kpis">' +
      kpi('Proyectos con seguimiento PIIP', piip ? piip.bpins.length : '—', piip ? piip.periodoNombre : 'sin reporte PIIP') +
      kpi('Costo vigente PIIP', piip ? short(vig) : '—', piip ? 'obligado ' + pct(vig ? obl / vig : null) : '') +
      kpi('Metas con ejecución ' + VIG, pdm ? cum26 + ' / ' + prog26 : '—', pdm ? pct(prog26 ? cum26 / prog26 : null) + ' de las programadas' : '', 'ok') +
      kpi('Metas rezagadas', pdm ? rez : '—', pdm ? 'de ' + pdm.metas.length + ' metas del PDM' : '', 'warn') + '</section>';
    if (pdm) {
      h += '<div class="grid2"><section class="card"><div class="row spread"><h2>Cumplimiento ' + VIG + ' por línea</h2><span class="help">metas con ejecución / programadas</span></div><div class="bars">' +
        pdm.lineas.map((o) => barrow(o.l + '. ' + o.n, o.c26 + ' de ' + o.p26 + ' metas · ' + o.rez + ' rezagadas', o.p26 ? o.c26 / o.p26 : null)).join('') +
        '</div></section><section class="card"><div class="row spread"><h2>Avance financiero ' + VIG + ' por línea</h2><span class="help">compromisos / inversión programada</span></div><div class="bars">' +
        pdm.lineas.map((o) => barrow(o.l + '. ' + o.n, short(o.comp) + ' de ' + short(o.i26), o.fin, true)).join('') + '</div></section></div>';
    }
    if (piip) {
      const top = piip.bpins.slice(0, 6);
      h += '<section class="card"><div class="row spread"><h2>Ejecución PIIP — ' + esc(piip.periodoNombre) + '</h2><button type="button" class="b sm" data-go="piip">Ver seguimiento</button></div><div class="bars">' +
        top.map((b) => barrow(b.n, b.b + ' · ' + short(b.obl) + ' de ' + short(b.vig), b.pct)).join('') + '</div></section>';
    }
    $main.innerHTML = h;
  }

  function tablaLineas(L) {
    return '<div class="tw"><table><thead><tr><th>Línea</th><th class="n">Metas</th><th>Avance 2024–2026</th><th>Avance cuatrienio</th><th class="n">Cumplidas ' + VIG + '</th><th class="n">Con rezago</th><th class="n">Inversión programada ' + VIG + '</th><th>Ejecución financiera ' + VIG + '</th></tr></thead><tbody>' +
      L.map((l) => '<tr><td>' + esc(l.l + '. ' + l.n) + '</td><td class="n">' + l.metas + '</td><td>' + bar(l.av3) + '</td><td>' + bar(l.avC) + '</td><td class="n">' + l.c26 + ' / ' + l.p26 + '</td><td class="n">' + l.rez + '</td><td class="n">' + money(l.i26) + '</td><td>' + bar(l.fin) + '</td></tr>').join('') +
      '</tbody></table></div>';
  }

  async function vPdm() {
    const [{ pdm }, MZ] = await Promise.all([api(qv('/api/pdm')), api(qv('/api/matriz/resumen'))]);
    if (!pdm) { $main.innerHTML = head('Plan de desarrollo', 'Metas, líneas y ODS') + vacio('datos del plan de desarrollo'); return enlazarVacio(); }
    const yy = (v) => v === 'si' ? '<span class="pill ok">Sí</span>' : v === 'no' ? '<span class="pill bad">No</span>' : '<span class="mut">N/A</span>';
    $main.innerHTML = head('Plan de desarrollo', 'Metas, líneas y ODS', esc(pdm.titulo || '') + ' · Corte: ' + esc(pdm.corte || '—') + ' · Archivo: ' + esc(pdm.archivo) + ' (carga #' + pdm.importId + ')') +
      '<section class="card"><div class="row spread"><h2>Matriz de indicadores ' + MZ.vigencia + '</h2><button type="button" class="b sm" data-go="informes">Descargar actualizada</button></div>' +
        '<p class="help">' + MZ.metasActualizadas + ' de ' + MZ.metasTotal + ' metas se actualizan desde la ejecución de ' + MZ.proyectosIdoneos + ' proyecto(s) con mes idóneo.' +
        (MZ.pendientes.length ? ' <b>' + MZ.pendientes.length + ' proyecto(s) tienen ejecución pendiente de visto bueno</b> y aún no cuentan.' : '') + '</p>' +
        (MZ.pendientes.length ? '<div class="small">' + MZ.pendientes.map((x) => esc((x.bpin ? x.bpin + ' · ' : '') + x.proyecto) + ': ' + esc(x.meses.join(', '))).join('<br>') + '</div>' : '') + '</section>' +
      '<div class="card"><h2>Por línea estratégica</h2>' + tablaLineas(pdm.lineas) + '</div>' +
      '<div class="card"><h2>Por Objetivo de Desarrollo Sostenible</h2><div class="tw"><table><thead><tr><th>ODS</th><th class="n">Metas</th><th class="n">Al día</th><th class="n">Con rezago</th><th>Avance</th><th class="n">Proyectos</th><th class="n">Inversión 2024–2026</th><th>Estado</th></tr></thead><tbody>' +
      pdm.ods.map((o) => '<tr><td>' + esc(o.ods + '. ' + o.n) + '</td><td class="n">' + o.metas + '</td><td class="n">' + o.aldia + '</td><td class="n">' + o.rez + '</td><td>' + bar(o.av3) + '</td><td class="n">' + o.nProy + '</td><td class="n">' + money(o.inv) + '</td><td><span class="pill ' + (o.estado === 'Cumple' ? 'ok' : o.estado === 'En riesgo' ? 'bad' : 'warn') + '">' + esc(o.estado) + '</span></td></tr>').join('') +
      '</tbody></table></div></div>' +
      '<div class="card"><div class="row" style="justify-content:space-between"><h2>Metas de producto (' + pdm.metas.length + ')</h2><input type="text" id="filtro" placeholder="Buscar meta, sector, responsable…" style="max-width:320px;margin:0"></div><div class="tw"><table><thead><tr><th>Línea</th><th>Sector</th><th>Meta</th><th>Responsable</th><th class="n">2024</th><th class="n">2025</th><th class="n">2026</th><th>Avance cuatrienio</th><th>BPIN</th></tr></thead><tbody id="tm">' +
      pdm.metas.map((m) => '<tr data-q="' + esc((m.m + ' ' + m.s + ' ' + m.r + ' ' + m.p).toLowerCase()) + '"><td>' + esc(m.l) + '</td><td>' + esc(m.s) + '</td><td>' + esc(m.m) + '<div class="small mut">' + esc(m.i) + '</div></td><td>' + esc(m.r) + '</td><td class="n">' + yy(m.y24) + '</td><td class="n">' + yy(m.y25) + '</td><td class="n">' + yy(m.y26) + '</td><td>' + bar(m.avC) + '</td><td class="small">' + m.b.map(esc).join('<br>') + '</td></tr>').join('') +
      '</tbody></table></div></div>';
    document.getElementById('filtro').oninput = (e) => { const q = e.target.value.toLowerCase(); document.querySelectorAll('#tm tr').forEach((tr) => { tr.hidden = q && !tr.dataset.q.includes(q); }); };
  }

  // Ejecución vs PIIP: compromisos, obligaciones y pagos de la ejecución presupuestal (rubros, presupuesto) frente a lo rendido en PIIP
  async function vPiip(periodo) {
    const [{ piip }, E] = await Promise.all([api('/api/piip' + (periodo ? '?periodo=' + encodeURIComponent(periodo) : '')), api('/api/ejecucion-piip?vigencia=' + VIG)]);
    const R = E.resumen;
    const dif = (d) => d == null ? '<span class="mut">—</span>' : Math.abs(d) < 1 ? '<span class="pill ok">Cuadra</span>' : '<span class="pill bad">' + (d > 0 ? '+' : '') + money(d) + '</span>';
    const EST = { cuadra: '<span class="pill ok">Cuadra</span>', con_diferencias: '<span class="pill bad">Con diferencias</span>', sin_piip: '<span class="pill na">No está en PIIP</span>' };
    // Detalle de un proyecto: (1) por fuente, acumulado mes a mes; (2) por actividad, solo obligaciones acumuladas; (3) avance físico de la meta
    const num1 = (n) => n == null ? '—' : Number(n).toLocaleString('es-CO', { maximumFractionDigits: 2 });
    const detalle = (p) => {
      const meses = [...new Set(p.fuentes.flatMap((f) => Object.keys(f.meses).map(Number)))].sort((x, y) => x - y);
      const tFuentes = !p.fuentes.length ? '<p class="small mut">Aún no hay ejecución presupuestal cargada para este proyecto en ' + E.vigencia + '.</p>'
        : p.fuentes.map((f) => '<div class="small" style="margin:6px 0 2px"><b>' + esc(f.nombre || f.codigo) + '</b>' + (f.nombre && f.codigo ? ' <span class="mut">· ' + esc(f.codigo) + '</span>' : '') + '</div>' +
          '<div class="tw" style="display:inline-block;max-width:100%"><table style="width:auto"><thead><tr><th>Acumulado a</th>' + meses.map((m) => '<th class="n">' + esc(MESES[m - 1].slice(0, 3)) + '</th>').join('') + '</tr></thead><tbody>' +
          [['compromisos', 'Compromisos'], ['obligaciones', 'Obligaciones'], ['pagos', 'Pagos']].map(([k, t]) => '<tr><td>' + t + '</td>' + meses.map((m) => '<td class="n">' + short((f.meses[m] || {})[k] ?? null) + '</td>').join('') + '</tr>').join('') +
          '</tbody></table></div>').join('');
      const tActs = '<div class="tw"><table><thead><tr><th>Producto · actividad</th><th class="n">Costo vigente</th><th class="n">Obligado acumulado banco</th><th class="n">Obligado acumulado PIIP</th><th class="n">Diferencia</th><th class="n">% obligado</th></tr></thead><tbody>' +
        p.actividades.map((a) => '<tr><td class="small"><span class="mut">' + esc(a.producto.slice(0, 70)) + '</span><br>' + esc(a.nombre) + (a.piipId ? ' <span class="mut">· PIIP ' + esc(a.piipId) + '</span>' : '') + '</td>' +
          '<td class="n">' + money(a.costoVigente) + '</td><td class="n">' + money(a.obligadoBanco) + '</td><td class="n">' + (a.enPiip ? money(a.obligadoPiip) : EST.sin_piip) + '</td><td class="n">' + dif(a.diferencia) + '</td>' +
          '<td>' + bar(a.costoVigente ? Math.min(1, (a.obligadoPiip ?? a.obligadoBanco ?? 0) / a.costoVigente) : null) + '</td></tr>').join('') + '</tbody></table></div>';
      const tProd = '<div class="tw"><table><thead><tr><th>Producto (meta)</th><th class="n">Meta</th><th>Avance físico banco</th><th class="n">Meta avanzada banco</th><th>Avance físico PIIP</th><th class="n">Meta avanzada PIIP</th></tr></thead><tbody>' +
        p.productos.map((x) => '<tr><td class="small">' + (x.codigoCatalogo ? '<span class="pill">Producto ' + esc(x.codigoCatalogo) + '</span> ' : '') + esc(x.nombre) + (x.metaPlan ? '<br><span class="mut">Meta del plan: ' + esc(x.metaPlan.slice(0, 90)) + '</span>' : '<br><span class="pill warn">Sin homologar</span>') + '</td>' +
          '<td class="n">' + num1(x.meta) + ' ' + esc(x.unidad || '') + '</td><td>' + bar(x.avanceFisicoBanco) + '</td><td class="n">' + num1(x.metaAvanzadaBanco) + '</td><td>' + bar(x.avanceFisicoPiip, true) + '</td><td class="n">' + num1(x.metaAvanzadaPiip) + '</td></tr>').join('') + '</tbody></table></div>';
      return '<tr data-hijo><td colspan="11" style="background:var(--sunk)"><div style="display:grid;gap:14px;padding:6px 2px">' +
        '<div><span class="lab">1 · Por fuente: compromisos, obligaciones y pagos acumulados mes a mes (ejecución presupuestal)</span>' + tFuentes + '</div>' +
        '<div><span class="lab">2 · Por actividad: obligaciones acumuladas, banco frente a PIIP</span>' + tActs + '</div>' +
        '<div><span class="lab">3 · Avance físico de la meta = obligaciones acumuladas ÷ costo vigente de sus actividades</span>' + tProd + '</div></div></td></tr>';
    };
    $main.innerHTML = head('Ejecución vs PIIP', 'Ejecución presupuestal frente a lo rendido en PIIP',
      'Seguimiento de que se esté rindiendo la información: por <b>fuente</b>, compromisos, obligaciones y pagos acumulados mes a mes; por <b>actividad</b>, solo las obligaciones acumuladas, que son las que mueven la meta y dan el <b>avance físico</b>. Salen de la ejecución presupuestal (Z080, egresos por rubro, presupuesto detallado) y del reporte PIIP «Proyecto seguimiento actividades acumulado», subidos como Excel en <b>Cargar datos</b>. Vigencia ' + E.vigencia + '.') +
      '<div class="msg ' + (!E.periodoPiip ? 'warn' : R.conDiferencias ? 'bad' : 'ok') + '">' + (E.periodoPiip
        ? 'Reporte PIIP ' + esc(E.periodoPiip) + ': ' + R.cuadran + ' proyecto(s) cuadran, ' + R.conDiferencias + ' con diferencias y ' + R.sinPiip + ' no están en PIIP.'
        : 'Aún no se ha cargado el reporte PIIP: sin él no hay comparativo.') + '</div>' +
      '<div class="tw"><table><thead><tr><th>PI / BPIN</th><th>Proyecto</th><th class="n">Definitivo banco</th><th class="n">Costo vigente PIIP</th><th class="n">Diferencia</th><th class="n">Compromisos</th><th class="n">Obligaciones banco</th><th class="n">Obligado PIIP</th><th class="n">Diferencia</th><th class="n">Pagos</th><th>Estado</th></tr></thead><tbody id="evp">' +
      (E.proyectos.map((p) => '<tr data-p="' + p.id + '" style="cursor:pointer" title="Ver actividades"><td class="small">' + esc(p.codigoPi || '—') + '<br><span class="mut">' + esc(p.bpin || 'sin BPIN') + '</span></td><td><b>' + esc(p.nombre) + '</b>' +
        (p.actividadesConDiferencias ? '<br><span class="small mut">' + p.actividadesConDiferencias + ' actividad(es) con diferencias · clic para ver</span>' : '<br><span class="small mut">Clic para ver actividades</span>') + '</td>' +
        '<td class="n">' + money(p.definitivo) + '</td><td class="n">' + money(p.piipVigente) + '</td><td class="n">' + dif(p.difDefinitivo) + '</td><td class="n">' + money(p.compromisos) + '</td>' +
        '<td class="n">' + money(p.obligaciones) + '</td><td class="n">' + money(p.piipObligado) + '</td><td class="n">' + dif(p.difObligaciones) + '</td><td class="n">' + money(p.pagos) + '</td><td>' + EST[p.estado] + '</td></tr>').join('') ||
        '<tr><td colspan="11" class="mut">No hay proyectos registrados.</td></tr>') + '</tbody></table></div>' +
      (piip ? '<section class="card"><h2>Reporte PIIP por BPIN</h2><div class="row"><label style="margin:0">Mes <select id="per" style="display:inline-block;width:auto">' +
        piip.periodos.map((p) => '<option value="' + esc(p.id) + '"' + (p.id === piip.periodo ? ' selected' : '') + '>' + esc(p.nombre) + '</option>').join('') + '</select></label>' +
        '<span class="small mut">Corte: ' + esc(piip.corte || '—') + ' · Archivo: ' + esc(piip.archivo) + (piip.mesAnterior ? '' : ' · No hay mes anterior cargado: no se calcula lo obligado en el mes') + '</span></div>' +
        '<div class="tw"><table><thead><tr><th>BPIN</th><th>Proyecto</th><th>Sector</th><th class="n">Costo vigente</th><th class="n">Obligado</th><th class="n">Obligado en el mes</th><th>Financiero</th><th>Físico</th></tr></thead><tbody>' +
        piip.bpins.map((b) => '<tr><td>' + esc(b.b) + '</td><td>' + esc(b.n) + '</td><td>' + esc(b.s) + '</td><td class="n">' + money(b.vig) + '</td><td class="n">' + money(b.obl) + '</td><td class="n">' + (b.mes == null ? '—' : money(b.mes)) + '</td><td>' + bar(b.pct) + '</td><td>' + bar(b.fis) + '</td></tr>').join('') +
        '</tbody></table></div></section>' : '');
    const sel = document.getElementById('per'); if (sel) sel.onchange = (e) => vPiip(e.target.value);
    document.getElementById('evp').onclick = (e) => {
      const tr = e.target.closest('tr[data-p]'); if (!tr) return;
      if (tr.nextElementSibling && tr.nextElementSibling.hasAttribute('data-hijo')) { while (tr.nextElementSibling && tr.nextElementSibling.hasAttribute('data-hijo')) tr.nextElementSibling.remove(); return; }
      const p = E.proyectos.find((x) => x.id === Number(tr.dataset.p));
      tr.insertAdjacentHTML('afterend', detalle(p));
    };
  }

  function vImportar() {
    const anio = new Date().getFullYear();
    const extraEj = '<div class="row"><label style="margin:0">Mes de corte<select name="mes" style="width:auto"><option value="">(por el nombre del archivo)</option>' +
      MESES.map((m, i) => '<option value="' + (i + 1) + '">' + m + '</option>').join('') + '</select></label>' +
      '<label style="margin:0">Vigencia<input type="text" name="vigencia" inputmode="numeric" maxlength="4" placeholder="' + anio + '" style="width:90px"></label></div>' +
      '<input type="hidden" name="columnas" value="">';
    const card = (tipo, titulo, ayuda, ok, extra) => ok ? '<div class="card"><h2>' + esc(titulo) + '</h2><p class="mut small">' + ayuda + '</p>' +
      '<form data-tipo="' + tipo + '" class="row">' + (extra || '') + '<input type="file" name="archivo" accept=".xlsx,.xls,.csv" required> <button class="b pri">Leer archivo</button></form><div class="res"></div></div>' : '';
    $main.innerHTML = head('Cargar datos', 'Importar archivos del municipio', 'Primero se lee el archivo y se muestra un resumen; nada se guarda hasta que pulses <b>Guardar en el banco</b>.') +
      (puede('proyecto.editar') ? '<div class="card"><h2>Cambios del archivo HTML (formulador sin conexión)</h2><p class="mut small">El archivo <b>.json</b> que descargaste en el HTML de formulador («Cambios para cargar»). Se aplican con <b>tus</b> permisos, quedan en la auditoría y el visto bueno vuelve a «pendiente».</p>' +
        '<form id="fcambios" class="row"><input type="file" name="archivo" accept=".json" required> <button class="b pri">Leer cambios</button></form><div id="rescambios"></div></div>' : '') +
      card('anexo', 'Plan de desarrollo: Anexo 1 (municipio) o Plan Departamental (gobernación)', 'Municipio: Excel del Anexo 1 con la hoja <b>Matriz indicadores</b> (y opcionalmente Proyectos, Fuentes y Resumen por ODS). Gobernación: Excel del <b>Plan de Desarrollo Departamental</b> con la hoja <b>Catálogo MP</b> (metas de producto) y, si la trae, <b>DATA</b> (sector, ODS e inversión por año). Al guardar, reemplaza el plan vigente (el anterior queda en el historial) y homologa los productos de los proyectos por su código del catálogo MGA.', puede('pdm.importar')) +
      card('piip', 'PIIP – Proyecto seguimiento actividades acumulado', 'Reporte exportado de PIIP con las columnas ProyectoId, ProductoId, ActividadId, BPIN, NombreProyecto, Vigencia, Periodo, CostoVigente y ObligadoVigente. Se guarda un registro por mes. Acepta Excel o CSV (si el BPIN quedó dañado por Excel, se recupera).', puede('piip.importar'), '<label style="margin:0;display:flex;gap:6px;align-items:center;font-weight:500;color:var(--ink)"><input type="checkbox" name="crearFichas" checked> Crear o completar las fichas de los proyectos (productos y actividades)</label>') +
      card('pdt', 'Plan de Desarrollo Territorial (PDT)', 'Base general del PDT: metas de producto con su código, producto MGA, indicador, línea base y <b>meta cuatrienal</b> (texto literal). Al guardar, cada producto de los proyectos se homologa con su meta y la transcripción toma ese texto.', puede('pdm.importar')) +
      card('ejecucion', 'Ejecución presupuestal', 'Se aceptan dos formatos, con valores acumulados al corte: <b>(1) por producto</b> — BPIN, código de producto MGA, fuentes, presupuesto definitivo, compromisos, obligaciones, pagos y, si lo trae, el cruce con SPI (formato del municipio); llena solo cada producto del banco por BPIN + código. <b>(2) por elemento PEP</b> — fondo, elemento PEP, definitivo, RPC/compromisos, obligaciones y pagos (Z080, gobernación); llena las actividades × fuente vinculadas a ese PEP y fondo.', puede('ejecucion.importar'), extraEj) +
      card('presupuesto', 'Presupuesto detallado del proyecto (actividad × fuente)', 'Formato «Presupuesto detallado del proyecto de inversión» (FO-M1-P1-24): una fila por actividad y <b>fuente de financiación</b> —la actividad se repite cuando cambia la fuente—, con cuenta CCPET, unidad, cantidad y valor apropiado. El proyecto se identifica por el <b>BPIN</b> del encabezado y las actividades por su nombre en la ficha (MGA). Carga el <b>valor definitivo</b> de cada registro actividad × fuente en el mes de corte; compromisos, obligaciones y pagos no se tocan.', puede('ejecucion.importar'), extraEj);
    const fc = document.getElementById('fcambios');
    if (fc) fc.onsubmit = async (e) => {
      e.preventDefault();
      const res = document.getElementById('rescambios'), btn = fc.querySelector('button'); btn.disabled = true; msg(res, 'ok', 'Leyendo…');
      try {
        const r = await api('/api/exportar/cambios/leer', { method: 'POST', form: new FormData(fc) });
        const T = { proyecto: 'Datos básicos', homologar: 'Homologación', fuente_nueva: 'Fuente nueva', definitivo: 'Definitivo', seguimiento: 'Seguimiento' };
        const v = (x) => (typeof x === 'number' ? money(x) : esc(x == null || x === '' ? '—' : x));
        res.innerHTML = '<div class="msg ok">' + r.total + ' cambios de ' + esc(r.entidad.nombre) + ' (archivo generado el ' + esc(fecha(r.generado)) + ').</div>' +
          (r.conflictos ? '<div class="msg warn">' + r.conflictos + ' cambios tocan valores que cambiaron en el banco después de generar el archivo (marcados). Si guardas, queda lo del archivo.</div>' : '') +
          (r.errores ? '<div class="msg bad">' + r.errores + ' cambios no se pueden aplicar (marcados) y se omitirán.</div>' : '') +
          '<div class="tw" style="margin:8px 0"><table><thead><tr><th>Proyecto</th><th>Cambio</th><th>Al generar el archivo</th><th>Hoy en el banco</th><th>Nuevo</th></tr></thead><tbody>' +
          r.filas.map((f) => '<tr' + (f.error ? ' style="opacity:.6"' : '') + '><td class="small">' + esc(f.proyecto) + '</td><td>' + esc(T[f.t]) + '<br><small class="mut">' + esc(f.detalle) + '</small>' + (f.conflicto ? ' <span class="pill warn">Cambió en el banco</span>' : '') + (f.error ? ' <span class="pill bad">' + esc(f.error) + '</span>' : '') + '</td><td class="small">' + v(f.antes) + '</td><td class="small">' + v(f.actual) + '</td><td class="small">' + v(f.nuevo) + '</td></tr>').join('') +
          '</tbody></table></div><div class="row"><button type="button" class="b pri" id="aplicarCambios">Guardar en el banco</button></div>';
        document.getElementById('aplicarCambios').onclick = async (ev) => {
          ev.target.disabled = true;
          try {
            const x = await api('/api/exportar/cambios/aplicar', { method: 'POST', form: new FormData(fc) });
            res.innerHTML = '<div class="msg ok">Guardado: ' + x.aplicados + ' cambios aplicados' + (x.sinCambio ? ', ' + x.sinCambio + ' ya estaban iguales' : '') + '. Quedan pendientes del visto bueno del viabilizador.</div>' +
              (x.errores.length ? '<div class="msg bad">No se aplicaron ' + x.errores.length + ': ' + x.errores.map((y) => esc(T[y.t] + ': ' + y.error)).join(' · ') + '</div>' : '') +
              '<p class="help small">En el HTML ya puedes descartar esos cambios (Cambios para cargar → Descartar todos) y descargar un HTML nuevo desde Informes.</p>';
          } catch (err) { msg(res, 'bad', err.message); ev.target.disabled = false; }
        };
      } catch (err) { msg(res, 'bad', err.message); } finally { btn.disabled = false; }
    };
    $main.querySelectorAll('form[data-tipo]').forEach((f) => {
      const res = f.parentElement.querySelector('.res');
      f.onsubmit = async (e) => {
        e.preventDefault(); const fd = new FormData(f); const btn = f.querySelector('button'); btn.disabled = true; msg(res, 'ok', 'Leyendo…');
        try {
          const r = await api('/api/imports/' + f.dataset.tipo, { method: 'POST', form: fd });
          const s = r.resumen, tipo = f.dataset.tipo;
          let det, extra = '';
          if (tipo === 'presupuesto') {
            det = (s.corteNombre ? 'Corte ' + s.corteNombre + ': ' : '') + 'BPIN ' + (s.meta.bpin || '—') + (s.proyectoBanco ? ' («' + s.proyectoBanco.slice(0, 80) + '»)' : ' (no está en el banco)') + '. ' +
              s.registros + ' registros actividad × fuente (' + s.actividades + ' actividades, ' + s.fuentes + ' fuentes). Apropiado ' + money(s.totalApropiado) + '; por gestionar ' + money(s.porGestionar) + '. ' + s.emparejadas + ' de ' + s.actividades + ' actividades encontradas en la ficha.';
            extra = s.sinPareja.length ? '<div class="tw" style="margin:8px 0"><table><thead><tr><th>Actividad del presupuesto sin pareja en la ficha</th><th>La más parecida en la ficha</th></tr></thead><tbody>' +
              s.sinPareja.map((x) => '<tr><td>' + esc(x.nombre) + '</td><td class="mut">' + esc(x.sugerida || '—') + '</td></tr>').join('') + '</tbody></table></div>' : '';
          } else if (tipo === 'anexo' && s.formato === 'pdd') det = (s.titulo || 'Plan de Desarrollo Departamental') + ': ' + s.metas + ' metas de producto, ' + s.lineas + ' líneas, ' + s.ods + ' ODS. Inversión programada 2024–2027: ' + money(s.inversion) + '.';
          else if (tipo === 'anexo') det = s.metas + ' metas, ' + s.lineas + ' líneas, ' + s.proyectos + ' proyectos, ' + s.fuentes + ' fuentes, ' + s.ods + ' ODS. Corte: ' + (s.corte || '—') + '.';
          else if (tipo === 'piip') det = s.periodoNombre + ': ' + s.proyectos + ' proyectos y ' + s.actividades + ' actividades. Entidad: ' + (s.entidad || '—') + '. Fichas: ' + (s.fichasEnBanco || 0) + ' ya en el banco, ' + (s.fichasNuevas || 0) + ' nuevas.';
          else if (tipo === 'pdt') det = s.metas + ' metas de producto, ' + s.productos + ' productos MGA, ' + s.lineas + ' líneas. Productos de proyectos en el banco con código: ' + s.productosBanco + '.';
          else {
            det = (s.corteNombre ? 'Corte ' + s.corteNombre + ': ' : '') + (s.formato === 'rubro'
              ? 'egresos de inversión por rubro. ' + s.filas + ' rubros, ' + s.bpins + ' BPIN (' + s.proyectosEnBanco + ' ya están en el banco), ' + s.fuentesVinculadas + ' productos del banco cruzan por BPIN + código de producto.'
              : s.formato === 'fuente'
              ? 'formato por proyecto × fuente. ' + s.filas + ' filas, ' + s.bpins + ' BPIN (' + s.proyectosEnBanco + ' ya están en el banco), ' + s.fuentesVinculadas + ' registros actividad × fuente del banco recibirán prorrateo.'
              : s.formato === 'producto'
              ? 'formato por producto. ' + s.filas + ' productos, ' + s.bpins + ' BPIN (' + s.proyectosEnBanco + ' ya están en el banco), ' + s.fuentesVinculadas + ' productos del banco cruzan por BPIN + código.'
              : 'formato por elemento PEP. ' + s.filas + ' filas, ' + s.peps + ' elementos PEP, ' + s.bpins + ' BPIN (' + s.proyectosEnBanco + ' ya están en el banco), ' + s.fuentesVinculadas + ' fuentes de actividades ya vinculadas.');
            if (s.formato === 'pep') {
            const campos = [['definitivo', 'Valor definitivo'], ['obligaciones', 'Obligaciones'], ['pagos', 'Pagos'], ['fondo', 'Fuente (fondo)'], ['pep', 'Elemento PEP'], ['bpin', 'BPIN'], ['metaDesc', 'Meta producto']];
            const totalDe = (nombre) => { const n = s.numericas.find((x) => x.nombre === nombre); return n ? money(n.total) : ''; };
            extra = '<div class="tw" style="margin:8px 0"><table><thead><tr><th>Campo del banco</th><th>Columna del reporte</th><th class="n">Total en el reporte</th></tr></thead><tbody>' +
              campos.map(([k, t]) => '<tr><td>' + t + '</td><td>' + (['definitivo', 'obligaciones', 'pagos'].includes(k)
                ? '<select data-col="' + k + '" style="width:auto">' + s.numericas.map((n) => '<option' + (n.nombre === s.columnas[k] ? ' selected' : '') + '>' + esc(n.nombre) + '</option>').join('') + '</select>'
                : esc(s.columnas[k] || '— no encontrada —')) + '</td><td class="n">' + (['definitivo', 'obligaciones', 'pagos'].includes(k) ? totalDe(s.columnas[k]) : '') + '</td></tr>').join('') +
              '</tbody></table></div><p class="help small">Si una columna no es la correcta, cámbiala y pulsa «Leer de nuevo». La elección se recuerda para las próximas cargas.</p>' +
              '<div class="row"><button class="b sm" data-a="releer">Leer de nuevo con estas columnas</button></div>';
            }
          }
          res.innerHTML = '<div class="msg ok">Archivo leído: ' + esc(det) + '</div>' + s.avisos.map((a) => '<div class="msg warn">' + esc(a) + '</div>').join('') + extra +
            '<div class="row" style="margin-top:8px">' + (s.puedeCrearFicha ? '<button class="b pri" data-a="confirmar" data-crear="1">Crear la ficha desde este presupuesto y guardar</button>' : '<button class="b pri" data-a="confirmar">Guardar en el banco</button>') + '<button class="b" data-a="descartar">Descartar</button></div>';
          res.querySelectorAll('button[data-a]').forEach((b) => {
            b.onclick = async () => {
              if (b.dataset.a === 'releer') {
                const cols = Object.assign({}, s.columnas);
                res.querySelectorAll('[data-col]').forEach((sel) => { cols[sel.dataset.col] = sel.value; });
                f.columnas.value = JSON.stringify(cols);
                await api('/api/imports/' + r.id + '/descartar', { method: 'POST' }).catch(() => {});
                f.requestSubmit(); return;
              }
              try {
                const body = tipo === 'piip' ? { crearFichas: !!(f.crearFichas && f.crearFichas.checked) } : (tipo === 'ejecucion' || tipo === 'presupuesto') ? { vigencia: f.vigencia.value || (s.corte && s.corte.vigencia), mes: f.mes.value || (s.corte && s.corte.mes), crearFicha: !!b.dataset.crear } : undefined;
                const out = await api('/api/imports/' + r.id + '/' + b.dataset.a, { method: 'POST', body });
                if (b.dataset.a === 'confirmar' && tipo === 'presupuesto') msg(res, 'ok', (out.fichaCreada ? 'Ficha creada desde el presupuesto. ' : '') + 'Guardado el corte ' + out.periodo + ': ' + out.aplicado.registros + ' registros actividad × fuente (' + out.aplicado.creadas + ' nuevos, ' + out.aplicado.actualizadas + ' actualizados) con su valor definitivo. Quedan pendientes de visto bueno.');
                else if (b.dataset.a === 'confirmar' && tipo === 'ejecucion') msg(res, 'ok', 'Guardado el corte ' + out.periodo + '. ' + (out.aplicado.formato === 'rubro' ? out.aplicado.registros + ' registros actividad × fuente actualizados en ' + out.aplicado.proyectos + ' proyectos (' + out.aplicado.creados + ' nuevos; ' + out.aplicado.exactos + ' productos con una sola actividad, ' + out.aplicado.prorrateados + ' repartidos por costo vigente PIIP).' + (out.aplicado.sinProducto.length ? ' ' + out.aplicado.sinProducto.length + ' producto(s) del reporte no están en las fichas.' : '') + (out.aplicado.sinProyecto.length ? ' ' + out.aplicado.sinProyecto.length + ' BPIN sin ficha.' : '') : out.aplicado.formato === 'fuente' ? 'Prorrateo aplicado a ' + out.aplicado.registros + ' registros actividad × fuente de ' + out.aplicado.fuentes + ' fuentes.' + (out.aplicado.sinRegistros.length ? ' ' + out.aplicado.sinRegistros.length + ' fuente(s) sin registros en el banco.' : '') + (out.aplicado.difDefinitivo.length ? ' ' + out.aplicado.difDefinitivo.length + ' fuente(s) con definitivo distinto al del reporte.' : '') : out.aplicado.formato === 'producto' ? 'Se actualizaron ' + out.aplicado.actualizadas + ' de ' + out.aplicado.fuentes + ' productos del banco con código de catálogo.' : 'Se vincularon solos ' + (out.aplicado.vinculadasAuto || 0) + ' registros actividad × fuente a su elemento PEP' + (out.aplicado.creadasAuto ? ' (y se crearon ' + out.aplicado.creadasAuto + ')' : '') + '; se actualizaron ' + out.aplicado.actualizadas + ' con valores reales' + (out.aplicado.prorrateoRetirado ? ' y se retiró el prorrateo de ese mes en esos proyectos' : '') + '.' + (out.aplicado.sinActividad && out.aplicado.sinActividad.length ? ' ' + out.aplicado.sinActividad.length + ' elemento(s) PEP sin actividad parecida en la ficha.' : '')) + ' Quedan pendientes de visto bueno.');
                else if (b.dataset.a === 'confirmar' && tipo === 'piip' && out.fichas) msg(res, 'ok', 'Guardado ' + out.periodo + '. Fichas: ' + out.fichas.creadas + ' creadas y ' + out.fichas.completadas + ' completadas (' + out.fichas.productosNuevos + ' productos y ' + out.fichas.actividadesNuevas + ' actividades nuevas).' + (out.homologacion ? ' Homologados ' + out.homologacion.homologados + ' productos con su meta.' : ''));
                else if (b.dataset.a === 'confirmar' && tipo === 'pdt') msg(res, 'ok', 'Guardado el PDT (' + out.aplicado.metas + ' metas). Homologados ' + out.aplicado.homologados + ' de ' + out.aplicado.productos + ' productos' + (out.aplicado.soloTranscripcion ? '; ' + out.aplicado.soloTranscripcion + ' solo con transcripción' : '') + (out.aplicado.ambiguos ? '; ' + out.aplicado.ambiguos + ' con varias metas posibles (revisar a mano)' : '') + '.');
                else msg(res, 'ok', b.dataset.a === 'confirmar' ? 'Guardado. Ya puede verlo en el tablero.' : 'Descartado.');
                f.reset(); if (f.columnas) f.columnas.value = '';
              } catch (er) { msg(res, 'bad', er.message); }
            };
          });
        } catch (er) { msg(res, 'bad', er.message); }
        btn.disabled = false;
      };
    });
  }

  async function vHistorial() {
    const L = await api('/api/imports');
    $main.innerHTML = head('Cargar datos', 'Historial de cargas') + '<div class="tw"><table><thead><tr><th>#</th><th>Tipo</th><th>Archivo</th><th>Periodo / corte</th><th>Estado</th><th>Cargado por</th><th>Fecha</th><th>SHA-256</th></tr></thead><tbody>' +
      (L.length ? L.map((i) => '<tr><td>' + i.id + '</td><td>' + (({ anexo: 'Anexo 1', piip: 'PIIP', ejecucion: 'Ejecución presupuestal', presupuesto: 'Presupuesto detallado', pdt: 'PDT' })[i.tipo] || i.tipo) + '</td><td>' + esc(i.archivo) + '</td><td>' + esc(i.periodo || '—') + '</td><td><span class="pill ' + (i.estado === 'guardado' ? 'ok' : i.estado === 'descartado' ? '' : 'warn') + '">' + esc(i.estado) + '</span></td><td>' + esc(i.importado_por) + '</td><td class="small">' + fecha(i.importado_en) + '</td><td class="small mut" title="' + esc(i.sha256) + '">' + esc(i.sha256.slice(0, 12)) + '…</td></tr>').join('') : '<tr><td colspan="8" class="mut">Sin cargas.</td></tr>') +
      '</tbody></table></div>';
  }

  async function vUsuarios() {
    const { usuarios, roles } = await api('/api/usuarios');
    $main.innerHTML = head('Administración', 'Usuarios del municipio') + '<div class="tw"><table><thead><tr><th>Nombre</th><th>Correo</th><th>Dependencia</th><th>Roles</th><th>Último acceso</th><th>Estado</th><th></th></tr></thead><tbody>' +
      usuarios.map((u) => '<tr><td>' + esc(u.nombre) + '</td><td>' + esc(u.email) + '</td><td>' + esc(u.dependencia) + '</td><td>' + u.roles.map((r) => '<span class="pill">' + esc(roles[r] || r) + '</span>').join('') + '</td><td class="small">' + fecha(u.ultimo_acceso) + '</td><td>' + (u.activo ? '<span class="pill ok">Activo</span>' : '<span class="pill bad">Inactivo</span>') + '</td><td>' + (u.id === YO.user.id ? '' : '<button class="b sm" data-u="' + u.id + '" data-v="' + (u.activo ? 0 : 1) + '">' + (u.activo ? 'Inactivar' : 'Activar') + '</button>') + '</td></tr>').join('') +
      '</tbody></table></div><div class="card" style="max-width:560px"><h2>Nuevo usuario</h2><form id="fu">' +
      '<label>Nombre<input type="text" name="nombre" required></label><label>Correo institucional<input type="email" name="email" required></label>' +
      '<label>Cargo<input type="text" name="cargo"></label><label>Dependencia (obligatoria para Secretaría sectorial)<input type="text" name="dependencia"></label>' +
      '<fieldset style="border:1px solid var(--line);border-radius:8px;margin:0 0 10px"><legend class="small">Roles</legend>' + Object.entries(roles).map(([k, v]) => '<label style="display:inline-block;margin-right:12px"><input type="checkbox" name="roles" value="' + k + '"> ' + esc(v) + '</label>').join('') + '</fieldset>' +
      '<div id="mu"></div><button class="b pri">Crear usuario</button></form></div>';
    $main.querySelectorAll('button[data-u]').forEach((b) => { b.onclick = async () => { try { await api('/api/usuarios/' + b.dataset.u + '/activo', { method: 'POST', body: { activo: b.dataset.v === '1' } }); vUsuarios(); } catch (e) { alert(e.message); } }; });
    document.getElementById('fu').onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(e.target), mu = document.getElementById('mu');
      try {
        const r = await api('/api/usuarios', { method: 'POST', body: { nombre: fd.get('nombre'), email: fd.get('email'), cargo: fd.get('cargo'), dependencia: fd.get('dependencia'), roles: fd.getAll('roles') } });
        await vUsuarios();
        document.getElementById('mu').innerHTML = '<div class="msg ok">Usuario ' + esc(r.email) + ' creado. Contraseña temporal (se muestra una sola vez; entréguela por un canal seguro): <code>' + esc(r.passwordTemporal) + '</code></div>';
      } catch (er) { msg(mu, 'bad', er.message); }
    };
  }

  async function vAuditoria() {
    const L = await api('/api/auditoria');
    $main.innerHTML = head('Control', 'Bitácora de auditoría', 'Registro de solo inserción: no se puede modificar ni borrar. Últimos 500 eventos.') + '<div class="tw"><table><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Objeto</th><th>Detalle</th><th>IP</th></tr></thead><tbody>' +
      L.map((a) => '<tr><td class="small">' + fecha(a.creado_en) + '</td><td>' + esc(a.user_email || '—') + '</td><td><code>' + esc(a.accion) + '</code></td><td>' + esc(a.entidad ? a.entidad + ' #' + a.entidad_id : '') + '</td><td class="small mut">' + esc((a.detalle_json || '').slice(0, 200)) + '</td><td class="small">' + esc(a.ip || '') + '</td></tr>').join('') +
      '</tbody></table></div>';
  }

  // ---------- PROYECTOS: lista, ficha y árbol de problemas (como en el prototipo) ----------
  const PF = { chip: 'all', q: '', linea: '' };   // filtros de la lista
  let FICHA = null, TAB = 'resumen', DRAFT = null;

  const opciones = (lista, actual, vacio) => (vacio ? '<option value="">—</option>' : '') + lista.map((x) => { const [v, t] = Array.isArray(x) ? x : [x, x]; return '<option value="' + esc(v) + '"' + (String(actual || '') === String(v) ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('');
  const pillEstado = (e) => '<span class="pill ' + ({ 'En formulación': 'warn', Registrado: '', Viabilizado: 'ok', Aprobado: 'ok', 'En ejecución': 'ok', Terminado: 'na' }[e] ?? '') + '">' + esc(e) + '</span>';
  const toastMsg = (el, tipo, t) => { msg(el, tipo, t); if (tipo === 'ok') setTimeout(() => { if (el.textContent.includes(t)) el.innerHTML = ''; }, 3500); };

  async function vProyectos() {
    FICHA = null; DRAFT = null;
    const L = await api('/api/proyectos');
    const lineas = L.lineas || {};
    const q = PF.q.toLowerCase();
    const vis = L.proyectos.filter((p) => {
      if (PF.linea && String(p.linea) !== PF.linea) return false;
      if (PF.chip === 'form' && p.estado !== 'En formulación') return false;
      if (PF.chip === 'notree' && p.tieneArbol) return false;
      if (PF.chip === 'mias' && !p.puedeEditar) return false;
      return !q || p.nombre.toLowerCase().includes(q) || p.bpin.includes(q) || (p.codigoBanco || '').toLowerCase().includes(q) || (p.codigoPi || '').toLowerCase().includes(q);
    });
    CUENTA.proyectos = L.proyectos.length; pintarNav('proyectos');
    let h = head('Banco de proyectos', 'Proyectos',
      'Cada proyecto tiene su ficha con datos básicos, árbol de problemas (problema, causas y efectos), metas del plan que atiende y seguimiento.' +
      (L.alcance && L.alcance !== 'municipio' ? ' <b>Tú registras y editas los proyectos de: ' + esc(L.alcance) + '.</b>' : ''),
      L.puedeCrear ? '<button type="button" class="b" id="mgaP">Importar desde MGA (XML)</button><button type="button" class="b pri" id="nuevoP">Nuevo proyecto</button>' : '');
    h += '<div id="formNuevo"></div>';
    if (L.proyectos.length) {
      h += '<div class="filters">' + [['all', 'Todos'], ['form', 'En formulación'], ['notree', 'Sin árbol de problemas']].concat(L.alcance !== 'municipio' ? [['mias', 'De mi dependencia']] : [])
        .map(([k, t]) => '<button type="button" class="chip" data-chip="' + k + '" aria-pressed="' + (PF.chip === k) + '">' + t + '</button>').join('') +
        (Object.keys(lineas).length ? '<select id="fLinea" aria-label="Línea estratégica"><option value="">Todas las líneas</option>' + Object.keys(lineas).map((k) => '<option value="' + esc(k) + '"' + (PF.linea === k ? ' selected' : '') + '>' + esc(k + '. ' + lineas[k]) + '</option>').join('') + '</select>' : '') +
        '<input type="search" id="fQ" placeholder="Buscar por nombre, PI o BPIN" value="' + esc(PF.q) + '" aria-label="Buscar proyecto"></div>' +
        '<p class="help">' + vis.length + ' de ' + L.proyectos.length + ' proyectos</p><div class="plist">' +
        vis.map((p) => '<button type="button" class="prow" data-p="' + p.id + '"><div class="pn"><b>' + esc(p.nombre) + '</b><span>' + (p.codigoBanco ? esc(p.codigoBanco) + ' · ' : '') + (p.bpin ? 'BPIN ' + esc(p.bpin) : 'Sin BPIN') + (p.dependencia ? ' · ' + esc(p.dependencia) : '') + '</span></div>' +
          '<div class="mc hide"><span>Línea</span><b>' + esc(p.linea ? p.linea + '. ' + (lineas[p.linea] || '') : '—') + '</b></div>' +
          '<div class="mc hide"><span>Árbol de problemas</span><b>' + (p.tieneArbol ? 'Construido' : '<span class="mut">Pendiente</span>') + '</b></div>' +
          '<div>' + pillEstado(p.estado) + '</div></button>').join('') + '</div>';
    } else if (!L.pendientes.length) {
      h += '<div class="empty"><b>Aún no hay proyectos en el banco</b><span>' + (L.puedeCrear ? 'Registra el primero con el botón Nuevo proyecto.' : 'Planeación o las secretarías los registrarán aquí.') + '</span></div>';
    }
    if (L.puedeCrear && L.pendientes.length) {
      h += '<section class="card"><div class="row spread"><h2>Proyectos del Anexo 1 sin ficha (' + L.pendientes.length + ')</h2><span class="help">Vienen en la hoja Proyectos del Anexo 1 cargado</span></div><div class="tw"><table><thead><tr><th>BPIN</th><th>Proyecto</th><th>Sector</th><th>Responsable</th><th></th></tr></thead><tbody>' +
        L.pendientes.map((x, i) => '<tr><td class="n">' + esc(x.bpin) + '</td><td>' + esc(x.nombre) + '</td><td>' + esc(x.sector) + '</td><td>' + esc(x.responsable) + '</td><td><button type="button" class="b sm" data-pend="' + i + '">Crear ficha</button></td></tr>').join('') +
        '</tbody></table></div><div id="mPend"></div></section>';
    }
    $main.innerHTML = h;
    if (ABRIR) { const accion = ABRIR; ABRIR = null; setTimeout(() => { const btn = document.getElementById(accion === 'mga' ? 'mgaP' : 'nuevoP'); if (btn) btn.click(); }, 0); }

    $main.querySelectorAll('[data-chip]').forEach((b) => { b.onclick = () => { PF.chip = b.dataset.chip; vProyectos(); }; });
    const fl = document.getElementById('fLinea'); if (fl) fl.onchange = () => { PF.linea = fl.value; vProyectos(); };
    const fq = document.getElementById('fQ'); if (fq) fq.oninput = () => { PF.q = fq.value; clearTimeout(fq._t); fq._t = setTimeout(() => { vProyectos().then(() => { const n = document.getElementById('fQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }); }, 250); };
    $main.querySelectorAll('[data-p]').forEach((b) => { b.onclick = () => abrirFicha(b.dataset.p, 'resumen'); });
    $main.querySelectorAll('[data-pend]').forEach((b) => {
      b.onclick = async () => {
        const x = L.pendientes[+b.dataset.pend];
        try {
          const p = await api('/api/proyectos', { method: 'POST', body: { nombre: x.nombre, bpin: x.bpin, sector: x.sector, linea: x.linea, responsable: x.responsable, territorio: L.territorios.includes(x.territorio) ? x.territorio : '', origen: 'Anexo 1' } });
          abrirFicha(p.id, 'resumen', 'Ficha creada desde el Anexo 1. Completa los datos y el árbol de problemas.');
        } catch (e) { msg(document.getElementById('mPend'), 'bad', e.message); }
      };
    });
    const mb = document.getElementById('mgaP');
    if (mb) mb.onclick = () => {
      const box = document.getElementById('formNuevo');
      box.innerHTML = '<section class="card"><div class="row spread"><h2>Importar ficha desde la MGA</h2><button type="button" class="b sm ghost" id="cancMga">Cancelar</button></div>' +
        '<p class="help">Sube el XML de resumen del proyecto exportado de la MGA Web (ProjectSummary.xml). Se toman el nombre, BPIN, sector, objetivo, poblaciones, localización, el árbol de problemas y los productos. Primero verás una vista previa; nada se guarda hasta que confirmes.</p>' +
        '<form id="fMga" class="drop"><strong>Archivo XML de la MGA</strong><input type="file" name="archivo" accept=".xml" required><button class="b pri">Leer XML</button></form><div id="mMga"></div><div id="prevMga"></div></section>';
      document.getElementById('cancMga').onclick = () => { box.innerHTML = ''; };
      document.getElementById('fMga').onsubmit = async (e) => {
        e.preventDefault();
        const m = document.getElementById('mMga'), pv = document.getElementById('prevMga');
        msg(m, 'ok', 'Leyendo…'); pv.innerHTML = '';
        try {
          const r = await api('/api/proyectos/mga/leer', { method: 'POST', form: new FormData(e.target) });
          const d = r.datos, i = r.info;
          m.innerHTML = r.avisos.map((a) => '<div class="msg warn">' + esc(a) + '</div>').join('');
          pv.innerHTML = '<h3>' + esc(d.nombre) + '</h3><dl class="kv">' +
            [['BPIN', d.bpin || '—'], ['Sector', d.sector], ['Programa', i.programa], ['Fase MGA', i.fase], ['Entidad', i.entidad + (i.entidadDane ? ' (' + i.entidadDane + ')' : '')],
             ['Objetivo general', d.objetivo], ['Población afectada', d.pobAfectada], ['Población objetivo', d.pobObjetivo], ['Territorio', d.territorio || '—'],
             ['Costo (suma de actividades MGA)', d.costoTotal ? money(d.costoTotal) : '—'], ['Alternativa seleccionada', i.alternativa]]
              .map(([k, v]) => '<dt>' + esc(k) + '</dt><dd>' + esc(v || '—') + '</dd>').join('') + '</dl>' +
            (r.arbol.problema ? '<h3 class="lab">Árbol de problemas (' + r.arbol.causas.length + ' causas directas, ' + r.arbol.efectos.length + ' efectos directos)</h3>' + arbolHtml(r.arbol) : '') +
            (r.productos.length ? '<h3 class="lab">Productos (' + r.productos.length + ')</h3>' + tablaProductos(r.productos) : '') +
            '<div class="row" style="margin-top:12px">' +
            (r.existente ? (r.existente.puedeEditar ? '<button type="button" class="b pri" id="aplMga">Actualizar la ficha existente</button>' : '<span class="msg bad">La ficha existente es de otra dependencia; pide a Planeación que la actualice.</span>')
              : '<button type="button" class="b pri" id="aplMga">Crear ficha del proyecto</button>') + '</div>';
          const ap = document.getElementById('aplMga');
          if (ap) ap.onclick = async () => {
            ap.disabled = true;
            try {
              const p = await api('/api/proyectos/mga/aplicar', { method: 'POST', body: { id: r.existente ? r.existente.id : undefined, datos: d, arbol: r.arbol, productos: r.productos } });
              abrirFicha(p.id, 'resumen', r.existente ? 'Ficha actualizada con el XML de la MGA.' : 'Ficha creada desde el XML de la MGA, con su árbol de problemas y productos.');
            } catch (er) { msg(m, 'bad', er.message); ap.disabled = false; }
          };
        } catch (er) { msg(m, 'bad', er.message); }
      };
    };
    const nb = document.getElementById('nuevoP');
    if (nb) nb.onclick = () => {
      const box = document.getElementById('formNuevo');
      box.innerHTML = '<form class="card" id="fNuevo"><div class="row spread"><h2>Nuevo proyecto</h2><button type="button" class="b sm ghost" id="cancNuevo">Cancelar</button></div><div class="form">' +
        '<label class="full">Nombre del proyecto<input type="text" name="nombre" required maxlength="300" placeholder="Verbo + objeto + localización, como en la MGA"></label>' +
        '<label>BPIN (si ya lo tiene)<input type="text" name="bpin" inputmode="numeric" maxlength="15"></label>' +
        '<label>Sector<input type="text" name="sector" maxlength="120"></label>' +
        (Object.keys(lineas).length ? '<label>Línea estratégica PDM<select name="linea">' + opciones(Object.keys(lineas).map((k) => [k, k + '. ' + lineas[k]]), '', true) + '</select></label>' : '') +
        (L.alcance === 'municipio' ? '<label>Dependencia (secretaría dueña)<input type="text" name="dependencia" maxlength="120"></label>' : '<label>Dependencia<input type="text" value="' + esc(L.alcance) + '" readonly></label>') +
        '</div><div id="mNuevo"></div><div><button class="b pri">Crear y abrir ficha</button></div></form>';
      document.getElementById('cancNuevo').onclick = () => { box.innerHTML = ''; };
      document.getElementById('fNuevo').onsubmit = async (e) => {
        e.preventDefault();
        try { const p = await api('/api/proyectos', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) }); abrirFicha(p.id, 'resumen', 'Proyecto creado. Completa sus datos.'); }
        catch (er) { msg(document.getElementById('mNuevo'), 'bad', er.message); }
      };
      box.querySelector('input[name=nombre]').focus();
    };
  }

  async function abrirFicha(id, tab, aviso) {
    TAB = tab || TAB; DRAFT = null;
    FICHA = await api(qv('/api/proyectos/' + id));
    pintarNav('proyectos');
    pintarFicha(aviso);
    window.scrollTo(0, 0);
  }

  function pintarFicha(aviso) {
    const F = FICHA, p = F.proyecto, ed = F.permisos.editar, lineas = F.lineas || {};
    const nProd = (F.cadena && F.cadena.productos.length) || 0;
    const tabs = [['resumen', 'Resumen'], ['cadena', 'Productos y actividades (' + nProd + ')'], ['problema', 'Problema, causas y efectos'], ['metas', 'Metas del plan (' + F.metas.length + ')'], ['seguimiento', 'Seguimiento'], ['contratacion', 'Contratación'], ['vobo', 'Visto bueno']];
    let h = '<div class="row"><button type="button" class="b ghost sm" id="volver">← Volver a proyectos</button></div>' +
      head((p.codigoBanco ? p.codigoBanco + ' · ' : '') + (p.bpin ? 'BPIN ' + p.bpin : 'Proyecto sin BPIN'), p.nombre, esc([p.sector, p.dependencia].filter(Boolean).join(' · ')),
        F.permisos.estadosPermitidos.length && (ed || F.permisos.viabilizar)
          ? '<select id="pEstado" aria-label="Estado del proyecto" style="width:auto">' + opciones(F.permisos.estadosPermitidos.includes(p.estado) ? F.permisos.estadosPermitidos : [p.estado].concat(F.permisos.estadosPermitidos), p.estado) + '</select>'
          : pillEstado(p.estado));
    h += insigniasVobo(F.vobo);
    h += '<div id="mFicha">' + (aviso ? '<div class="msg ok">' + esc(aviso) + '</div>' : '') + (!ed ? '<div class="msg">Solo lectura: puedes consultar esta ficha; la edita la dependencia dueña o Planeación.</div>' : '') + '</div>';
    h += '<div class="tabs" role="tablist">' + tabs.map(([k, t]) => '<button type="button" class="tab" role="tab" data-tab="' + k + '" aria-selected="' + (TAB === k) + '">' + esc(t) + '</button>').join('') + '</div>';

    if (TAB === 'resumen') {
      const b = F.banco, x = F.piip, e = F.ejecucionBanco;
      // Con Anexo 1 (municipio) se muestran sus cifras; si no (gobernación, Z080), la ejecución registrada en el banco
      h += '<section class="kpis">' + (b
        ? kpi('Presupuesto definitivo ' + F.vigencia, b.pd ? short(b.pd) : '—', 'Fuente: Anexo 1') +
          kpi('Compromisos ' + F.vigencia, short(b.comp), b.pd ? pct(b.comp / b.pd) + ' · pagos ' + short(b.pag) : '')
        : kpi('Compromisos', e && e.corte ? short(e.compromisos) : '—', e && e.corte ? pct(e.definitivo ? e.compromisos / e.definitivo : null) + ' del definitivo · ' + e.corte : 'Sin ejecución registrada') +
          kpi('Obligaciones / pagos', e && e.corte ? short(e.obligaciones) : '—', e && e.corte ? pct(e.definitivo ? e.obligaciones / e.definitivo : null) + ' · pagos ' + short(e.pagos) : '')) +
        (x || b ? kpi('Obligado según PIIP', x ? short(x.obl) : '—', x ? pct(x.pct) + ' de ' + short(x.vig) + ' vigente' : 'Sin reporte PIIP') : '') +
        kpiDefinitivo(F) +
        kpi('Costo total (MGA)', p.costoTotal ? short(p.costoTotal) : '—', ({ 'Anexo 1': 'Ficha creada desde el Anexo 1', 'MGA (XML)': 'Suma de actividades de la MGA' })[p.origen] || 'Registro manual') + '</section>';
      const dis = ed ? '' : ' disabled';
      h += '<form class="card" id="fBasic"><div class="row spread"><h2>Datos básicos</h2>' + (ed ? '<button class="b sm pri">Guardar cambios</button>' : '') + '</div><div class="form">' +
        '<label class="full">Nombre del proyecto<input type="text" name="nombre" value="' + esc(p.nombre) + '" required maxlength="300"' + dis + '></label>' +
        '<label>PI del banco (código del proyecto)<input type="text" value="' + esc(p.codigoBanco) + '" readonly></label>' +
        '<label>BPIN<input type="text" name="bpin" value="' + esc(p.bpin) + '" inputmode="numeric" maxlength="15"' + dis + '></label>' +
        '<label>PI externo (sistema financiero u otro, referencia)<input type="text" name="codigoPi" value="' + esc(p.codigoPi) + '" maxlength="40"' + dis + '></label>' +
        '<label>Sector<input type="text" name="sector" value="' + esc(p.sector) + '" maxlength="120"' + dis + '></label>' +
        '<label>Línea estratégica PDM<select name="linea"' + dis + '>' + opciones(Object.keys(lineas).map((k) => [k, k + '. ' + lineas[k]]).concat(p.linea && !lineas[p.linea] ? [[p.linea, p.linea]] : []), p.linea, true) + '</select></label>' +
        '<label>Dependencia<input type="text" name="dependencia" value="' + esc(p.dependencia) + '" maxlength="120"' + (F.permisos.viabilizar && ed ? '' : ' readonly') + '></label>' +
        '<label>Responsable<input type="text" name="responsable" value="' + esc(p.responsable) + '" maxlength="160"' + dis + '></label>' +
        '<label>Territorio<select name="territorio"' + dis + '>' + opciones(F.territorios, p.territorio, true) + '</select></label>' +
        '<label>Costo total (MGA)<input type="text" name="costoTotal" value="' + esc(p.costoTotal != null ? Math.round(p.costoTotal).toLocaleString('es-CO') : '') + '" inputmode="decimal"' + dis + '></label>' +
        '<label class="full">Objetivo general<textarea name="objetivo" rows="2" maxlength="2000"' + dis + '>' + esc(p.objetivo) + '</textarea></label>' +
        '<label>Población afectada<input type="text" name="pobAfectada" value="' + esc(p.pobAfectada) + '" maxlength="300"' + dis + '></label>' +
        '<label>Población objetivo<input type="text" name="pobObjetivo" value="' + esc(p.pobObjetivo) + '" maxlength="300"' + dis + '></label>' +
        '</div>' + (nProd ? '<p class="help">Este proyecto tiene ' + nProd + ' producto(s) de la MGA: ver la pestaña «Productos y actividades».</p>' : '') + '<p class="help small">Origen: ' + esc(p.origen) + ' · Actualizado ' + fecha(p.actualizadoEn) + (p.actualizadoPor ? ' por ' + esc(p.actualizadoPor) : '') + '. Cada cambio queda en la bitácora de auditoría.</p></form>';
      if (F.permisos.eliminar) h += '<section class="card"><h2>Zona de riesgo</h2><div class="row"><button type="button" class="b danger sm" id="delP">Eliminar proyecto del banco</button><span id="delBox"></span></div></section>';
    }

    if (TAB === 'cadena') h += vistaCadena();
    if (TAB === 'vobo') h += vistaVobo();
    if (TAB === 'contratacion') h += '<div id="tabCont"><p class="help">Cargando contratos…</p></div>';
    if (TAB === 'problema') h += vistaArbol(p, ed);

    if (TAB === 'metas') {
      h += '<section class="card"><h2>Metas del plan de desarrollo que atiende</h2>' + (F.metas.length
        ? '<div class="tw"><table><thead><tr><th>Meta de producto</th><th>Vínculo</th><th class="n">Meta cuatrienio</th><th class="n">Programado ' + F.vigencia + '</th><th class="n">Inversión programada ' + F.vigencia + '</th><th class="n">Definitivo del proyecto</th><th class="n">Compromisos · obligaciones</th><th class="n">% financiero</th><th>Estado</th></tr></thead><tbody>' +
          F.metas.map((m) => { const e = m.ej; const fin = e && e.compromisos != null && m.i26 ? e.compromisos / m.i26 : m.fin26;
            return '<tr><td>' + esc(m.m) + '<br><small class="mut">' + esc([m.c, m.i, m.r].filter(Boolean).join(' · ')) + '</small></td><td class="small">' + esc(m.vinculo) + '</td><td class="n">' + esc(m.mc != null ? (+m.mc).toLocaleString('es-CO') : '—') + '</td>' +
              '<td class="n">' + (m.sinProgramacion ? '<span class="mut">sin programación</span>' : esc(m.p26 ?? '—') + (m.a26 != null ? ' / ' + esc(m.a26) : '')) + '</td><td class="n">' + (m.i26 ? short(m.i26) : '—') + '</td><td class="n">' + (e ? short(e.definitivo) : '—') + '</td>' +
              '<td class="n">' + (e && e.corte ? short(e.compromisos) + ' · ' + short(e.obligaciones) + '<br><small class="mut">' + esc(e.corte) + '</small>' : '—') + '</td><td class="n">' + pct(fin) + '</td>' +
              '<td>' + (m.sinProgramacion ? '<span class="pill">Sin avance registrado</span>' : m.rez ? '<span class="pill bad">Rezagada</span>' : '<span class="pill ok">Al día</span>') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
          '<p class="help small">Vigencia ' + F.vigencia + '. % financiero = compromisos del proyecto ÷ inversión programada para la meta en esa vigencia.</p>'
        : '<p class="help">Este proyecto aún no está vinculado a metas del plan: homologa sus productos en la pestaña «Productos y actividades»' + (p.bpin ? ' (o el plan trae el BPIN ' + esc(p.bpin) + ' en la columna «Proyectos BPPIM» del Anexo 1)' : '') + '.</p>') + '</section>';
    }

    if (TAB === 'seguimiento') {
      const x = F.piip;
      if (!x) h += '<section class="card"><h2>Seguimiento PIIP</h2><p class="help">No hay datos de este proyecto en el último reporte PIIP cargado' + (p.bpin ? '' : ' (el proyecto no tiene BPIN)') + '.</p></section>';
      else h += '<section class="card"><div class="row spread"><h2>Ejecución según PIIP · ' + esc(x.periodoNombre) + '</h2><span class="help">Obligado ' + short(x.obl) + ' de ' + short(x.vig) + ' (' + pct(x.pct) + ') · avance físico ' + pct(x.fis) + '</span></div>' +
        '<div class="tw"><table><thead><tr><th>Actividad</th><th class="n">Vigente</th><th class="n">Obligado acum.</th><th class="n">Obligado del mes</th><th class="n">%</th></tr></thead><tbody>' +
        x.acts.slice().sort((a, b) => b.vig - a.vig).map((a) => '<tr><td>' + esc(a.n) + '</td><td class="n">' + money(a.vig) + '</td><td class="n">' + money(a.obl) + '</td><td class="n">' + (a.mes == null ? '—' : money(a.mes)) + '</td><td class="n">' + pct(a.vig ? a.obl / a.vig : null) + '</td></tr>').join('') + '</tbody></table></div>' +
        '<div class="tw"><table><thead><tr><th>Indicador</th><th class="n">Meta vigencia</th><th class="n">Avance</th><th class="n">%</th></tr></thead><tbody>' +
        x.inds.map((i) => '<tr><td>' + esc(i.n) + '<br><small class="mut">' + esc(i.i) + '</small></td><td class="n">' + esc(i.meta) + '</td><td class="n">' + esc(i.av) + '</td><td class="n">' + pct(i.meta > 0 ? i.av / i.meta : null) + '</td></tr>').join('') + '</tbody></table></div></section>';
      h += '<section class="card"><h2>Bitácora de seguimiento</h2><textarea id="pBit" rows="5" maxlength="10000" placeholder="Compromisos, alertas, visitas, próximos pasos…"' + (ed ? '' : ' disabled') + '>' + esc(p.bitacora) + '</textarea>' + (ed ? '<div class="row"><button type="button" class="b sm" id="saveBit">Guardar bitácora</button></div>' : '') + '</section>';
    }
    $main.innerHTML = h;
    enlazarFicha();
  }

  // --- Árbol de problemas ---
  function arbolHtml(tr) {
    const efInd = [], caInd = [];
    tr.efectos.forEach((e) => (e.ind || []).forEach((i) => i && efInd.push(i)));
    tr.causas.forEach((c) => (c.ind || []).forEach((i) => i && caInd.push(i)));
    let h = '<div class="tree">';
    if (efInd.length) h += '<div class="tier">' + efInd.map((i) => '<div class="node ef ind"><small>Efecto indirecto</small>' + esc(i) + '</div>').join('') + '</div><div class="connector">▲</div>';
    h += '<div class="tier">' + tr.efectos.filter((e) => e.t).map((e) => '<div class="node ef"><small>Efecto directo</small>' + esc(e.t) + '</div>').join('') + '</div><div class="connector">▲</div>';
    h += '<div class="node prob"><small>Problema central</small>' + esc(tr.problema) + '</div><div class="connector">▲</div>';
    h += '<div class="tier">' + tr.causas.filter((c) => c.t).map((c) => '<div class="node ca"><small>Causa directa</small>' + esc(c.t) + '</div>').join('') + '</div>';
    if (caInd.length) h += '<div class="connector">▲</div><div class="tier">' + caInd.map((i) => '<div class="node ca ind"><small>Causa indirecta</small>' + esc(i) + '</div>').join('') + '</div>';
    return h + '</div>' + (tr.descripcion ? '<h3 class="lab">Descripción de la situación</h3><p class="help" style="white-space:pre-wrap">' + esc(tr.descripcion) + '</p>' : '');
  }
  const tablaProductos = (L) => '<div class="tw"><table><thead><tr><th>Producto (cadena de valor MGA)</th><th>Unidad</th><th class="n">Meta</th><th class="n">Costo actividades</th></tr></thead><tbody>' +
    L.map((x) => '<tr><td>' + esc(x.nombre) + (x.indicador ? '<br><small class="mut">' + esc(x.indicador) + '</small>' : '') + '</td><td>' + esc(x.unidad) + '</td><td class="n">' + esc((+x.meta).toLocaleString('es-CO')) + '</td><td class="n">' + money(x.costo) + '</td></tr>').join('') +
    '<tr><td colspan="3"><b>Total</b></td><td class="n"><b>' + money(L.reduce((s, x) => s + (+x.costo || 0), 0)) + '</b></td></tr></tbody></table></div>';
  const arbolVacio = () => ({ problema: '', descripcion: '', causas: [{ t: '', ind: [''] }], efectos: [{ t: '', ind: [''] }] });
  function vistaArbol(p, ed) {
    const tr = DRAFT || (p.arbol && p.arbol.problema ? p.arbol : null);
    if (!DRAFT) {
      if (!tr) return '<section class="card"><div class="empty"><b>Este proyecto aún no tiene árbol de problemas</b><span>Escribe el problema central y sus causas y efectos directos e indirectos.</span>' + (ed ? '<button type="button" class="b pri" id="editTree">Construir árbol</button>' : '') + '</div></section>';
      return '<section class="card"><div class="row spread"><h2>Árbol de problemas</h2>' + (ed ? '<button type="button" class="b sm" id="editTree">Editar</button>' : '') + '</div>' + arbolHtml(tr) + '</section>';
    }
    const grp = (kind, label, list) => '<div class="edgroup"><div class="row spread"><span class="lab">' + label + '</span><button type="button" class="b sm" data-t="addItem" data-kind="' + kind + '">+ ' + (kind === 'causas' ? 'Causa directa' : 'Efecto directo') + '</button></div>' +
      list.map((it, i) => '<div class="edrow"><textarea rows="1" data-tk="' + kind + '" data-i="' + i + '" placeholder="' + (kind === 'causas' ? 'Causa directa' : 'Efecto directo') + ' ' + (i + 1) + '">' + esc(it.t) + '</textarea><button type="button" class="b sm ghost" data-t="delItem" data-kind="' + kind + '" data-i="' + i + '" aria-label="Quitar">✕</button></div>' +
        '<div class="subs">' + it.ind.map((s, j) => '<div class="edrow"><textarea rows="1" data-tk="' + kind + '" data-i="' + i + '" data-j="' + j + '" placeholder="' + (kind === 'causas' ? 'Causa' : 'Efecto') + ' indirecta ' + (i + 1) + '.' + (j + 1) + '">' + esc(s) + '</textarea><button type="button" class="b sm ghost" data-t="delSub" data-kind="' + kind + '" data-i="' + i + '" data-j="' + j + '" aria-label="Quitar">✕</button></div>').join('') +
        '<div><button type="button" class="b sm ghost" data-t="addSub" data-kind="' + kind + '" data-i="' + i + '">+ indirecta</button></div></div>').join('') + '</div>';
    return '<section class="card"><div class="row spread"><h2>Editar árbol de problemas</h2><div class="row"><button type="button" class="b sm" id="cancTree">Cancelar</button><button type="button" class="b pri sm" id="saveTree">Guardar árbol</button></div></div><div id="mTree"></div>' +
      '<div class="editor"><label>Problema central<textarea id="tProb" rows="2" placeholder="Situación negativa que afecta a la población">' + esc(tr.problema) + '</textarea></label>' +
      '<label>Descripción de la situación existente<textarea id="tDesc" rows="3">' + esc(tr.descripcion || '') + '</textarea></label>' +
      '<div class="grid2">' + grp('causas', 'Causas', tr.causas) + grp('efectos', 'Efectos', tr.efectos) + '</div></div></section>';
  }
  function leerArbol() {
    const t = DRAFT, pr = document.getElementById('tProb'), d = document.getElementById('tDesc');
    if (pr) t.problema = pr.value; if (d) t.descripcion = d.value;
    $main.querySelectorAll('textarea[data-tk]').forEach((el) => {
      const k = el.dataset.tk, i = +el.dataset.i, j = el.dataset.j;
      if (!t[k][i]) return; if (j == null) t[k][i].t = el.value; else t[k][i].ind[+j] = el.value;
    });
  }

  function enlazarFicha() {
    const F = FICHA, p = F.proyecto, mF = document.getElementById('mFicha');
    if (TAB === 'cadena') enlazarCadena();
    if (TAB === 'vobo') enlazarVobo(p.id, (t) => abrirFicha(p.id, 'vobo', t));
    if (TAB === 'contratacion') {
      const pintarTab = async () => { const box = document.getElementById('tabCont'); if (!box) return; box.innerHTML = await bloqueContratos(F); enlazarContratos(pintarTab); };
      CF.abierto = false; CF.editar = null; pintarTab();
    }
    document.getElementById('volver').onclick = () => ir('proyectos');
    $main.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { if (DRAFT && !confirm('Tienes cambios sin guardar en el árbol. ¿Salir sin guardar?')) return; DRAFT = null; TAB = b.dataset.tab; pintarFicha(); }; });
    const est = document.getElementById('pEstado');
    if (est) est.onchange = async () => {
      try { await api('/api/proyectos/' + p.id + '/estado', { method: 'POST', body: { estado: est.value } }); await abrirFicha(p.id, TAB, 'Estado actualizado a «' + est.value + '».'); }
      catch (e) { msg(mF, 'bad', e.message); est.value = p.estado; }
    };
    const fb = document.getElementById('fBasic');
    if (fb) fb.onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(fb));
      if (body.costoTotal) body.costoTotal = body.costoTotal.replace(/\./g, '').replace(',', '.');
      try { await api('/api/proyectos/' + p.id, { method: 'POST', body }); await abrirFicha(p.id, 'resumen', 'Datos guardados.'); }
      catch (er) { msg(mF, 'bad', er.message); window.scrollTo(0, 0); }
    };
    const del = document.getElementById('delP');
    if (del) del.onclick = () => {
      document.getElementById('delBox').innerHTML = '<span class="help">¿Eliminar «' + esc(p.nombre) + '»? Queda copia en la bitácora de auditoría.</span> <button type="button" class="b danger sm" id="delSi">Sí, eliminar</button> <button type="button" class="b sm" id="delNo">Cancelar</button>';
      document.getElementById('delNo').onclick = () => { document.getElementById('delBox').innerHTML = ''; };
      document.getElementById('delSi').onclick = async () => { try { await api('/api/proyectos/' + p.id + '/eliminar', { method: 'POST' }); ir('proyectos'); } catch (e) { msg(mF, 'bad', e.message); } };
    };
    const et = document.getElementById('editTree');
    if (et) et.onclick = () => {
      DRAFT = JSON.parse(JSON.stringify(p.arbol && p.arbol.problema ? p.arbol : arbolVacio()));
      ['causas', 'efectos'].forEach((k) => { if (!DRAFT[k].length) DRAFT[k] = [{ t: '', ind: [''] }]; DRAFT[k].forEach((c) => { if (!c.ind.length) c.ind = ['']; }); });
      pintarFicha(); document.getElementById('tProb').focus();
    };
    if (DRAFT) {
      $main.querySelectorAll('[data-t]').forEach((b) => {
        b.onclick = () => {
          leerArbol(); const k = b.dataset.kind, i = +b.dataset.i;
          if (b.dataset.t === 'addItem') DRAFT[k].push({ t: '', ind: [''] });
          if (b.dataset.t === 'delItem') DRAFT[k].splice(i, 1);
          if (b.dataset.t === 'addSub') DRAFT[k][i].ind.push('');
          if (b.dataset.t === 'delSub') DRAFT[k][i].ind.splice(+b.dataset.j, 1);
          pintarFicha();
        };
      });
      document.getElementById('cancTree').onclick = () => { DRAFT = null; pintarFicha(); };
      document.getElementById('saveTree').onclick = async () => {
        leerArbol();
        try { await api('/api/proyectos/' + p.id + '/arbol', { method: 'POST', body: { arbol: DRAFT } }); DRAFT = null; await abrirFicha(p.id, 'problema', 'Árbol de problemas guardado.'); }
        catch (e) { msg(document.getElementById('mTree'), 'bad', e.message); }
      };
    }
    const sb = document.getElementById('saveBit');
    if (sb) sb.onclick = async () => {
      try { await api('/api/proyectos/' + p.id + '/bitacora', { method: 'POST', body: { bitacora: document.getElementById('pBit').value } }); toastMsg(mF, 'ok', 'Bitácora guardada.'); window.scrollTo(0, 0); }
      catch (e) { msg(mF, 'bad', e.message); }
    };
  }

  // ---------- PRODUCTOS Y ACTIVIDADES: meta + homologación + fuentes + ejecución mensual ----------
  const CAD = { vig: VIG, abiertas: {}, agregando: null, editando: null };
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const numTxt = (v) => (v == null || v === '' ? '' : Math.round(v).toLocaleString('es-CO'));
  const numEnviar = (s) => String(s || '').replace(/\s|\$/g, '').replace(/\./g, '').replace(',', '.');   // "1.234.567,5" → "1234567.5"
  // último mes con seguimiento real (compromisos, obligaciones o pagos)
  const ultimoMes = (meses) => { const ks = Object.keys(meses || {}).map(Number).filter((k) => ['compromisos', 'obligaciones', 'pagos'].some((x) => meses[k][x] != null)).sort((a, b) => b - a); return ks.length ? { mes: ks[0], ...meses[ks[0]] } : null; };

  const pillOrigen = (o) => { o = String(o || ''); return o.startsWith('sap') ? '<span class="pill ok">Ejecución</span>' : o.startsWith('prorrateo') ? '<span class="pill warn" title="Repartido según el valor definitivo de cada actividad">prorrateo</span>' : o.startsWith('presupuesto') ? '<span class="pill">presupuesto</span>' : '<span class="pill na">manual</span>'; };

  function vistaCadena() {
    const F = FICHA, C = F.cadena, perm = F.permisos;
    if (!C.productos.length) return '<section class="card"><div class="empty"><b>Este proyecto aún no tiene productos</b><span>Los productos y actividades llegan con el XML de la MGA. Usa «Importar desde MGA (XML)» en la lista de proyectos; si la ficha ya existe, la actualiza.</span></div></section>';
    const vigs = [...new Set(C.vigencias.concat(VIGS(), [VIG]))].sort((a, b) => a - b);
    CAD.vig = VIG;
    let h = '<section class="card"><div class="row spread"><div><h2>Productos y actividades</h2><p class="help">Cada producto es una meta: se homologa con la meta del plan de desarrollo y se registra su transcripción. Cada actividad lleva sus fuentes de financiación con definitivo, obligaciones y pagos <b>acumulados al corte de cada mes</b>.</p></div>' +
      '<label style="margin:0">Vigencia<select id="cadVig" style="width:auto">' + vigs.map((v) => '<option' + (v === CAD.vig ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label></div>' +
      (C.sap.corte ? '<div class="msg ok">Ejecución presupuestal: último reporte con este BPIN — <b>' + esc(C.sap.corte.nombre) + '</b>, ' + C.sap.peps.length + ' elementos PEP. Las fuentes vinculadas a un PEP se llenan solas en cada carga del reporte.</div>'
        : '<div class="msg">Aún no hay un reporte de ejecución presupuestal (Z080) con el BPIN de este proyecto. Cárgalo en «Cargar datos» y luego vincula el elemento PEP de cada fuente.</div>') + '<div id="mCad"></div></section>';
    C.productos.forEach((p, i) => { h += tarjetaProducto(p, i, perm, F.metasPdm, C); });
    return h;
  }

  function tarjetaProducto(p, i, perm, metas, C) {
    const ho = p.homologacion;
    const sug = metas.filter((m) => m.sugerida), resto = metas.filter((m) => !m.sugerida);
    const opt = (m) => '<option value="' + esc(m.k) + '"' + (ho && ho.key === m.k ? ' selected' : '') + '>' + esc((m.c ? m.c + ' · ' : '') + m.m) + '</option>';
    let h = '<section class="card" id="prod-' + p.id + '"><div class="row spread"><h2>Producto ' + (i + 1) + '</h2>' + (p.enMga ? '' : '<span class="pill warn">Ya no está en el último XML de la MGA</span>') + '</div>' +
      '<h3>' + esc(p.nombre) + '</h3><dl class="kv">' +
      (p.objetivoEspecifico ? '<dt>Objetivo específico</dt><dd>' + esc(p.objetivoEspecifico) + '</dd>' : '') +
      '<dt>Meta del producto (MGA)</dt><dd><b>' + esc((+p.meta || 0).toLocaleString('es-CO')) + '</b> ' + esc(p.unidad) + '</dd>' +
      (p.indicador ? '<dt>Indicador</dt><dd>' + esc(p.indicador) + '</dd>' : '') +
      '<dt>Costo (actividades MGA)</dt><dd class="money">' + money(p.costo) + '</dd></dl>';
    // Homologación con la meta del PDM + transcripción
    h += '<div class="edgroup"><span class="lab">Homologación con la meta del plan de desarrollo</span>';
    if (perm.homologar) {
      h += (metas.length ? '<label>Meta de producto del PDM (Anexo 1)<select data-hmeta="' + p.id + '"><option value="">— Sin homologar —</option>' +
          (sug.length ? '<optgroup label="Vinculadas al BPIN del proyecto">' + sug.map(opt).join('') + '</optgroup>' : '') +
          '<optgroup label="' + (sug.length ? 'Otras metas del PDM' : 'Metas del PDM') + '">' + resto.map(opt).join('') + '</optgroup></select></label>'
        : '<p class="help">No hay un Anexo 1 cargado; puedes escribir la transcripción a mano.</p>') +
        '<label>Transcripción de la meta (texto literal tal como está en el plan)<textarea rows="2" data-htr="' + p.id + '" maxlength="1000" placeholder="Ej.: Beneficiar a 4.894 estudiantes con…">' + esc(ho && ho.transcripcion || '') + '</textarea></label>' +
        (p.transcripcionSap.length ? '<div class="small">En el sistema financiero (Meta Producto): ' + p.transcripcionSap.map((m, j) => '<button type="button" class="b sm ghost" data-usartr="' + p.id + '" data-j="' + j + '" title="Usar como transcripción">' + esc(m.codigo) + ' · ' + esc(m.texto.slice(0, 90)) + (m.texto.length > 90 ? '…' : '') + '</button>').join(' ') + '</div>' : '') +
        '<div><button type="button" class="b sm pri" data-hsave="' + p.id + '">Guardar homologación</button></div>';
    } else {
      h += ho ? '<dl class="kv"><dt>Meta PDM</dt><dd>' + esc(ho.texto || '—') + (ho.codigo ? ' <span class="mut small">(' + esc(ho.codigo) + ')</span>' : '') + '</dd><dt>Transcripción</dt><dd>' + esc(ho.transcripcion || '—') + '</dd></dl>' : '<p class="help">Sin homologar.</p>';
    }
    h += '</div>';
    // Actividades con fuentes y ejecución
    h += bloqueEjecucionProducto(p);
    h += '<h3 class="lab">Actividades (' + p.actividades.length + ')</h3><div class="plist">' + p.actividades.map((a) => bloqueActividad(a, perm, C)).join('') + '</div></section>';
    return h;
  }

  function kpiDefinitivo(F) {
    // 1) valor actualizado del proyecto: suma de los registros actividad × fuente
    const regs = (F.cadena ? F.cadena.productos : []).flatMap((p) => p.actividades.flatMap((a) => a.fuentes)).filter((f) => f.definitivo != null);
    if (regs.length) return kpi('Valor definitivo del proyecto', short(regs.reduce((s, f) => s + f.definitivo, 0)), regs.length + ' registros actividad × fuente');
    // 2) si no, el del presupuesto por producto (cruce)
    let mejor = null;
    (F.cadena ? F.cadena.productos : []).forEach((p) => Object.entries(p.ejecucion || {}).forEach(([v, ms]) => Object.keys(ms).forEach((m) => { const k = (+v) * 100 + (+m); if (!mejor || k > mejor) mejor = k; })));
    if (!mejor) return '';
    const v = Math.floor(mejor / 100), m = mejor % 100;
    let d = 0, s = 0;
    F.cadena.productos.forEach((p) => { const e = ((p.ejecucion || {})[v] || {})[m]; if (e) { d += e.definitivo || 0; s += e.spiVigente || 0; } });
    return kpi('Valor definitivo del proyecto', short(d), 'Presupuesto ' + MESES[m - 1] + ' ' + v + ' · SPI ' + short(s));
  }

  function bloqueEjecucionProducto(p) {
    const meses = (p.ejecucion || {})[CAD.vig] || {};
    const ks = Object.keys(meses).map(Number).sort((a, b) => b - a);
    const head0 = '<div class="edgroup"><div class="row spread"><span class="lab">Ejecución presupuestal del producto · presupuesto municipal y SPI</span>' + (p.codigoCatalogo ? '<span class="small mut">Código ' + esc(p.codigoCatalogo) + '</span>' : '') + '</div>';
    if (!ks.length) return head0 + '<p class="help small">' + (p.codigoCatalogo ? 'Sin datos de ' + CAD.vig + '. Se llena al cargar en «Cargar datos» el reporte de ejecución por producto (BPIN + código de producto).' : 'El producto no tiene código de catálogo MGA; vuelve a importar el XML de la MGA para traerlo.') + '</p></div>';
    const e = meses[ks[0]];
    let sumAct = { d: 0, c: 0, o: 0, p: 0, hay: false };
    p.actividades.forEach((a) => a.fuentes.forEach((f) => { const u = (f.meses[CAD.vig] || {})[ks[0]]; if (f.definitivo != null) { sumAct.d += f.definitivo; sumAct.hay = true; } if (u) { sumAct.c += u.compromisos || 0; sumAct.o += u.obligaciones || 0; sumAct.p += u.pagos || 0; sumAct.hay = true; } }));
    const dif = sumAct.hay ? (e.definitivo || 0) - sumAct.d : null;
    return head0 + '<div class="small">Corte <b>' + MESES[ks[0] - 1] + ' ' + CAD.vig + '</b>' + (e.fuentes ? ' · Fuentes: ' + esc(e.fuentes) : '') + (e.estadoCruce ? ' · Cruce: <b>' + esc(e.estadoCruce) + '</b>' : '') + '</div>' +
      '<div class="tw"><table><thead><tr><th></th><th class="n">Definitivo / vigente</th><th class="n">Compromisos</th><th class="n">Obligaciones / obligado</th><th class="n">Pagos</th><th class="n">Meta vigencia</th><th class="n">Avance físico</th></tr></thead><tbody>' +
      '<tr><td>Presupuesto</td><td class="n">' + money(e.definitivo) + '</td><td class="n">' + money(e.compromisos) + '</td><td class="n">' + money(e.obligaciones) + '</td><td class="n">' + money(e.pagos) + '</td><td></td><td></td></tr>' +
      '<tr><td>SPI (PIIP)</td><td class="n">' + money(e.spiVigente) + '</td><td></td><td class="n">' + money(e.spiObligado) + '</td><td></td><td class="n">' + esc(e.metaVigencia ?? '—') + '</td><td class="n">' + esc(e.avanceFisico ?? '—') + '</td></tr>' +
      (sumAct.hay ? '<tr><td>Suma actividades × fuente</td><td class="n">' + money(sumAct.d) + '</td><td class="n">' + money(sumAct.c) + '</td><td class="n">' + money(sumAct.o) + '</td><td class="n">' + money(sumAct.p) + '</td><td></td><td></td></tr>' : '') +
      '</tbody></table></div>' + (e.observaciones ? '<div class="small"><b>Observaciones del cruce:</b> ' + esc(e.observaciones) + '</div>' : '') +
      (dif != null && Math.abs(dif) > 1 ? '<div class="msg warn">La suma de las actividades × fuente (' + money(sumAct.d) + ') no coincide con el definitivo del presupuesto (' + money(e.definitivo) + '): diferencia ' + money(dif) + '.</div>' : '') + '</div>';
  }

  function bloqueActividad(a, perm, C) {
    let tot = { d: 0, o: 0, p: 0, hay: false };
    a.fuentes.forEach((f) => { const u = ultimoMes(f.meses[CAD.vig]); if (f.definitivo != null) { tot.d += f.definitivo; tot.hay = true; } if (u) { tot.o += u.obligaciones || 0; tot.p += u.pagos || 0; tot.hay = true; } });
    let h = '<div class="edgroup" style="background:var(--surface)"><div class="row spread"><div><b>' + esc(a.nombre) + '</b>' + (a.enMga ? '' : ' <span class="pill warn">No está en el último XML</span>') +
      '<div class="small mut">' + esc(a.etapa || '') + (a.etapa ? ' · ' : '') + 'Costo MGA ' + money(a.costo) + (a.periodos.length ? ' (' + a.periodos.map((x) => 'periodo ' + x.periodo + ': ' + short(x.valor)).join(', ') + ')' : '') + '</div></div>' +
      (tot.hay ? '<div class="small" style="text-align:right">Vigencia ' + CAD.vig + ': definitivo <b>' + short(tot.d) + '</b> · obligado <b>' + short(tot.o) + '</b> (' + pct(tot.d ? tot.o / tot.d : null) + ') · pagado <b>' + short(tot.p) + '</b></div>' : '') + '</div>';
    if (a.fuentes.length) {
      h += '<p class="small mut" style="margin:0">Un registro de la actividad por cada fuente (se repite la actividad cuando cambia la fuente; sirve para regionalizar).</p><div class="tw"><table><thead><tr><th>Elemento del banco · actividad · fuente</th><th class="n">Definitivo (proyecto)</th><th>Seguimiento: último corte ' + CAD.vig + '</th><th class="n">Compromisos</th><th class="n">Obligaciones</th><th class="n">Pagos</th><th class="n">% oblig.</th><th></th></tr></thead><tbody>' +
        a.fuentes.map((f) => {
          const u = ultimoMes(f.meses[CAD.vig]);
          return '<tr><td>' + (f.elemento ? '<code>' + esc(f.elemento) + '</code><br>' : '') + '<span class="small mut">' + esc(a.nombre.slice(0, 60)) + (a.nombre.length > 60 ? '…' : '') + '</span><br><b>' + esc([f.codigo, f.nombre].filter(Boolean).join(' · ')) + '</b>' + (f.ccpet ? '<br><span class="small mut">CCPET ' + esc(f.ccpet.codigo) + ' · ' + esc(f.ccpet.nombre.slice(0, 50)) + (f.cantidad != null ? ' · ' + esc(f.cantidad) + ' ' + esc(f.unidad || '') : '') + '</span>' : (f.cantidad != null ? '<br><span class="small mut">' + esc(f.cantidad) + ' ' + esc(f.unidad || '') + '</span>' : '')) + (f.pep ? '<br><span class="small mut">Elemento PEP ' + esc(f.pep) + '</span>' : '') + '</td>' +
            '<td class="n">' + (f.definitivo != null ? money(f.definitivo) : '<span class="mut">—</span>') + '</td>' +
            '<td class="small">' + (u ? esc(MESES[u.mes - 1]) + ' ' + pillOrigen(u.origen) : '<span class="mut">sin seguimiento</span>') + '</td>' +
            '<td class="n">' + (u && u.compromisos != null ? money(u.compromisos) : '—') + '</td><td class="n">' + (u && u.obligaciones != null ? money(u.obligaciones) : '—') + '</td><td class="n">' + (u && u.pagos != null ? money(u.pagos) : '—') + '</td>' +
            '<td class="n">' + (u && f.definitivo ? pct((u.obligaciones || 0) / f.definitivo) : '—') + '</td>' +
            '<td style="white-space:nowrap"><button type="button" class="b sm" data-fmeses="' + f.id + '">' + (CAD.abiertas[f.id] ? 'Cerrar meses' : 'Meses') + '</button>' +
            (perm.ejecucion ? ' <button type="button" class="b sm ghost" data-fedit="' + f.id + '" data-act="' + a.id + '">Editar</button> <button type="button" class="b sm ghost" data-fquitar="' + f.id + '" aria-label="Quitar fuente">✕</button>' : '') + '</td></tr>' +
            (CAD.editando === f.id ? '<tr><td colspan="8">' + formFuente(a, C, f) + '</td></tr>' : '') +
            (CAD.abiertas[f.id] ? '<tr><td colspan="8">' + gridMeses(f, perm.ejecucion) + '</td></tr>' : '');
        }).join('') + '</tbody></table></div>';
    } else h += '<p class="help small">Sin fuentes de financiación registradas.</p>';
    if (perm.ejecucion) h += CAD.agregando === a.id ? formFuente(a, C, null) : '<div><button type="button" class="b sm" data-fadd="' + a.id + '">+ Registrar la actividad con otra fuente</button></div>';
    return h + '</div>';
  }

  function formFuente(a, C, f) {
    const peps = C.sap.peps;
    return '<form class="form" data-fform="' + a.id + '" data-fid="' + (f ? f.id : '') + '" style="border:1px dashed var(--line);border-radius:8px;padding:10px">' +
      (peps.length ? '<label class="full">Elegir del reporte de ejecución (' + esc(C.sap.corte.nombre) + ')<select data-fpick><option value="">— Escribir a mano —</option>' +
        peps.map((x, i) => '<option value="' + i + '"' + (f && f.pep === x.pep && f.codigo === x.fondo ? ' selected' : '') + '>' + esc(x.pep + ' · ' + (x.pepDesc || '').slice(0, 60) + ' · ' + x.fondo + ' ' + (x.fondoNombre || '').slice(0, 40) + ' · def. ' + short(x.definitivo)) + '</option>').join('') + '</select></label>' : '') +
      '<label>Código de la fuente (fondo)<input type="text" name="codigo" maxlength="60" value="' + esc(f ? f.codigo : '') + '"></label>' +
      '<label>Nombre de la fuente<input type="text" name="nombre" maxlength="200" value="' + esc(f ? f.nombre : '') + '" placeholder="Ej.: SGP Educación, Recursos propios"></label>' +
      '<label>Valor definitivo (actualizado del proyecto)<input type="text" name="definitivo" inputmode="decimal" value="' + numTxt(f ? f.definitivo : null) + '"></label>' +
      (f && f.elemento ? '<label>Elemento del banco<input type="text" value="' + esc(f.elemento) + '" readonly></label>' : '') +
      '<label>Elemento PEP (referencia, opcional)<input type="text" name="pep" maxlength="120" value="' + esc(f ? f.pep : '') + '" placeholder="Ej.: PI32-102590/1/1/01/09"></label>' +
      '<div class="full row"><button class="b sm pri">' + (f ? 'Guardar fuente' : 'Agregar fuente') + '</button><button type="button" class="b sm ghost" data-fcancel>Cancelar</button>' +
      '<span class="help small">El definitivo es el valor actualizado del proyecto. Si el elemento PEP coincide, cada carga del Z080 llena el seguimiento solo; el banco asigna su propio código de elemento.</span></div></form>';
  }

  function gridMeses(f, editable) {
    const M = f.meses[CAD.vig] || {}, dis = editable ? '' : ' disabled';
    return '<form data-gform="' + f.id + '"><div class="tw"><table><thead><tr><th>Mes (corte)</th><th class="n">Compromisos</th><th class="n">Obligaciones</th><th class="n">Pagos</th><th>Origen</th></tr></thead><tbody>' +
      MESES.map((nm, i) => { const v = M[i + 1] || {}; const k = i + 1;
        return '<tr><td>' + nm + '</td>' + ['compromisos', 'obligaciones', 'pagos'].map((c) => '<td class="n"><input type="text" inputmode="decimal" name="' + c + '-' + k + '" value="' + numTxt(v[c]) + '" style="text-align:right;min-width:130px"' + dis + '></td>').join('') +
          '<td class="small">' + (v.origen ? pillOrigen(v.origen) : '') + '</td></tr>'; }).join('') +
      '</tbody></table></div>' + (editable ? '<div class="row" style="margin-top:8px"><button class="b sm pri">Guardar meses ' + CAD.vig + '</button><span class="help small">Seguimiento: compromisos, obligaciones y pagos acumulados al corte de cada mes. Si luego se carga el reporte de ese mes, lo reemplaza.</span></div>' : '') + '<div data-gmsg="' + f.id + '"></div></form>';
  }

  function enlazarCadena() {
    const F = FICHA, p = F.proyecto, mC = document.getElementById('mCad');
    const recargar = (cad, aviso, tipo) => { F.cadena = cad; const y = window.scrollY; pintarFicha(); window.scrollTo(0, y); if (aviso) msg(document.getElementById('mCad'), tipo || 'ok', aviso); };
    const vs = document.getElementById('cadVig'); if (vs) vs.onchange = () => cambiarVigencia(+vs.value);
    $main.querySelectorAll('[data-usartr]').forEach((b) => { b.onclick = () => { const prod = F.cadena.productos.find((x) => x.id == b.dataset.usartr); $main.querySelector('[data-htr="' + prod.id + '"]').value = prod.transcripcionSap[+b.dataset.j].texto; }; });
    $main.querySelectorAll('[data-hsave]').forEach((b) => {
      b.onclick = async () => {
        const id = b.dataset.hsave, sel = $main.querySelector('[data-hmeta="' + id + '"]'), tr = $main.querySelector('[data-htr="' + id + '"]');
        try { const cad = await api('/api/proyectos/' + p.id + '/productos/' + id + '/homologar', { method: 'POST', body: { metaKey: sel ? sel.value : '', transcripcion: tr.value } }); recargar(cad, 'Homologación guardada.'); }
        catch (e) { msg(mC, 'bad', e.message); }
      };
    });
    $main.querySelectorAll('[data-hmeta]').forEach((s) => { s.onchange = () => { const tr = $main.querySelector('[data-htr="' + s.dataset.hmeta + '"]'); const m = F.metasPdm.find((x) => x.k === s.value); if (m && !tr.value.trim()) tr.value = m.m; }; });
    $main.querySelectorAll('[data-fmeses]').forEach((b) => { b.onclick = () => { CAD.abiertas[b.dataset.fmeses] = !CAD.abiertas[b.dataset.fmeses]; recargar(F.cadena); }; });
    $main.querySelectorAll('[data-fadd]').forEach((b) => { b.onclick = () => { CAD.agregando = +b.dataset.fadd; CAD.editando = null; recargar(F.cadena); }; });
    $main.querySelectorAll('[data-fedit]').forEach((b) => { b.onclick = () => { CAD.editando = +b.dataset.fedit; CAD.agregando = null; recargar(F.cadena); }; });
    $main.querySelectorAll('[data-fcancel]').forEach((b) => { b.onclick = () => { CAD.agregando = null; CAD.editando = null; recargar(F.cadena); }; });
    $main.querySelectorAll('[data-fquitar]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('¿Quitar esta fuente y sus valores mensuales? Queda copia en la bitácora de auditoría.')) return;
        try { const r = await api('/api/proyectos/' + p.id + '/fuentes/' + b.dataset.fquitar + '/quitar', { method: 'POST' }); recargar(r.cadena, 'Fuente quitada.'); } catch (e) { msg(mC, 'bad', e.message); }
      };
    });
    $main.querySelectorAll('form[data-fform]').forEach((fm) => {
      const pick = fm.querySelector('[data-fpick]');
      if (pick) pick.onchange = () => { const x = F.cadena.sap.peps[+pick.value]; if (!x) return; fm.codigo.value = x.fondo; fm.nombre.value = x.fondoNombre; fm.pep.value = x.pep; };
      fm.onsubmit = async (e) => {
        e.preventDefault();
        const body = { codigo: fm.codigo.value, nombre: fm.nombre.value, pep: fm.pep.value, definitivo: numEnviar(fm.definitivo.value), vigencia: CAD.vig };
        const fid = fm.dataset.fid;
        try {
          const r = await api(fid ? '/api/proyectos/' + p.id + '/fuentes/' + fid : '/api/proyectos/' + p.id + '/actividades/' + fm.dataset.fform + '/fuentes', { method: 'POST', body });
          CAD.agregando = null; CAD.editando = null;
          recargar(r.cadena, r.llenados ? 'Fuente guardada y llenada con ' + r.llenados + ' corte(s) del reporte de ejecución.' : 'Fuente guardada.');
        } catch (er) { msg(mC, 'bad', er.message); }
      };
    });
    $main.querySelectorAll('form[data-gform]').forEach((fm) => {
      fm.onsubmit = async (e) => {
        e.preventDefault();
        const meses = {};
        for (let k = 1; k <= 12; k++) meses[k] = { compromisos: numEnviar(fm['compromisos-' + k].value), obligaciones: numEnviar(fm['obligaciones-' + k].value), pagos: numEnviar(fm['pagos-' + k].value) };
        try {
          const r = await api('/api/proyectos/' + p.id + '/fuentes/' + fm.dataset.gform + '/ejecucion', { method: 'POST', body: { vigencia: CAD.vig, meses } });
          recargar(r.cadena, r.cambios ? 'Meses guardados (' + r.cambios + ' cambio(s)).' + (r.avisos.length ? ' Revisa: ' + r.avisos.join(' ') : '') : 'No había cambios.', r.avisos.length ? 'warn' : 'ok');
        } catch (er) { msg(document.querySelector('[data-gmsg="' + fm.dataset.gform + '"]'), 'bad', er.message); }
      };
    });
  }

  // ---------- REGISTRO Y ACTUALIZACIÓN DE PROYECTOS: objetivo general → objetivos específicos → productos (metas) → actividades × fuente ----------
  // Hermano del seguimiento: aquí se mantiene QUÉ es el proyecto. Cada actividad aparece una vez por fuente de financiación
  // (si la fuente cambia, la actividad se repite), con el valor definitivo de la vigencia: lo llena la carga del presupuesto
  // detallado o de la ejecución presupuestal, o se registra a mano.
  const AC = { id: null, filtro: '', todas: false, tab: 'resumen' };
  const pesosIn = (v) => String(v || '').split(',')[0].replace(/\D/g, '');
  const cantIn = (v) => String(v || '').trim().replace(/\./g, '').replace(',', '.');
  const ORIGEN = { manual: 'Manual', presupuesto: 'Presupuesto detallado', sap: 'Ejecución presupuestal', rubro: 'Egresos por rubro', 'archivo-html': 'Archivo HTML' };
  const origenTxt = (o) => o ? (ORIGEN[String(o).split(':')[0]] || o) : '';

  async function vActualizacion(id) {
    if (id !== undefined) AC.id = id;
    return AC.id ? acDetalle() : acLista();
  }

  async function acLista() {
    const L = await api('/api/actualizacion');
    const filas = () => {
      const f = AC.filtro.toLowerCase();
      return L.proyectos.filter((p) => !f || (p.nombre + ' ' + p.bpin + ' ' + p.codigoPi + ' ' + p.dependencia).toLowerCase().includes(f));
    };
    const tabla = () => '<div class="tw"><table><thead><tr><th>PI / BPIN</th><th>Proyecto</th><th>Dependencia</th><th class="n">Obj. específicos</th><th class="n">Productos</th><th class="n">Actividades</th><th class="n">Costo MGA</th><th></th></tr></thead><tbody>' +
      (filas().map((p) => '<tr><td class="small">' + esc(p.codigoPi || '—') + '<br><span class="mut">' + esc(p.bpin || 'sin BPIN') + '</span></td><td><b>' + esc(p.nombre) + '</b>' +
        (p.tieneObjetivo ? '' : ' <span class="pill warn">Sin objetivo general</span>') + (p.productos ? '' : ' <span class="pill warn">Sin productos</span>') + '</td><td class="small">' + esc(p.dependencia || '—') +
        '</td><td class="n">' + p.objetivos + '</td><td class="n">' + p.productos + '</td><td class="n">' + p.actividades + '</td><td class="n">' + short(p.costo) +
        '</td><td><button type="button" class="b sm' + (p.editable ? ' pri' : '') + '" data-abrir-ac="' + p.id + '">' + (p.editable ? 'Actualizar' : 'Ver') + '</button></td></tr>').join('') ||
        '<tr><td colspan="8" class="mut">No hay proyectos' + (AC.filtro ? ' con ese filtro' : '') + '.</td></tr>') + '</tbody></table></div>';
    $main.innerHTML = head('Registro y actualización de proyectos', 'Estructura de los proyectos',
      'Nombre, objetivo general, objetivos específicos, productos (metas) con la meta del plan que homologan, y actividades con sus fuentes de financiación. Se actualiza con la carga del presupuesto detallado o de la ejecución presupuestal (<b>Cargar datos</b>), con el XML de la MGA o a mano.',
      puede('proyecto.crear') ? '<button type="button" class="b pri" data-reg="mga">Registrar desde la MGA (XML)</button><button type="button" class="b" data-reg="nuevo">Registrar manualmente</button>' : '') +
      '<div class="row"><input type="search" id="acf" placeholder="Buscar por nombre, PI, BPIN o dependencia" value="' + esc(AC.filtro) + '" style="max-width:420px"></div><div id="act">' + tabla() + '</div>' +
      (puede('proyecto.editar') ? '<section class="card"><h2>Cargar documentos de varios proyectos a la vez</h2><p class="small mut">Seleccione todos los archivos (por ejemplo, la carpeta del POAI descargada de Drive). Cada archivo se ubica solo por su nombre: carpeta (1 CARTA … 7 ANEXOS), número PI del sistema financiero (102500) y vigencia (2027), p. ej. «1 CARTA 102500-2027.pdf». El PI debe estar registrado como PI externo del proyecto.</p>' +
        '<form class="row" id="lotegl"><input type="file" name="archivo" multiple required accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.xml,.zip,.jpg,.jpeg,.png,.txt"><label style="margin:0">Vigencia si el nombre no la trae <input type="text" name="vigencia" value="' + VIG + '" maxlength="4" style="width:80px"></label><button class="b pri">Subir todos</button></form><div id="lotegmsg"></div></section>' : '');
    document.getElementById('acf').oninput = (e) => { AC.filtro = e.target.value; document.getElementById('act').innerHTML = tabla(); };
    const lg = document.getElementById('lotegl');
    if (lg) lg.onsubmit = async (e) => {
      e.preventDefault();
      try { const r = await api('/api/documentos/lote', { method: 'POST', form: new FormData(lg) }); mostrarLote(document.getElementById('lotegmsg'), r); lg.reset(); }
      catch (er) { msg(document.getElementById('lotegmsg'), 'bad', er.message); }
    };
    $main.onclick = (e) => {
      const r = e.target.closest('[data-reg]'); if (r) { ABRIR = r.dataset.reg; return ir('proyectos'); }   // mismo flujo de registro de la ficha
      const b = e.target.closest('[data-abrir-ac]'); if (b) { AC.tab = 'resumen'; vActualizacion(Number(b.dataset.abrirAc)); }
    };
  }

  // Documentos del trámite por vigencia, en las carpetas del trámite: «POAI 2027 / 1 CARTA … 7 ANEXOS»
  const mostrarLote = (el, r) => {
    el.innerHTML = '<div class="msg ' + (r.rechazados ? 'warn' : 'ok') + '">' + r.cargados + ' documento(s) cargados' + (r.rechazados ? ', ' + r.rechazados + ' no se pudieron cargar' : '') + '.</div>' +
      '<div class="tw"><table><thead><tr><th>Archivo</th><th>Proyecto</th><th>Carpeta</th><th>Vigencia</th><th>Resultado</th></tr></thead><tbody>' +
      r.resultados.map((x) => '<tr class="small"><td>' + esc(x.archivo) + '</td><td>' + esc(x.proyecto || (x.pi ? 'PI ' + x.pi : '—')) + '</td><td>' + esc(x.carpetaNombre || (x.carpeta ? String(x.carpeta) : '—')) + '</td><td>' + esc(x.vigencia || '—') + '</td><td>' +
        (x.ok ? '<span class="pill ok">Cargado</span>' + (x.aviso ? ' <span class="mut">' + esc(x.aviso) + '</span>' : '') : '<span class="pill bad">No</span> ' + esc(x.error)) + '</td></tr>').join('') + '</tbody></table></div>';
  };
  async function acDocumentos(pid, editable) {
    const el = document.getElementById('acdocs'); if (!el) return;
    const D = await api('/api/proyectos/' + pid + '/documentos?vigencia=' + VIG);
    const kb = (n) => n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toLocaleString('es-CO', { maximumFractionDigits: 1 }) + ' MB';
    el.innerHTML = '<div class="row spread"><div><span class="lab">Documentos del trámite</span><h2 style="margin:2px 0 0">POAI ' + D.vigencia + '</h2></div>' +
      '<span class="pill ' + (D.resumen.faltan.length ? 'warn' : 'ok') + '">' + D.resumen.completas + ' de ' + D.resumen.obligatorias + ' carpetas obligatorias con documento</span></div>' +
      (D.vigencias.filter((v) => v !== D.vigencia).length ? '<p class="small mut">También hay documentos en: ' + D.vigencias.filter((v) => v !== D.vigencia).map((v) => 'POAI ' + v).join(', ') + ' (cambie la vigencia en la barra lateral).</p>' : '') +
      '<div class="tw"><table><thead><tr><th>Carpeta</th><th>Documentos</th><th></th></tr></thead><tbody>' +
      D.carpetas.map((c) => '<tr><td><b>' + c.n + ' ' + esc(c.nombre.toUpperCase()) + '</b>' + (c.formato ? '<br><span class="small mut">' + esc(c.formato) + '</span>' : '') + (c.obligatoria ? '' : '<br><span class="small mut">Opcional</span>') + '</td><td>' +
        (c.documentos.length ? c.documentos.map((d) => '<div class="small" style="margin:2px 0"><a href="/api/documentos/' + d.id + '">' + esc(d.nombre) + '</a> <span class="mut">· ' + kb(d.tamano) + ' · ' + esc(d.autor || '') + ' · ' + fecha(d.subidoEn) + '</span>' +
          (editable ? ' <button type="button" class="b ghost sm" data-docq="' + d.id + '">Quitar</button>' : '') + '</div>').join('') : (c.obligatoria ? '<span class="pill warn">Falta</span>' : '<span class="mut small">—</span>')) + '</td><td>' +
        (editable ? '<form class="row" data-carpeta="' + c.n + '"><input type="file" name="archivo" required accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.xml,.zip,.jpg,.jpeg,.png,.txt" style="max-width:220px"><button class="b sm">Subir</button></form>' : '') + '</td></tr>').join('') +
      '</tbody></table></div>' +
      (editable ? '<form class="row" id="doclote" style="margin-top:10px"><b class="small">Subir varios a la vez:</b><input type="file" name="archivo" multiple required accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.xml,.zip,.jpg,.jpeg,.png,.txt" style="max-width:300px"><button class="b pri sm">Subir todos</button>' +
        '<span class="small mut">La carpeta se toma del nombre del archivo (1 CARTA, 2 VERIF, 3 VIABILIDAD, 4 DOC TÉCNICO, 5 PRESUPUESTO, 6 MGA, 7 ANEXOS) y la vigencia también si el nombre la trae (102500-2027).</span></form>' : '') +
      '<div id="acdocmsg"></div>';
    el.querySelectorAll('form[data-carpeta]').forEach((f) => { f.onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(f); fd.append('vigencia', String(D.vigencia)); fd.append('carpeta', f.dataset.carpeta);
      try { await api('/api/proyectos/' + pid + '/documentos', { method: 'POST', form: fd }); acDocumentos(pid, editable); }
      catch (er) { msg(document.getElementById('acdocmsg'), 'bad', er.message); }
    }; });
    const lote = document.getElementById('doclote');
    if (lote) lote.onsubmit = async (e) => {
      e.preventDefault(); const fd = new FormData(lote); fd.append('proyecto', String(pid)); fd.append('vigencia', String(D.vigencia));
      try { const r = await api('/api/documentos/lote', { method: 'POST', form: fd }); await acDocumentos(pid, editable); mostrarLote(document.getElementById('acdocmsg'), r); }
      catch (er) { msg(document.getElementById('acdocmsg'), 'bad', er.message); }
    };
    el.querySelectorAll('[data-docq]').forEach((b) => { b.onclick = async () => {
      if (!confirm('¿Quitar este documento? Queda registrado en la auditoría.')) return;
      try { await api('/api/documentos/' + b.dataset.docq + '/quitar', { method: 'POST' }); acDocumentos(pid, editable); } catch (er) { msg(document.getElementById('acdocmsg'), 'bad', er.message); }
    }; });
  }

  async function acDetalle() {
    const V = await api('/api/actualizacion/' + AC.id + '?vigencia=' + VIG);
    AC.vig = V.vigencia;   // la vigencia es la del selector de la barra lateral
    const P = V.proyecto, R = V.resumen, ed = V.editable, fed = V.fuentesEditables;
    const btn = (acc, txt, data, cls) => '<button type="button" class="b sm ' + (cls || 'ghost') + '" data-acc="' + acc + '"' + Object.entries(data || {}).map(([k, v]) => ' data-' + k + '="' + esc(v) + '"').join('') + '>' + txt + '</button>';
    const kpi = (t, v, s, warn) => '<div class="kpi' + (warn ? ' warn' : '') + '"><span>' + t + '</span><b>' + v + '</b>' + (s ? '<small>' + s + '</small>' : '') + '</div>';
    // Todo en cuadros, como la ficha del sistema financiero: etiqueta arriba y el valor en su cuadro
    const cuadro = (label, valor, opt = {}) => '<div class="campo' + (opt.ancho ? ' ancho' : '') + (opt.falta ? ' falta' : '') + '"><label>' + esc(label) + '</label><div class="v' + (opt.num ? ' n' : '') + '">' +
      (valor == null || valor === '' ? '<span class="mut">' + (opt.falta ? 'Por completar' : '—') + '</span>' : valor) + '</div></div>';
    const numero = (n) => n == null ? '' : Number(n).toLocaleString('es-CO');
    const NA = (v) => v && !/^(no aplica|n\/a)$/i.test(v);
    // Producto (meta del proyecto) y, a su lado, la meta del plan de desarrollo que homologa
    const bloqueProducto = (x) => {
      const m = x.metaPlan;
      const meta = m
        ? cuadro('Código de producto de la meta del plan', esc(m.codigoProducto || '') + (m.codigoProducto ? ' <span class="pill' + (m.coincideCatalogo ? ' ok">✓ coincide' : ' warn">≠ no coincide') + '</span>' : '')) +
          cuadro('Meta del plan de desarrollo', esc(m.texto || m.transcripcion) + (m.enPlanVigente ? '' : ' <span class="pill bad">Ya no está en el plan vigente</span>'), { ancho: true }) +
          cuadro('Línea', esc([m.linea, m.lineaNombre].filter(Boolean).join(' · '))) + cuadro('Programa', esc(m.programa || '')) + cuadro('Indicador de la meta', esc(m.indicador || '')) +
          cuadro('Línea base', numero(m.lineaBase), { num: true }) + cuadro('Meta cuatrienio', numero(m.metaCuatrienio), { num: true }) + cuadro('Programado ' + AC.vig, numero(m.programadaVigencia), { num: true })
        : cuadro('Meta del plan de desarrollo', '<span class="pill warn">Sin homologar</span>' + (x.sugeridas.length ? '<div class="small" style="margin-top:4px">Con el mismo código de producto (' + esc(x.codigoCatalogo) + '):' +
            x.sugeridas.map((g) => '<div>' + esc(g.texto) + (V.homologable ? ' ' + btn('homologar', 'Usar esta', { pid: x.id, key: g.key }) : '') + '</div>').join('') + '</div>'
            : '<div class="small mut">' + (V.planCargado ? 'Ninguna meta del plan tiene el código ' + esc(x.codigoCatalogo || '(sin código)') + '.' : 'Aún no se ha cargado el plan de desarrollo.') + '</div>'), { ancho: true, falta: true });
      return '<div class="acbloque prod" data-ancla><div class="row spread"><span class="lab">Producto · meta del proyecto' + (x.enMga ? '' : ' · creado en el banco') + '</span><div class="row">' +
        (ed ? btn('prod-editar', 'Editar producto', { pid: x.id }) + btn('act-nueva', '+ Actividad', { pid: x.id }) : '') +
        (V.homologable && V.planCargado ? btn('homologar', m ? 'Cambiar meta del plan' : 'Homologar con meta del plan', { pid: x.id }) : '') + (ed && x.quitable ? btn('prod-quitar', 'Quitar', { pid: x.id }) : '') + '</div></div>' +
        '<div class="campos">' + cuadro('Código de producto', esc(x.codigoCatalogo || ''), { falta: !x.codigoCatalogo }) + cuadro('Producto', esc(x.nombre), { ancho: true }) +
          cuadro('Meta', numero(x.meta), { num: true, falta: !(x.meta > 0) }) + cuadro('Unidad de medida', esc(x.unidad || '')) + cuadro('Indicador de producto', esc(x.indicador || ''), { ancho: true }) +
          cuadro('Costo', money(x.costoActividades), { num: true }) + cuadro('Valor definitivo ' + AC.vig, money(x.definitivo), { num: true }) + '</div>' +
        '<div class="campos" style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line)">' + meta + '</div></div>';
    };
    // Actividad: cada dato en su cuadro; debajo, una fila de cuadros por fondo (la actividad se repite por cada fuente)
    const bloqueActividad = (x, a) => {
      const F = a.ficha || {}, falta = (t) => a.faltantes.includes(t);
            return '<div class="acbloque act" data-ancla><div class="row spread"><span class="lab">Actividad' + (a.enMga ? '' : ' · creada en el banco') + '</span><div class="row">' +
        (a.faltantes.length ? '<span class="pill warn" title="' + esc(a.faltantes.join(', ')) + '">' + a.faltantes.length + ' por completar</span>' : '<span class="pill ok">Completa</span>') +
        (ed ? btn('act-editar', 'Editar actividad', { aid: a.id, pid: x.id }) + (a.quitable ? btn('act-quitar', 'Quitar', { aid: a.id }) : '') : '') + '</div></div>' +
        '<div class="campos">' + cuadro('Actividad', esc(a.nombre), { ancho: true }) + cuadro('Vigencia', a.vigencias.length ? a.vigencias.join(', ') : '', { falta: !a.vigencias.length }) +
          cuadro('Etapa', esc(a.etapa || '')) + cuadro('Costo actividad', money(a.costo), { num: true, falta: falta('Costo actividad') }) +
          cuadro('Fuentes (' + AC.vig + ')', a.fuentes.length ? a.fuentes.map((f) => esc(f.nombre || f.codigo)).join(' · ') : '', { ancho: true, falta: falta('Fuente') }) +
          cuadro('Elemento PEP', F.pep ? esc(F.pep) : '<span class="mut">' + esc(a.pepSugerido) + ' (sugerido)</span>') +
          cuadro('Tipo de gasto CCPET', esc(F.ccpet || ''), { falta: falta('Tipo de gasto CCPET') }) +
          cuadro('Política pública línea estratégica', esc(F.politicaPublica || ''), { falta: falta('Política pública línea estratégica') }) + cuadro('Gasto FBK/GO', esc(F.tipoGasto || ''), { falta: falta('Gasto FBK/GO') }) +
          cuadro('Gasto social', esc(F.gastoSocial || ''), { falta: falta('Gasto social') }) + cuadro('Tipo', esc(F.tipoInversion || '')) +
          cuadro('Presupuesto participativo', esc(F.presupuestoParticipativo || '')) + cuadro('Pasivo exigible vigencia expirada', esc(F.pasivoExigible || '')) +
          ['01', '02', '03', '04', '05'].map((n) => cuadro('Tipo trazador ' + n, esc(F['trazador' + n] || ''))).join('') +
          cuadro('Número de la tarea', esc((F.numeroTarea || '').replace(/^0+/, ''))) + cuadro('Nº clasificación', esc(F.clasificacion || '')) +
          cuadro('Fecha inicio', esc(F.fechaInicio || '')) + cuadro('Fecha final', esc(F.fechaFin || '')) + cuadro('Estado', esc(F.estadoTarea || '')) + '</div></div>';
    };
    const visibles = (x) => x.actividades.filter((a) => AC.todas || a.enVigencia);
    const bloqueObjetivo = (o) => '<section class="card" data-ancla><div class="row spread"><div style="flex:1"><span class="lab">Objetivo específico ' + o.n + '</span><div class="campos" style="margin-top:4px">' +
        cuadro('Objetivo específico', o.texto ? esc(o.texto) : '', { ancho: true, falta: !o.texto }) + '</div></div>' +
      (ed ? '<div class="row">' + btn('obj-editar', o.texto ? 'Editar' : 'Asignar objetivo', { obj: o.n }) + btn('prod-nuevo', '+ Producto', { obj: o.n }) + '</div>' : '') + '</div>' +
      o.productos.map((x) => { const vis = visibles(x), ocultas = x.actividades.length - vis.length;
        return bloqueProducto(x) + (vis.length ? vis.map((a) => bloqueActividad(x, a)).join('') : '<p class="small mut" style="margin-left:24px">' + (x.actividades.length ? 'Este producto no tiene actividades en la vigencia ' + AC.vig + '.' : 'Este producto aún no tiene actividades.') + '</p>') +
          (ocultas ? '<p class="small mut" style="margin-left:24px">' + ocultas + ' actividad(es) de otras vigencias ocultas.</p>' : ''); }).join('') + '</section>';
    // Pestaña financiera, compacta: el producto arriba con su número y, debajo, una fila por actividad × fuente
    // (la actividad se repite si cambia la fuente): descripción de la actividad · valor · fuente con nombre y número
    const filasFin = () => {
      const celda = (v, cls) => '<div class="v' + (cls ? ' ' + cls : '') + '">' + (v == null || v === '' ? '<span class="mut">—</span>' : v) + '</div>';
      // Descripción de la actividad con la fuente dentro y, debajo, si es gasto social y si es formación bruta de capital u operativo
      const GASTO = { FBK: 'Formación bruta de capital', GO: 'Gasto operativo' };
      const descripcion = (a, f) => { const F = a.ficha || {};
        const etiquetas = [F.ccpet ? '<span class="pill">CCPET ' + esc(F.ccpet) + '</span>' : '<span class="pill warn">CCPET por completar</span>', F.gastoSocial ? (/^(si|sí)$/i.test(F.gastoSocial) ? '<span class="pill ok">Gasto social</span>' : /^no$/i.test(F.gastoSocial) ? '<span class="pill na">No es gasto social</span>' : '<span class="pill">Gasto social: ' + esc(F.gastoSocial) + '</span>') : '<span class="pill warn">Gasto social por completar</span>',
          F.tipoGasto ? '<span class="pill">' + esc(GASTO[F.tipoGasto] || F.tipoGasto) + '</span>' : '<span class="pill warn">FBK/GO por completar</span>'];
        return esc(a.nombre) + (f ? '<div class="small mut" style="margin-top:2px">' + (f.adicion ? '<span class="pill warn">Adición</span> ' : '') + 'Fuente: ' + esc(f.nombre || f.codigo) + '</div>' +
          (f.adicion && f.observacion ? '<div class="small" style="margin-top:2px">Explicación: ' + esc(f.observacion) + '</div>' : '') : '') + '<div style="margin-top:4px">' + etiquetas.join(' ') + '</div>'; };
      let total = 0;
      const producto = (x) => {
        const filas = [];
        visibles(x).forEach((a) => { if (!a.fuentes.length) filas.push({ a, f: null }); a.fuentes.forEach((f) => filas.push({ a, f })); });
        const sub = filas.reduce((t, r) => t + ((r.f && r.f.definitivo) || 0), 0); total += sub;
        // Desplegable: en el encabezado, número, producto, meta total, meta de la vigencia (cuadro editable) y subtotal
        const metaVig = ed ? '<input type="text" inputmode="decimal" class="metavig" data-pid="' + x.id + '" value="' + (x.metaVigencia == null ? '' : numero(x.metaVigencia)) + '" placeholder="Por definir" aria-label="Meta ' + AC.vig + '">'
          : (x.metaVigencia == null ? '<span class="mut">Por definir</span>' : numero(x.metaVigencia));
        return '<details class="finprod" data-ancla><summary><div class="finsum">' +
            '<div class="campo"><label>Número del producto</label><div class="v' + (x.codigoCatalogo ? '' : ' falta') + '"><b>' + esc(x.codigoCatalogo || 'Por completar') + '</b></div></div>' +
            '<div class="campo"><label>Producto</label><div class="v"><b>' + esc(x.nombre) + '</b></div></div>' +
            '<div class="campo"><label>Meta total</label><div class="v n">' + (x.meta == null ? '—' : numero(x.meta)) + ' ' + esc(x.unidad || '') + '</div></div>' +
            '<div class="campo"><label>Meta a alcanzar en ' + AC.vig + '</label><div class="v n' + (x.metaVigencia == null ? ' falta' : '') + '">' + metaVig + '</div></div>' +
            '<div class="campo"><label>Subtotal ' + AC.vig + '</label><div class="v n"><b>' + money(sub) + '</b></div></div></div>' +
            '<span class="small mut">' + filas.length + ' actividad(es) · clic para desplegar</span></summary>' +
          '<div class="fingrid fincab"><label>Actividad</label><label>Valor definitivo</label><label>Fuente</label><label>Elemento PEP</label><label>Vigencia</label><span></span></div>' +
          (filas.length ? filas.map(({ a, f }) => '<div class="fingrid" data-ancla>' + celda(descripcion(a, f)) +
            (f ? celda(money(f.definitivo), 'n') + celda(esc(f.codigo || '')) : celda('', 'n') + '<div class="v falta">Sin fuente</div>') +
            celda((a.ficha && a.ficha.pep) ? esc(a.ficha.pep) : '<span class="mut">' + esc(a.pepSugerido) + '</span>') + celda(String(a.vigencia || AC.vig)) +
            '<div class="row">' + (fed ? (f ? btn('fte-editar', 'Editar', { fid: f.id, aid: a.id }) : '') + btn('fte-nueva', '+ Fuente', { aid: a.id }) + btn('fte-adicion', '+ Adición', { aid: a.id }) : '') + '</div></div>').join('')
            : '<p class="small mut">Sin actividades en la vigencia ' + AC.vig + '.</p>') +
          (ed ? '<div class="row" style="margin-top:8px">' + btn('act-nueva', '+ Actividad', { pid: x.id }) + '</div>' : '') + '</details>';
      };
      // Estructura del marco lógico: proyecto → objetivo general → cada objetivo específico → sus productos (con número) → actividades.
      // Si un objetivo específico no está registrado, igual se conserva el nivel en la estructura.
      const objetivos = V.objetivos.map((o) => '<details class="finobj" open><summary><div class="campo"><label>Objetivo específico ' + o.n + ' · ' + o.productos.length + ' producto(s)</label><div class="v' + (o.texto ? '' : ' falta') + '">' +
          (o.texto ? '<b>' + esc(o.texto) + '</b>' : 'Por completar: objetivo específico no registrado') + '</div></div></summary>' + o.productos.map(producto).join('') + '</details>').join('');
      return '<section class="card"><div class="campos"><div class="campo"><label>Vigencia</label><select class="acvig" style="font-weight:700">' + V.vigencias.map((v) => '<option' + (v === AC.vig ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></div>' +
          '<div class="campo" style="grid-column:2/-1"><label>Nombre del proyecto</label><div class="v"><b>' + esc(P.nombre) + '</b></div></div>' +
          '<div class="campo" style="grid-column:1/-1"><label>Objetivo general</label><div class="v' + (P.objetivo ? '' : ' falta') + '">' + (P.objetivo ? esc(P.objetivo) : 'Por completar') + '</div></div></div>' +
        objetivos + '<div class="fingrid fintot" style="margin-top:14px"><div class="v"><b>Total del proyecto</b></div><div class="v n"><b>' + money(total) + '</b></div><div></div><div></div><div></div><span></span></div></section>';
    };
    // Pestaña resumen: datos del proyecto, problema, causas, efectos y población
    const A = P.arbol || null;
    const listaCausas = (L, titulo) => (L || []).filter((c) => c.t).map((c, i) => '<div class="campos" style="margin-top:8px">' + cuadro(titulo + ' ' + (i + 1), esc(c.t), { ancho: true }) +
      ((c.ind || []).filter(Boolean).length ? cuadro(titulo === 'Causa directa' ? 'Causas indirectas' : 'Efectos indirectos', c.ind.filter(Boolean).map((t) => '• ' + esc(t)).join('<br>'), { ancho: true }) : '') + '</div>').join('');
    const resumen = '<section class="card"><div class="row spread"><span class="lab">Datos del proyecto</span>' + (ed ? '<div class="row">' + btn('proy-editar', 'Editar nombre y objetivo') + btn('ficha', 'Editar datos básicos, problema y causas') + '</div>' : '') + '</div>' +
        '<div class="campos" style="margin-top:4px">' + cuadro('Nombre del proyecto', esc(P.nombre), { ancho: true }) + cuadro('PI del banco', esc(P.codigoBanco || '')) + cuadro('PI externo', esc(P.codigoPi || '')) +
        cuadro('BPIN', esc(P.bpin || ''), { falta: !P.bpin }) + cuadro('Estado', esc(P.estado || '')) + cuadro('Sector', esc(P.sector || '')) + cuadro('Dependencia', esc(P.dependencia || ''), { ancho: true }) +
        cuadro('Responsable', esc(P.responsable || '')) + cuadro('Territorio', esc(P.territorio || '')) + cuadro('Costo total', money(P.costoTotal ?? P.costoActividades), { num: true }) +
        cuadro('Valor definitivo ' + AC.vig, money(V.definitivo), { num: true }) + cuadro('Objetivo general', P.objetivo ? esc(P.objetivo) : '', { ancho: true, falta: !P.objetivo }) + '</div><div id="acform-proy"></div></section>' +
      '<section class="card"><span class="lab">Población</span><div class="campos" style="margin-top:4px">' + cuadro('Población afectada', esc(P.pobAfectada || ''), { ancho: true, falta: !P.pobAfectada }) +
        cuadro('Población objetivo', esc(P.pobObjetivo || ''), { ancho: true, falta: !P.pobObjetivo }) + '</div></section>' +
      '<section class="card"><span class="lab">Problema, causas y efectos</span><div class="campos" style="margin-top:4px">' + cuadro('Problema central', A && A.problema ? esc(A.problema) : '', { ancho: true, falta: !(A && A.problema) }) +
        (A && A.descripcion ? cuadro('Descripción de la situación', esc(A.descripcion), { ancho: true }) : '') + '</div>' +
        (A ? listaCausas(A.causas, 'Causa directa') + listaCausas(A.efectos, 'Efecto directo') : '<p class="small mut">Aún no se ha registrado el árbol de problemas (se carga con el XML de la MGA o en la ficha del proyecto).</p>') + '</section>';
    const nProd = V.objetivos.reduce((t, o) => t + o.productos.length, 0);
    const TABS_AC = [['resumen', 'Resumen del proyecto'], ['cadena', 'Objetivos, productos y actividades (' + nProd + ')'], ['financiero', 'Financiero ' + AC.vig], ['documentos', 'Documentos']];
    const barraVig = '<div class="row">' + (ed ? btn('radicar', 'Radicación inicial ' + (AC.vig + 1) + ': crear las actividades de la nueva vigencia', {}, 'pri') : '') +
        '<label style="margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" class="actodas"' + (AC.todas ? ' checked' : '') + '> Mostrar actividades de todas las vigencias</label>' +
        '<span class="small mut">Cada actividad pertenece a una vigencia (la del valor definitivo o la ejecución). Se muestra la vigencia ' + AC.vig + ' del selector de la barra lateral.</span></div>';
    $main.innerHTML = head('Registro y actualización de proyectos', P.nombre, (P.codigoPi ? 'PI ' + esc(P.codigoPi) + ' · ' : '') + [P.bpin ? 'BPIN ' + esc(P.bpin) : '', esc(P.dependencia || ''), esc(P.estado)].filter(Boolean).join(' · '),
      '<button type="button" class="b" data-acc="volver">← Todos los proyectos</button>') +
      '<div id="acmsg"></div>' +
      '<div class="kpis">' + kpi('Objetivos específicos', R.objetivos, R.sinObjetivoEspecifico ? R.sinObjetivoEspecifico + ' producto(s) sin objetivo' : '', R.sinObjetivoEspecifico) +
        kpi('Productos (metas)', R.productos, R.productosSinMeta ? R.productosSinMeta + ' sin meta' : (R.productosSinActividades ? R.productosSinActividades + ' sin actividades' : ''), R.productosSinMeta || R.productosSinActividades) +
        kpi('Actividades', R.actividades, R.actividadesIncompletas ? R.actividadesIncompletas + ' con datos por completar' : 'Todas completas', R.actividadesIncompletas) +
        kpi('Definitivo ' + AC.vig, short(V.definitivo), 'Costo MGA ' + short(P.costoActividades)) + '</div>' +
      (R.productosSinHomologar ? '<div class="msg bad" style="margin-top:12px">' + R.productosSinHomologar + ' producto(s) sin homologar con una meta del plan de desarrollo: sin esa relación, su avance no cuenta para el plan.</div>' : '') +
      '<div class="tabs" role="tablist" style="margin-top:12px">' + TABS_AC.map(([k, t]) => '<button type="button" class="tab" role="tab" data-actab="' + k + '" aria-selected="' + (AC.tab === k) + '">' + esc(t) + '</button>').join('') + '</div>' +
      '<div data-panel="resumen"' + (AC.tab === 'resumen' ? '' : ' hidden') + '>' + resumen + '</div>' +
      '<div data-panel="cadena"' + (AC.tab === 'cadena' ? '' : ' hidden') + '>' + barraVig +
        '<section class="card"><span class="lab">Marco lógico</span><div class="campos" style="margin-top:4px">' + cuadro('Nombre del proyecto', esc(P.nombre), { ancho: true }) +
        cuadro('Objetivo general', P.objetivo ? esc(P.objetivo) : '', { ancho: true, falta: !P.objetivo }) + '</div></section>' +
        V.objetivos.map(bloqueObjetivo).join('') +
        (ed ? '<div class="row">' + btn('obj-nuevo', '+ Objetivo específico (con su primer producto)', {}, 'pri') + '</div>' : '') + '</div>' +
      '<div data-panel="financiero"' + (AC.tab === 'financiero' ? '' : ' hidden') + '>' + barraVig.replace(/<button[^]*?<\/button>/, '') + '<p class="small mut">Una fila por actividad y fuente: si la fuente cambia, la actividad se repite. Compromisos, obligaciones y pagos están en Ejecución vs PIIP.</p>' +
        filasFin() + '</div>' +
      '<div data-panel="documentos"' + (AC.tab === 'documentos' ? '' : ' hidden') + '><section class="card" id="acdocs"></section></div>' +
      '<p class="help small">Las cargas de <b>presupuesto detallado</b> (FO-M1-P1-24), <b>ejecución presupuestal</b> (Z080, egresos por rubro) y el <b>XML de la MGA</b> actualizan esta estructura solas. Lo registrado aquí queda en la auditoría y reabre el visto bueno del registro.</p>';

    $main.querySelectorAll('.acvig').forEach((c) => { c.onchange = () => cambiarVigencia(Number(c.value)); });
    $main.querySelectorAll('.metavig').forEach((inp) => {
      inp.onclick = (e) => e.preventDefault();   // escribir en el cuadro no despliega/cierra el producto
      inp.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } } };
      inp.onchange = async () => {
        try { await api('/api/actualizacion/' + P.id + '/productos/' + inp.dataset.pid + '/meta-vigencia', { method: 'POST', body: { vigencia: AC.vig, meta: cantIn(inp.value) } });
          inp.closest('.v').classList.toggle('falta', !inp.value.trim()); msg(document.getElementById('acmsg'), 'ok', 'Meta ' + AC.vig + ' guardada.'); }
        catch (er) { msg(document.getElementById('acmsg'), 'bad', er.message); }
      };
    });
    $main.querySelectorAll('.actodas').forEach((c) => { c.onchange = (e) => { AC.todas = e.target.checked; const y = window.scrollY; acDetalle().then(() => window.scrollTo(0, y)); }; });
    $main.querySelectorAll('[data-actab]').forEach((t) => { t.onclick = () => { AC.tab = t.dataset.actab;
      $main.querySelectorAll('[data-actab]').forEach((x) => x.setAttribute('aria-selected', String(x === t)));
      $main.querySelectorAll('[data-panel]').forEach((p) => { p.hidden = p.dataset.panel !== AC.tab; }); }; });
    acDocumentos(P.id, ed);
    const prods = V.objetivos.flatMap((o) => o.productos);
    const prodDe = (pid) => prods.find((x) => x.id === Number(pid));
    const actDe = (aid) => prods.flatMap((x) => x.actividades).find((a) => a.id === Number(aid));
    const fteDe = (fid) => prods.flatMap((x) => x.actividades).flatMap((a) => a.fuentes).find((f) => f.id === Number(fid));
    const objDe = (n) => V.objetivos.find((o) => o.n === Number(n));
    const campo = (c) => '<label style="display:grid;gap:4px;align-content:start">' + esc(c.l) + (c.tipo === 'area' ? '<textarea name="' + c.k + '" rows="3"' + (c.max ? ' maxlength="' + c.max + '"' : '') + '>' + esc(c.v ?? '') + '</textarea>'
      : c.tipo === 'select' ? '<select name="' + c.k + '">' + c.op.map((o) => '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(c.v ?? '') ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>'
      : '<input type="text" name="' + c.k + '" value="' + esc(c.v ?? '') + '"' + (c.max ? ' maxlength="' + c.max + '"' : '') + (c.num ? ' inputmode="decimal"' : '') + (c.lista ? ' list="dl-' + c.k + '" autocomplete="off"' : '') + '>' +
        (c.lista ? '<datalist id="dl-' + c.k + '">' + c.lista.map((o) => '<option value="' + esc(o[0]) + '">' + esc(o[1] || '') + '</option>').join('') + '</datalist>' : '')) + (c.ayuda ? '<span class="small mut">' + c.ayuda + '</span>' : '') + '</label>';
    // Formulario en línea, debajo de la fila o del bloque que lo abrió
    function formulario(ancla, titulo, campos, guardar) {
      document.querySelectorAll('.acform').forEach((x) => x.remove());
      const html = '<form class="acform card" style="margin:8px 0;display:grid;gap:12px"><b>' + esc(titulo) + '</b><div style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">' + campos.map(campo).join('') + '</div><div class="row"><button class="b pri">Guardar</button><button type="button" class="b ghost" data-cancelar>Cancelar</button></div><div class="res"></div></form>';
      let f;
      if (ancla.hasAttribute('data-ancla') && ancla.tagName !== 'SECTION') { ancla.insertAdjacentHTML('afterend', html); f = ancla.nextElementSibling; }
      else { ancla.insertAdjacentHTML('beforeend', html); f = ancla.querySelector('form.acform'); }
      f.querySelector('[data-cancelar]').onclick = () => (f.closest('tr.acform') || f).remove();
      f.onsubmit = async (e) => {
        e.preventDefault();
        const d = Object.fromEntries(new FormData(f));
        try { await guardar(d); const y = window.scrollY; await acDetalle(); window.scrollTo(0, y); }
        catch (er) { msg(f.querySelector('.res'), 'bad', er.message); }
      };
      const primero = f.querySelector('input,textarea,select'); if (primero) primero.focus();
    }
    const etapas = [['', '—']].concat(V.etapas.map((x) => [x, x]));
    const base = '/api/actualizacion/' + P.id;
    const post = (url, body) => api(url, { method: 'POST', body });
    const camposProducto = (x, obj) => [
      { k: 'nombre', l: 'Producto', v: x && x.nombre, max: 400 },
      { k: 'objetivoEspecifico', l: 'Objetivo específico', v: x ? undefined : obj, tipo: 'area', max: 600 },
      { k: 'meta', l: 'Meta (cantidad)', v: x && x.meta, num: true },
      { k: 'unidad', l: 'Unidad de medida', v: x && x.unidad, max: 160 },
      { k: 'indicador', l: 'Indicador de producto', v: x && x.indicador, max: 400 },
    ].filter((c) => !(x && c.k === 'objetivoEspecifico'));
    // Campos de la ficha de la actividad («Datos Plan de Desarrollo» y datos básicos de la tarea)
    const camposTarea = (S) => [
      { k: 'pep', l: 'Elemento PEP', v: S.pep || S._pepSugerido || '', max: 60, ayuda: 'PI del proyecto + número del producto + orden de la actividad. Se puede reemplazar por el del sistema financiero.' },
      { k: 'ccpet', l: 'Tipo de gasto CCPET', v: S.ccpet, max: 40, lista: (V.catalogoCcpet || []).map((c) => [c.codigo, c.nombre]), ayuda: 'Elija de la lista o escriba el código' },
      { k: 'politicaPublica', l: 'Política pública línea estratégica', tipo: 'select', op: [['', '—'], ['SI', 'SI'], ['NO', 'NO']], v: S.politicaPublica },
      { k: 'tipoGasto', l: 'Gasto FBK/GO', tipo: 'select', op: [['', '—'], ['FBK', 'FBK · Formación bruta de capital'], ['GO', 'GO · Gasto operativo']], v: S.tipoGasto },
      { k: 'gastoSocial', l: 'Gasto social', v: S.gastoSocial, max: 60 },
      { k: 'tipoInversion', l: 'Tipo', v: S.tipoInversion || 'Inversión', max: 60 },
      { k: 'presupuestoParticipativo', l: 'Presupuesto participativo', v: S.presupuestoParticipativo || 'N/A', max: 60 },
      { k: 'pasivoExigible', l: 'Pasivo exigible vigencia expirada', v: S.pasivoExigible || 'No aplica', max: 60 },
      ...['01', '02', '03', '04', '05'].map((n) => ({ k: 'trazador' + n, l: 'Tipo trazador ' + n, v: S['trazador' + n] || 'No aplica', max: 120 })),
      { k: 'numeroTarea', l: 'Número de la tarea', v: S.numeroTarea, max: 20 }, { k: 'clasificacion', l: 'Nº clasificación', v: S.clasificacion, max: 10 },
      { k: 'fechaInicio', l: 'Fecha inicio (AAAA-MM-DD)', v: S.fechaInicio, max: 10 }, { k: 'fechaFin', l: 'Fecha final (AAAA-MM-DD)', v: S.fechaFin, max: 10 },
      { k: 'estadoTarea', l: 'Estado', v: S.estadoTarea, max: 40, ayuda: 'Ej.: Creado, Liberado' },
    ];
    const camposFuente = (f) => [
      { k: 'nombre', l: 'Fuente de financiación', v: f && f.nombre, max: 200, ayuda: 'Ej.: SGP Educación, Recursos propios, SGR' },
      { k: 'codigo', l: 'Código de la fuente', v: f && f.codigo, max: 60 },
      { k: 'definitivo', l: 'Valor definitivo ' + AC.vig, v: f && f.definitivo != null ? Math.round(f.definitivo).toLocaleString('es-CO') : '', num: true },
    ];

    $main.onclick = async (e) => {
      const b = e.target.closest('[data-acc]'); if (!b) return;
      const fila = b.closest('[data-ancla]') || b.closest('section'), ds = b.dataset;
      try {
        switch (ds.acc) {
          case 'volver': AC.id = null; return vActualizacion();
          case 'ficha': RUTA = 'proyectos'; history.replaceState(null, '', '#proyectos'); return abrirFicha(P.id, 'problema');
          case 'proy-editar': return formulario(document.getElementById('acform-proy'), 'Nombre y objetivo general', [
            { k: 'nombre', l: 'Nombre del proyecto', v: P.nombre, max: 300 }, { k: 'objetivo', l: 'Objetivo general', v: P.objetivo, tipo: 'area', max: 2000 }],
            (d) => post(base + '/proyecto', d));
          case 'obj-editar': { const o = objDe(ds.obj); return formulario(fila, 'Objetivo específico ' + o.n, [{ k: 'despues', l: 'Objetivo específico', v: o.texto, tipo: 'area', max: 600 }],
            (d) => post(base + '/objetivo', { antes: o.texto, despues: d.despues })); }
          case 'obj-nuevo': return formulario(b.parentElement, 'Nuevo objetivo específico y su primer producto', camposProducto(null, ''),
            (d) => { if (!String(d.objetivoEspecifico || '').trim()) throw new Error('Escribe el objetivo específico.'); return post(base + '/productos', { ...d, meta: cantIn(d.meta) }); });
          case 'prod-nuevo': { const o = objDe(ds.obj); return formulario(fila, 'Nuevo producto (meta)', camposProducto(null, o.texto), (d) => post(base + '/productos', { ...d, meta: cantIn(d.meta) })); }
          case 'prod-editar': { const x = prodDe(ds.pid); return formulario(fila, 'Producto (meta)', camposProducto(x), (d) => post(base + '/productos/' + x.id, { ...d, meta: cantIn(d.meta) })); }
          case 'prod-quitar': { const x = prodDe(ds.pid); if (!confirm('¿Quitar el producto «' + x.nombre + '» y sus actividades? Queda en la auditoría.')) return;
            await post(base + '/productos/' + x.id + '/quitar'); return acDetalle(); }
          case 'act-nueva': return formulario(fila, 'Nueva actividad (vigencia ' + AC.vig + ')', [{ k: 'nombre', l: 'Actividad (descripción completa)', max: 400 }, { k: 'etapa', l: 'Etapa', tipo: 'select', op: etapas, v: 'Inversión' }, { k: 'costo', l: 'Costo actividad', num: true }].concat(camposTarea({})),
            (d) => post(base + '/productos/' + ds.pid + '/actividades', { ...d, costo: pesosIn(d.costo), vigencia: AC.vig }));
          case 'act-editar': { const a = actDe(ds.aid); return formulario(fila, 'Actividad', [{ k: 'nombre', l: 'Actividad (descripción completa)', v: a.nombre, max: 400 }, { k: 'etapa', l: 'Etapa', tipo: 'select', op: etapas, v: a.etapa },
            { k: 'costo', l: 'Costo actividad', v: a.costo != null ? Math.round(a.costo).toLocaleString('es-CO') : '', num: true }, { k: 'productoId', l: 'Producto al que pertenece', tipo: 'select', op: prods.map((x) => [x.id, x.nombre.slice(0, 90)]), v: ds.pid }].concat(camposTarea({ ...(a.ficha || {}), _pepSugerido: a.pepSugerido })),
            (d) => post(base + '/actividades/' + a.id, { ...d, costo: pesosIn(d.costo) })); }
          case 'act-quitar': { const a = actDe(ds.aid); if (!confirm('¿Quitar la actividad «' + a.nombre + '»? Queda en la auditoría.')) return;
            await post(base + '/actividades/' + a.id + '/quitar'); return acDetalle(); }
          case 'homologar': {
            const x = prodDe(ds.pid);
            if (ds.key) { const g = V.metasPlan.find((m) => m.key === ds.key); if (!confirm('¿Homologar «' + x.nombre + '» con la meta «' + (g ? g.texto : '') + '»?')) return;
              await post('/api/proyectos/' + P.id + '/productos/' + x.id + '/homologar', { metaKey: ds.key, vigencia: AC.vig }); return acDetalle(); }
            const ops = V.metasPlan.slice().sort((a, b) => ((b.codigoProducto === x.codigoCatalogo) - (a.codigoProducto === x.codigoCatalogo)) || String(a.linea).localeCompare(String(b.linea)));
            return formulario(fila, 'Meta del plan de desarrollo para «' + x.nombre.slice(0, 80) + '»', [
              { k: 'metaKey', l: 'Meta del plan (primero las del mismo código de producto ' + (x.codigoCatalogo || '') + ')', tipo: 'select', v: x.metaPlan ? x.metaPlan.key : '',
                op: [['', '— Sin meta del plan (solo transcripción) —']].concat(ops.map((m) => [m.key, (m.codigoProducto === x.codigoCatalogo ? '★ ' : '') + '[' + (m.codigoProducto || 's/c') + '] L' + m.linea + ' · ' + m.texto.slice(0, 140)])) },
              { k: 'transcripcion', l: 'Transcripción literal de la meta (si se deja vacía, se copia el texto del plan)', tipo: 'area', v: x.metaPlan ? x.metaPlan.transcripcion : '', max: 1000 }],
              (d) => post('/api/proyectos/' + P.id + '/productos/' + x.id + '/homologar', { metaKey: d.metaKey || null, transcripcion: d.transcripcion, vigencia: AC.vig }));
          }
          case 'radicar': {
            const hacia = AC.vig + 1;
            if (!confirm('Radicación inicial ' + hacia + ': se crean las actividades de la vigencia ' + hacia + ' a partir de las de ' + AC.vig + ' (mismo producto, nombre, costo y datos del plan de desarrollo; sin fondos ni valores, que llegan con el presupuesto ' + hacia + '). ¿Continuar?')) return;
            const r = await post(base + '/radicacion-inicial', { desde: AC.vig, hacia });
            msg(document.getElementById('acmsg'), 'ok', r.actividades + ' actividad(es) creadas para la vigencia ' + hacia + '. Cambie la vigencia en la barra lateral a ' + hacia + ' para verlas y completarlas.');
            return;
          }
          case 'fte-nueva': { const a = actDe(ds.aid); return formulario(fila, 'Nueva fuente para «' + a.nombre.slice(0, 80) + '» (la actividad se repite por cada fuente)', camposFuente(null),
            (d) => post('/api/proyectos/' + P.id + '/actividades/' + a.id + '/fuentes', { ...d, definitivo: pesosIn(d.definitivo), vigencia: AC.vig })); }
          case 'fte-adicion': { const a = actDe(ds.aid); return formulario(fila, 'Adición para «' + a.nombre.slice(0, 80) + '»: más dinero para la misma actividad (de otra fuente o de la misma)',
            camposFuente(null).concat([{ k: 'observacion', l: 'Explicación de la adición', tipo: 'area', max: 500, ayuda: 'Puede completarse después' }]),
            (d) => post('/api/proyectos/' + P.id + '/actividades/' + a.id + '/fuentes', { ...d, definitivo: pesosIn(d.definitivo), vigencia: AC.vig, adicion: true })); }
          case 'fte-editar': { const f = fteDe(ds.fid); return formulario(fila, 'Fuente de financiación', camposFuente(f),
            (d) => post('/api/proyectos/' + P.id + '/fuentes/' + f.id, { ...d, definitivo: pesosIn(d.definitivo), vigencia: AC.vig })); }
        }
      } catch (er) { msg(document.getElementById('acmsg'), 'bad', er.message); }
    };
  }

  // ---------- MÓDULOS DEL PROTOTIPO: Formulación IA, Fuentes, Contratación, Informes ----------
  const AURORA = 'https://proyectoaurora.co/tenant/projects';
  let ABRIR = null;   // acción a abrir al llegar a Proyectos: 'mga' | 'nuevo'

  async function vFormulacion() {
    const L = await api('/api/proyectos');
    const enF = L.proyectos.filter((p) => p.estado === 'En formulación');
    $main.innerHTML = head('Módulo 1', 'Formulación con inteligencia artificial', 'La formulación MGA se hace en AuroraApp. Cuando el proyecto tenga su MGA, exporta el XML de resumen del proyecto y súbelo aquí para crear su ficha con el árbol de problemas, los productos y las actividades.') +
      '<div class="grid3">' +
      '<div class="modlink"><span class="kick">Paso 1</span><h3>Formular en AuroraApp</h3><p>Usa el formulador con IA para construir el proyecto con cumplimiento normativo MGA.</p><a class="b pri" href="' + AURORA + '" target="_blank" rel="noopener">Abrir AuroraApp ↗</a></div>' +
      '<div class="modlink"><span class="kick">Paso 2</span><h3>Traer la MGA al banco</h3><p>Sube el XML de la MGA Web (ProjectSummary.xml): problema, causas, efectos, objetivo, productos con su meta y actividades con su costo.</p>' +
        (L.puedeCrear ? '<button type="button" class="b pri" data-abrir="mga">Importar desde MGA (XML)</button>' : '<p class="help small">Tu rol solo consulta.</p>') + '</div>' +
      '<div class="modlink"><span class="kick">O empieza en blanco</span><h3>Crear proyecto manualmente</h3><p>Registra la idea y construye aquí el árbol de problemas.</p>' +
        (L.puedeCrear ? '<button type="button" class="b" data-abrir="nuevo">Nuevo proyecto</button>' : '') + '</div></div>' +
      '<section class="card"><h2>Proyectos en formulación</h2>' + (enF.length ? '<div class="plist">' + enF.map((p) => '<button type="button" class="prow" data-p="' + p.id + '"><div class="pn"><b>' + esc(p.nombre) + '</b><span>' + (p.bpin ? 'BPIN ' + esc(p.bpin) + ' · ' : '') + esc(p.dependencia || '') + '</span></div><div class="mc hide"><span>Árbol</span><b>' + (p.tieneArbol ? '<span class="pill ok">Listo</span>' : '<span class="pill na">Pendiente</span>') + '</b></div><div class="mc hide"></div><div>' + pillEstado(p.estado) + '</div></button>').join('') + '</div>'
        : '<p class="help">No hay proyectos en formulación. Los que crees o importes desde la MGA aparecerán aquí.</p>') + '</section>';
    $main.querySelectorAll('[data-abrir]').forEach((b) => { b.onclick = () => { ABRIR = b.dataset.abrir; ir('proyectos'); }; });
    $main.querySelectorAll('[data-p]').forEach((b) => { b.onclick = async () => { pintarNav('proyectos'); await abrirFicha(b.dataset.p, 'resumen'); }; });
  }

  async function vFuentes() {
    const F = await api('/api/fuentes');
    let h = head('Módulo', 'Fuentes de financiación del municipio', 'Presupuesto y ejecución por fuente, según el Anexo 1 y el último reporte de ejecución presupuestal cargado.');
    if (!(F.anexo && F.anexo.filas.length) && !F.sap && !F.actividades.length) { $main.innerHTML = h + vacio('fuentes de financiación'); return; }
    if (F.anexo && F.anexo.filas.length) {
      const G = {}, T = { pd: 0, comp: 0, obl: 0, pag: 0 };
      F.anexo.filas.forEach((f) => { const g = G[f.g] || (G[f.g] = { g: f.g, rows: [], pd: 0, comp: 0 }); g.rows.push(f); g.pd += f.pd; g.comp += f.comp; ['pd', 'comp', 'obl', 'pag'].forEach((k) => { T[k] += f[k]; }); });
      h += '<section class="kpis">' + kpi('Presupuesto definitivo', short(T.pd), 'Anexo 1 · corte ' + (F.anexo.corte || '—')) + kpi('Compromisos', short(T.comp), pct(T.pd ? T.comp / T.pd : null)) + kpi('Obligaciones', short(T.obl), pct(T.pd ? T.obl / T.pd : null)) + kpi('Pagos', short(T.pag), pct(T.pd ? T.pag / T.pd : null)) + '</section>';
      Object.values(G).forEach((g) => {
        h += '<section class="card"><div class="row spread"><h2>' + esc(g.g || 'Sin grupo') + '</h2><span class="help">' + short(g.comp) + ' comprometido de ' + short(g.pd) + ' (' + pct(g.pd ? g.comp / g.pd : null) + ')</span></div><div class="tw"><table><thead><tr><th>Código</th><th>Fuente</th><th class="n">Presup. inicial</th><th class="n">Presup. definitivo</th><th class="n">Compromisos</th><th class="n">Obligaciones</th><th class="n">Pagos</th><th>% comp.</th></tr></thead><tbody>' +
          g.rows.map((f) => '<tr><td>' + esc(f.c) + '</td><td>' + esc(f.n) + '</td><td class="n">' + money(f.pi) + '</td><td class="n">' + money(f.pd) + '</td><td class="n">' + money(f.comp) + '</td><td class="n">' + money(f.obl) + '</td><td class="n">' + money(f.pag) + '</td><td>' + bar(f.pd ? f.comp / f.pd : null) + '</td></tr>').join('') + '</tbody></table></div></section>';
      });
    }
    if (F.sap) {
      h += '<section class="card"><div class="row spread"><h2>Ejecución según el sistema financiero</h2><span class="help">Corte ' + esc(F.sap.corte) + '</span></div><div class="tw"><table><thead><tr><th>Fondo</th><th>Nombre</th><th class="n">Elementos PEP</th><th class="n">Definitivo</th><th class="n">Obligaciones</th><th class="n">Pagos</th><th>% obligado</th></tr></thead><tbody>' +
        F.sap.filas.map((f) => '<tr><td>' + esc(f.fondo) + '</td><td>' + esc(f.nombre) + '</td><td class="n">' + f.peps + '</td><td class="n">' + money(f.definitivo) + '</td><td class="n">' + money(f.obligaciones) + '</td><td class="n">' + money(f.pagos) + '</td><td>' + bar(f.definitivo ? f.obligaciones / f.definitivo : null) + '</td></tr>').join('') + '</tbody></table></div></section>';
    }
    if (F.actividades.length) {
      h += '<section class="card"><h2>Fuentes asignadas a actividades de proyectos</h2><div class="tw"><table><thead><tr><th>Código</th><th>Fuente</th><th class="n">Actividades</th><th class="n">Proyectos</th><th class="n">Vinculadas a PEP</th></tr></thead><tbody>' +
        F.actividades.map((f) => '<tr><td>' + esc(f.codigo) + '</td><td>' + esc(f.nombre) + '</td><td class="n">' + f.n + '</td><td class="n">' + f.proyectos + '</td><td class="n">' + f.vinculadas + '</td></tr>').join('') + '</tbody></table></div></section>';
    }
    $main.innerHTML = h;
  }

  // Informes CSV (separador ; y BOM para que Excel en español los abra bien)
  const csvCelda = (v) => { const s = String(v == null ? '' : v); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const n2 = (v) => (v == null || !isFinite(v) ? '' : (Math.round(v * 100) / 100).toFixed(2).replace('.', ','));
  const p2 = (v) => (v == null || !isFinite(v) ? '' : n2(v * 100));
  function descargarCsv(nombre, filas) {
    const txt = '﻿' + filas.map((r) => r.map(csvCelda).join(';')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
    a.download = nombre + '_' + (YO.tenant.codigo_dane) + '_' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  async function vInformes() {
    const [{ pdm }, { piip }, L, F] = await Promise.all([api(qv('/api/pdm')), api('/api/piip'), api('/api/proyectos'), api('/api/fuentes')]);
    const R = [
      ['html', 'Banco de proyectos en HTML', 'Un solo archivo para abrir en cualquier navegador, sin ingreso: resumen, proyectos con su ficha y metas del PDM. «De consulta» es solo lectura; «de formulador» permite editar sin conexión y luego cargar los cambios en Cargar datos. Sin usuarios ni datos personales.', L.proyectos.length > 0],
      ['matriz', 'Matriz de indicadores actualizada (Excel)', 'El mismo Anexo 1 cargado, con Presupuesto definitivo, Obligaciones y Pagos de la vigencia actualizados desde la ejecución de los proyectos. Solo meses con visto bueno «idóneo».', !!pdm],
      ['lineas', 'Resumen por línea estratégica', 'Cumplimiento 2024-2026, avance del cuatrienio e inversión por línea (informe al Concejo).', !!pdm],
      ['metas', 'Matriz de metas', 'Las metas del PDM con su línea, sector, responsable, cumplimiento por año y avance.', !!pdm],
      ['ods', 'Aporte a los ODS', 'Metas, metas al día, rezagadas, proyectos e inversión por Objetivo de Desarrollo Sostenible.', !!(pdm && pdm.ods.length)],
      ['piip', 'Seguimiento PIIP por BPIN', 'Costo vigente, obligado, obligado del mes y avance físico del último mes cargado.', !!piip],
      ['proyectos', 'Consolidado de proyectos', 'Proyectos del banco con BPIN, dependencia, estado y árbol de problemas.', L.proyectos.length > 0],
      ['fuentes', 'Ejecución por fuente', 'Presupuesto y ejecución por fuente de financiación (Anexo 1).', !!(F.anexo && F.anexo.filas.length)],
      ['accion', 'Plan de Acción', 'Formato municipal de 53 columnas: meta (transcripción), producto MGA, proyecto, actividades, fuente y obligado acumulado por mes. Una fila por actividad y fuente.', L.proyectos.length > 0],
      ['indicativo', 'Plan Indicativo', 'Metas con línea base, meta del cuatrienio y programación por vigencia.', false],
    ];
    $main.innerHTML = head('Informes', 'Informes para descargar', 'Cada informe se descarga como CSV y abre en Excel. Los datos salen de lo que está guardado en el banco en este momento.') +
      '<div class="grid3">' + R.map((r) => '<div class="modlink"><h3>' + esc(r[1]) + '</h3><p>' + esc(r[2]) + '</p>' +
        (r[0] === 'indicativo' ? '<span class="pill na">Próximamente</span>' : '<button type="button" class="b' + (r[3] ? ' pri' : '') + '" data-rep="' + r[0] + '"' + (r[3] ? '' : ' disabled title="Aún no hay datos cargados"') + '>' + (r[0] === 'matriz' ? 'Descargar Excel' : r[0] === 'html' ? 'HTML de consulta' : 'Descargar CSV') + '</button>') +
        (r[0] === 'html' && r[3] && puede('proyecto.editar') ? ' <button type="button" class="b" data-rep="html" data-modo="formulador">HTML de formulador (editable)</button>' : '') + '</div>').join('') + '</div>';
    const yn = (v) => (v === 'si' ? 'Sí' : v === 'no' ? 'No' : 'N/A');
    const gen = {
      lineas: () => [['Línea', 'Nombre', 'Metas', 'Avance 2024-2026 (%)', 'Avance cuatrienio (%)', 'Cumplidas 2026', 'Programadas 2026', 'Con rezago', 'Inversión programada 2026', 'Compromisos 2026', 'Ejecución financiera 2026 (%)']]
        .concat(pdm.lineas.map((l) => [l.l, l.n, l.metas, p2(l.av3), p2(l.avC), l.c26, l.p26, l.rez, n2(l.i26), n2(l.comp), p2(l.fin)])),
      metas: () => [['Línea', 'Sector', 'Programa', 'Cód. producto', 'Meta', 'Indicador', 'Responsable', 'Meta cuatrienio', 'Cumplida 2024', 'Cumplida 2025', 'Cumplida 2026', 'Avance cuatrienio (%)', 'ODS', 'BPIN']]
        .concat(pdm.metas.map((m) => [m.l, m.s, m.p, m.c, m.m, m.i, m.r, n2(m.mc), yn(m.y24), yn(m.y25), yn(m.y26), p2(m.avC), m.ods, (m.b || []).join(' ')])),
      ods: () => [['ODS', 'Nombre', 'Metas', 'Al día', 'Con rezago', 'Avance (%)', 'Proyectos', 'Inversión 2024-2026', 'Estado']]
        .concat(pdm.ods.map((o) => [o.ods, o.n, o.metas, o.aldia, o.rez, p2(o.av3), o.nProy, n2(o.inv), o.estado])),
      piip: () => [['Periodo', 'BPIN', 'Proyecto', 'Sector', 'Costo vigente', 'Obligado', 'Obligado del mes', 'Financiero (%)', 'Físico (%)']]
        .concat(piip.bpins.map((b) => [piip.periodoNombre, b.b, b.n, b.s, n2(b.vig), n2(b.obl), b.mes == null ? '' : n2(b.mes), p2(b.pct), p2(b.fis)])),
      proyectos: () => [['PI del banco', 'PI externo', 'BPIN', 'Proyecto', 'Dependencia', 'Línea', 'Estado', 'Árbol de problemas', 'Origen', 'Actualizado']]
        .concat(L.proyectos.map((p) => [p.codigoBanco, p.codigoPi, p.bpin, p.nombre, p.dependencia, p.linea, p.estado, p.tieneArbol ? 'Sí' : 'No', p.origen, p.actualizadoEn])),
      fuentes: () => [['Grupo', 'Código', 'Fuente', 'Presup. inicial', 'Presup. definitivo', 'Compromisos', 'Obligaciones', 'Pagos']]
        .concat(F.anexo.filas.map((f) => [f.g, f.c, f.n, n2(f.pi), n2(f.pd), n2(f.comp), n2(f.obl), n2(f.pag)])),
    };
    $main.querySelectorAll('[data-rep]').forEach((b) => {
      b.onclick = async () => {
        if (b.dataset.rep === 'html') {
          const modo = b.dataset.modo === 'formulador' ? 'formulador' : 'consulta';
          const r = await fetch(qv('/api/exportar/html?modo=' + modo), { credentials: 'same-origin' });
          if (!r.ok) { let m = 'No se pudo generar'; try { m = (await r.json()).error; } catch {} alert(m); return; }
          const a = document.createElement('a');
          a.href = URL.createObjectURL(await r.blob()); a.download = 'Banco_Proyectos_' + YO.tenant.codigo_dane + '_' + VIG + (modo === 'formulador' ? '_formulador' : '') + '_' + new Date().toISOString().slice(0, 10) + '.html';
          document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
          return;
        }
        if (b.dataset.rep === 'matriz') {
          const vig = prompt('Vigencia a actualizar', String(VIG));
          if (!vig) return;
          const r = await fetch('/api/informes/matriz-indicadores?vigencia=' + encodeURIComponent(vig), { credentials: 'same-origin' });
          if (!r.ok) { let m = 'No se pudo generar'; try { m = (await r.json()).error; } catch {} alert(m); return; }
          const a = document.createElement('a');
          a.href = URL.createObjectURL(await r.blob()); a.download = 'Matriz_indicadores_actualizada_' + vig + '_' + YO.tenant.codigo_dane + '.xlsx';
          document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
          return;
        }
        if (b.dataset.rep === 'accion') {
          const vig = prompt('Vigencia del Plan de Acción', String(VIG));
          if (!vig) return;
          const r = await api('/api/informes/plan-accion?vigencia=' + encodeURIComponent(vig));
          descargarCsv('plan_de_accion_' + r.vigencia, [r.columnas].concat(r.filas.map((f) => f.map((x) => (typeof x === 'number' ? n2(x) : x)))));
          if (r.sinProductos.length) alert('Proyectos sin productos MGA (no aparecen en el Plan de Acción): ' + r.sinProductos.join('; '));
          return;
        }
        descargarCsv(b.dataset.rep, gen[b.dataset.rep]());
      };
    });
  }

  // ---------- CONTRATACIÓN (módulo y pestaña de la ficha) ----------
  const CF = { estado: '', q: '', editar: null, abierto: false };
  const pillContrato = (e) => '<span class="pill ' + (e === 'Suspendido' ? 'bad' : (e === 'Terminado' || e === 'Liquidado') ? 'ok' : '') + '">' + esc(e) + '</span>';

  // proyectoFijo: ficha del proyecto (desde la pestaña) o null (módulo general)
  async function bloqueContratos(proyectoFijo) {
    const q = proyectoFijo ? '?proyecto=' + proyectoFijo.proyecto.id : '';
    const [R, L] = await Promise.all([api('/api/contratos' + q), proyectoFijo ? Promise.resolve(null) : api('/api/proyectos')]);
    const editables = proyectoFijo ? (proyectoFijo.permisos.editar ? [proyectoFijo.proyecto] : []) : L.proyectos.filter((p) => p.puedeEditar);
    const puedeReg = puede('contrato.registrar') && editables.length > 0;
    const C = R.contratos.filter((c) => (!CF.estado || c.estado === CF.estado) && (!CF.q || (c.numero + ' ' + c.objeto + ' ' + c.contratista + ' ' + c.proyecto).toLowerCase().includes(CF.q.toLowerCase())));
    const ed = CF.editar ? R.contratos.find((c) => c.id === CF.editar) || null : null;
    const tv = R.contratos.reduce((s, c) => s + (+c.valor || 0), 0), tp = R.contratos.reduce((s, c) => s + (+c.pagado || 0), 0);
    let h = '<section class="kpis">' + kpi('Contratos', R.contratos.length) + kpi('Valor contratado', short(tv)) + kpi('Pagado', short(tp), pct(tv ? tp / tv : null)) +
      kpi('Suspendidos', R.contratos.filter((c) => c.estado === 'Suspendido').length, '', 'warn') + '</section><div id="mCont"></div>';
    if (puedeReg) {
      if (!CF.abierto && !ed) h += '<div><button type="button" class="b pri" id="abrirCont">Registrar contrato</button></div>';
      else {
        const v = ed || {};
        const fuentes = proyectoFijo ? [...new Set(proyectoFijo.cadena.productos.flatMap((p) => p.actividades.flatMap((a) => a.fuentes.map((f) => [f.codigo, f.nombre].filter(Boolean).join(' - ')))))] : [];
        const acts = proyectoFijo ? proyectoFijo.cadena.productos.flatMap((p) => p.actividades.map((a) => [a.id, a.nombre])) : [];
        h += '<form class="card" id="fCont"><div class="row spread"><h2>' + (ed ? 'Editar contrato' : 'Registrar contrato') + '</h2><button type="button" class="b sm ghost" id="cerrarCont">Cancelar</button></div><div class="form">' +
          (proyectoFijo ? '<input type="hidden" name="proyectoId" value="' + proyectoFijo.proyecto.id + '">'
            : '<label class="full">Proyecto<select name="proyectoId" required' + (ed ? ' disabled' : '') + '><option value="">— Selecciona el proyecto —</option>' + editables.map((p) => '<option value="' + p.id + '"' + (v.proyectoId === p.id ? ' selected' : '') + '>' + esc((p.bpin ? p.bpin + ' · ' : '') + p.nombre.slice(0, 90)) + '</option>').join('') + '</select></label>') +
          (acts.length ? '<label class="full">Actividad del proyecto (opcional)<select name="actividadId"><option value="">— Todo el proyecto —</option>' + acts.map(([id, n]) => '<option value="' + id + '"' + (v.actividadId === id ? ' selected' : '') + '>' + esc(n.slice(0, 120)) + '</option>').join('') + '</select></label>' : '') +
          '<label>Número de contrato<input type="text" name="numero" maxlength="60" value="' + esc(v.numero || '') + '"></label>' +
          '<label>Modalidad<select name="modalidad">' + opciones(R.modalidades, v.modalidad) + '</select></label>' +
          '<label>Estado<select name="estado">' + opciones(R.estados, v.estado) + '</select></label>' +
          '<label class="full">Objeto<textarea name="objeto" rows="2" maxlength="2000" required>' + esc(v.objeto || '') + '</textarea></label>' +
          '<label>Contratista<input type="text" name="contratista" maxlength="200" value="' + esc(v.contratista || '') + '"></label>' +
          '<label>NIT / C.C.<input type="text" name="nit" maxlength="30" value="' + esc(v.nit && v.nit !== 'reservado' ? v.nit : '') + '"></label>' +
          '<label>Valor del contrato ($)<input type="text" name="valor" inputmode="decimal" value="' + numTxt(v.valor) + '"></label>' +
          '<label>Valor pagado ($)<input type="text" name="pagado" inputmode="decimal" value="' + numTxt(v.pagado) + '"></label>' +
          '<label>Fecha de inicio<input type="date" name="inicio" value="' + esc(v.inicio || '') + '"></label>' +
          '<label>Plazo (meses)<input type="text" name="plazo" inputmode="decimal" value="' + esc(v.plazo ?? '') + '"></label>' +
          '<label>Avance físico (%)<input type="text" name="avance" inputmode="decimal" value="' + esc(v.avance ?? '') + '"></label>' +
          '<label>Supervisor / interventor<input type="text" name="supervisor" maxlength="200" value="' + esc(v.supervisor || '') + '"></label>' +
          '<label>Fuente de financiación<input type="text" name="fuente" maxlength="200" list="fteList" value="' + esc(v.fuente || '') + '"></label>' +
          '<label class="full">Enlace SECOP<input type="text" name="secop" maxlength="500" placeholder="https://community.secop.gov.co/…" value="' + esc(v.secop || '') + '"></label>' +
          '</div><datalist id="fteList">' + fuentes.map((f) => '<option value="' + esc(f) + '">').join('') + '</datalist>' +
          '<div class="row"><button class="b pri">' + (ed ? 'Guardar cambios' : 'Registrar contrato') + '</button><span class="help small">El NIT o la cédula del contratista es dato personal: no lo ve el perfil Concejo / consulta.</span></div></form>';
      }
    }
    h += '<section class="card"><div class="row spread"><h2>Contratos' + (proyectoFijo ? ' del proyecto' : '') + ' (' + C.length + ')</h2>' +
      '<div class="filters"><select id="fCest" aria-label="Estado"><option value="">Todos los estados</option>' + R.estados.map((x) => '<option' + (CF.estado === x ? ' selected' : '') + '>' + x + '</option>').join('') + '</select>' +
      '<input type="search" id="fCq" placeholder="Buscar contrato, contratista o proyecto" value="' + esc(CF.q) + '"></div></div>' +
      (C.length ? '<div class="tw"><table><thead><tr><th>Contrato</th>' + (proyectoFijo ? '' : '<th>Proyecto</th>') + '<th>Contratista</th><th>Modalidad</th><th class="n">Valor</th><th class="n">Pagado</th><th class="n">Avance</th><th>Estado</th><th></th></tr></thead><tbody>' +
        C.map((c) => '<tr><td><b>' + esc(c.numero || 's/n') + '</b><br><small class="mut">' + esc(String(c.objeto).slice(0, 140)) + '</small><br><small>' + (c.inicio ? 'Inicio ' + esc(c.inicio) : '') + (c.plazo ? ' · ' + esc(c.plazo) + ' meses' : '') +
          (c.actividad ? ' · Actividad: ' + esc(c.actividad.slice(0, 60)) : '') + (c.secop ? ' · <a href="' + esc(c.secop) + '" target="_blank" rel="noopener">SECOP ↗</a>' : '') + '</small></td>' +
          (proyectoFijo ? '' : '<td>' + esc(String(c.proyecto).slice(0, 80)) + (c.bpin ? '<br><small class="mut">BPIN ' + esc(c.bpin) + '</small>' : '') + '</td>') +
          '<td>' + esc(c.contratista) + (c.nit ? '<br><small class="mut">' + esc(c.nit) + '</small>' : '') + '</td><td>' + esc(c.modalidad) + '</td><td class="n">' + money(c.valor) + '</td><td class="n">' + money(c.pagado) + '</td>' +
          '<td class="n">' + (c.avance != null ? esc(c.avance) + ' %' : '—') + '</td><td>' + pillContrato(c.estado) + '</td><td style="white-space:nowrap">' +
          (c.puedeEditar ? '<button type="button" class="b sm" data-cedit="' + c.id + '">Editar</button>' : '') + (puede('contrato.eliminar') ? ' <button type="button" class="b sm danger" data-cdel="' + c.id + '">Eliminar</button>' : '') + '</td></tr>').join('') + '</tbody></table></div>'
        : '<p class="help">Aún no hay contratos registrados.</p>') + '</section>';
    return h;
  }

  function enlazarContratos(repintar) {
    const mC = document.getElementById('mCont');
    const ab = document.getElementById('abrirCont'); if (ab) ab.onclick = () => { CF.abierto = true; CF.editar = null; repintar(); };
    const ce = document.getElementById('cerrarCont'); if (ce) ce.onclick = () => { CF.abierto = false; CF.editar = null; repintar(); };
    const fe = document.getElementById('fCest'); if (fe) fe.onchange = () => { CF.estado = fe.value; repintar(); };
    const fq = document.getElementById('fCq'); if (fq) fq.onchange = () => { CF.q = fq.value; repintar(); };
    $main.querySelectorAll('[data-cedit]').forEach((b) => { b.onclick = () => { CF.editar = +b.dataset.cedit; CF.abierto = true; repintar(); window.scrollTo(0, 0); }; });
    $main.querySelectorAll('[data-cdel]').forEach((b) => {
      b.onclick = async () => {
        if (!confirm('¿Eliminar este contrato? Queda copia en la bitácora de auditoría.')) return;
        try { await api('/api/contratos/' + b.dataset.cdel + '/eliminar', { method: 'POST' }); await repintar(); msg(document.getElementById('mCont'), 'ok', 'Contrato eliminado.'); } catch (e) { msg(mC, 'bad', e.message); }
      };
    });
    const f = document.getElementById('fCont');
    if (f) f.onsubmit = async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(f));
      ['valor', 'pagado'].forEach((k) => { body[k] = numEnviar(body[k]); });
      ['plazo', 'avance'].forEach((k) => { body[k] = String(body[k] || '').replace(',', '.'); });
      try {
        await api(CF.editar ? '/api/contratos/' + CF.editar : '/api/contratos', { method: 'POST', body });
        const era = CF.editar; CF.editar = null; CF.abierto = false;
        await repintar(); msg(document.getElementById('mCont'), 'ok', era ? 'Contrato actualizado.' : 'Contrato registrado.');
      } catch (er) { msg(mC, 'bad', er.message); window.scrollTo(0, 0); }
    };
  }

  async function vContratacion() {
    const pintar = async () => {
      $main.innerHTML = head('Módulo 4', 'Contratación', 'Registra los contratos de cada proyecto: modalidad, contratista, valor, plazo, avance, supervisión y enlace SECOP. Si eliges la actividad, el Plan de Acción la marca como «requiere contrato».') + await bloqueContratos(null);
      enlazarContratos(pintar);
    };
    CF.abierto = false; CF.editar = null;
    await pintar();
  }

  // ---------- VISTO BUENO (idóneo) del viabilizador ----------
  const VOBO_TXT = { aprobado: 'Idóneo', devuelto: 'Devuelto', pendiente: 'Pendiente de revisión' };
  const pillVobo = (e) => '<span class="pill ' + (e === 'aprobado' ? 'ok' : e === 'devuelto' ? 'bad' : 'warn') + '">' + esc(VOBO_TXT[e] || e) + '</span>';
  const pieVobo = (u) => (u ? '<div class="small mut">' + esc(VOBO_TXT[u.decision]) + ' por ' + esc(u.por || '—') + ' · ' + fecha(u.en) + (u.observacion ? ' — «' + esc(u.observacion) + '»' : '') + '</div>' : '<div class="small mut">Sin revisión todavía.</div>');

  // Insignias para el encabezado de la ficha
  function insigniasVobo(V) {
    if (!V) return '';
    const m = V.meses[0];
    return '<div class="row small" style="justify-content:flex-end">Registro: ' + pillVobo(V.registro.estado) + (m ? ' · ' + esc(m.nombre) + ': ' + pillVobo(m.estado) : '') + '</div>';
  }

  // Botones Idóneo / Devolver con observación
  const botonesVobo = (tipo, vig, mes) => '<div class="row" style="margin-top:6px"><input type="text" placeholder="Observación (obligatoria si devuelves)" data-vobs="' + tipo + '-' + (vig || 0) + '-' + (mes || 0) + '" maxlength="2000" style="flex:1;min-width:220px">' +
    '<button type="button" class="b sm pri" data-vobo="aprobado" data-tipo="' + tipo + '" data-vig="' + (vig || '') + '" data-mes="' + (mes || '') + '">Idóneo</button>' +
    '<button type="button" class="b sm danger" data-vobo="devuelto" data-tipo="' + tipo + '" data-vig="' + (vig || '') + '" data-mes="' + (mes || '') + '">Devolver</button></div>';

  function vistaVobo() {
    const V = FICHA.vobo, r = V.registro;
    let h = '<section class="card"><div class="row spread"><h2>Registro inicial del proyecto</h2>' + pillVobo(r.estado) + '</div>' +
      '<p class="help">Ficha, árbol de problemas, productos, actividades, homologación y fuentes. Último cambio: ' + fecha(r.cambio.en) + (r.cambio.por ? ' por ' + esc(r.cambio.por) : '') + '.</p>' + pieVobo(r.ultimo) +
      (V.puedeDar && r.estado !== 'aprobado' ? botonesVobo('registro') : '') + '</section>';
    h += '<section class="card"><h2>Ejecución de cada mes</h2>' + (V.meses.length
      ? '<div class="tw"><table><thead><tr><th>Mes (corte)</th><th>Origen</th><th class="n">Definitivo</th><th class="n">Compromisos</th><th class="n">Obligaciones</th><th class="n">Pagos</th><th>Visto bueno</th></tr></thead><tbody>' +
        V.meses.map((m) => '<tr><td>' + esc(m.nombre) + '</td><td>' + esc(m.origen) + '</td><td class="n">' + money(m.definitivo) + '</td><td class="n">' + money(m.compromisos) + '</td><td class="n">' + money(m.obligaciones) + '</td><td class="n">' + money(m.pagos) + '</td><td>' + pillVobo(m.estado) + pieVobo(m.ultimo) +
          (V.puedeDar && m.estado !== 'aprobado' ? botonesVobo('mes', m.vigencia, m.mes) : '') + '</td></tr>').join('') + '</tbody></table></div>'
      : '<p class="help">Aún no hay ejecución mensual registrada en las fuentes de las actividades.</p>') +
      '<p class="help small">Si un valor cambia después del visto bueno (carga de ejecución o registro manual), el mes vuelve a quedar pendiente. Nadie puede dar visto bueno a sus propios cambios.</p></section>';
    return h;
  }

  function enlazarVobo(proyectoId, alTerminar) {
    $main.querySelectorAll('[data-vobo]').forEach((b) => {
      b.onclick = async () => {
        const k = b.dataset.tipo + '-' + (b.dataset.vig || 0) + '-' + (b.dataset.mes || 0);
        const obs = ($main.querySelector('[data-vobs="' + k + '"]') || {}).value || '';
        try {
          await api('/api/proyectos/' + (proyectoId || b.dataset.p) + '/vobo', { method: 'POST', body: { tipo: b.dataset.tipo, vigencia: b.dataset.vig, mes: b.dataset.mes, decision: b.dataset.vobo, observacion: obs } });
          await alTerminar(b.dataset.vobo === 'aprobado' ? 'Marcado como idóneo.' : 'Devuelto con observación.');
        } catch (e) { alert(e.message); }
      };
    });
  }

  // Bandeja del viabilizador (módulo de la barra lateral)
  async function vVobo(aviso) {
    const R = await api('/api/vobo/pendientes');
    CUENTA.vobo = R.pendientes.reduce((s, x) => s + (x.registro.estado !== 'aprobado' ? 1 : 0) + x.meses.length, 0) || 0;
    pintarNav('vobo');
    let h = head('Visto bueno', 'Revisión de lo registrado', 'El viabilizador marca como <b>idóneo</b> el registro inicial de cada proyecto y la ejecución de cada mes, o lo devuelve con observación.') + (aviso ? '<div class="msg ok">' + esc(aviso) + '</div>' : '');
    if (!R.pendientes.length) { $main.innerHTML = h + '<div class="empty"><b>No hay nada pendiente de revisión</b><span>Todo lo registrado tiene visto bueno.</span></div>'; return; }
    h += R.pendientes.map((x) => '<section class="card"><div class="row spread"><div><h2>' + esc(x.proyecto.nombre) + '</h2><span class="help">' + (x.proyecto.bpin ? 'BPIN ' + esc(x.proyecto.bpin) + ' · ' : '') + esc(x.proyecto.dependencia || '') + '</span></div><button type="button" class="b sm" data-abrirp="' + x.proyecto.id + '">Abrir ficha</button></div>' +
      (x.registro.estado !== 'aprobado' ? '<div class="edgroup"><div class="row spread"><b>Registro inicial</b>' + pillVobo(x.registro.estado) + '</div><span class="small mut">Último cambio ' + fecha(x.registro.cambio.en) + (x.registro.cambio.por ? ' por ' + esc(x.registro.cambio.por) : '') + '</span>' + pieVobo(x.registro.ultimo) +
        (R.puedeDar ? botonesVobo('registro').replace(/data-vobo=/g, 'data-p="' + x.proyecto.id + '" data-vobo=') : '') + '</div>' : '') +
      x.meses.map((m) => '<div class="edgroup"><div class="row spread"><b>Ejecución ' + esc(m.nombre) + '</b>' + pillVobo(m.estado) + '</div><span class="small">Origen ' + esc(m.origen) + ' · definitivo ' + short(m.definitivo) + ' · obligado ' + short(m.obligaciones) + ' · pagado ' + short(m.pagos) + '</span>' + pieVobo(m.ultimo) +
        (R.puedeDar ? botonesVobo('mes', m.vigencia, m.mes).replace(/data-vobo=/g, 'data-p="' + x.proyecto.id + '" data-vobo=') : '') + '</div>').join('') + '</section>').join('');
    $main.innerHTML = h;
    enlazarVobo(null, (t) => vVobo(t));
    $main.querySelectorAll('[data-abrirp]').forEach((b) => { b.onclick = async () => { pintarNav('proyectos'); await abrirFicha(b.dataset.abrirp, 'vobo'); }; });
  }

  async function iniciar() {
    if (!(await cargarYo())) return;
    if (YO.user.debe_cambiar) return pantallaPassword();
    if (!YO.consentimiento) return pantallaConsentimiento();
    ir(location.hash.slice(1) || 'inicio');
  }
  iniciar();
})();
