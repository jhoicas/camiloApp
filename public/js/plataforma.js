(async function () {
  const { api, esc, fecha, msg } = BP;
  const yo = await api('/api/yo');
  if (!yo.plataforma) { location.href = '/app'; return; }
  BP.setCsrf(yo.csrf);
  document.getElementById('quien').textContent = yo.user.nombre;
  document.getElementById('salir').onclick = async () => { try { await api('/api/logout', { method: 'POST' }); } finally { location.href = '/ingresar'; } };

  async function lista() {
    const L = await api('/api/plataforma/tenants');
    document.getElementById('lista').innerHTML = '<table><thead><tr><th>DANE</th><th>Municipio</th><th>Departamento</th><th>Categoría</th><th>Plan</th><th class="n">Usuarios</th><th>Estado</th><th>Creado</th></tr></thead><tbody>' +
      L.map((t) => '<tr><td>' + esc(t.codigo_dane) + '</td><td>' + esc(t.nombre) + '</td><td>' + esc(t.departamento) + '</td><td>' + esc(t.categoria || '—') + '</td><td>' + esc(t.plan) + '</td><td class="n">' + t.usuarios + '</td><td>' + esc(t.estado) + '</td><td class="small">' + fecha(t.creado_en) + '</td></tr>').join('') +
      '</tbody></table>';
  }
  document.getElementById('ft').onsubmit = async (e) => {
    e.preventDefault();
    const b = Object.fromEntries(new FormData(e.target)), m = document.getElementById('mt');
    try {
      const r = await api('/api/plataforma/tenants', { method: 'POST', body: b });
      e.target.reset(); await lista();
      m.innerHTML = '<div class="msg ok">Municipio creado. Administrador: ' + esc(r.admin.email) + '. Contraseña temporal (se muestra una sola vez; entréguela por un canal seguro): <code>' + esc(r.admin.passwordTemporal) + '</code></div>';
    } catch (er) { msg(m, 'bad', er.message); }
  };
  lista();
})();
