document.getElementById('f').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const fd = new FormData(ev.target), m = document.getElementById('m');
  const btn = ev.target.querySelector('button'); btn.disabled = true;
  try {
    const r = await BP.api('/api/login', { method: 'POST', body: { email: fd.get('email'), password: fd.get('password') }, noRedirect: true });
    location.href = r.destino;
  } catch (e) { BP.msg(m, 'bad', e.message); btn.disabled = false; }
});
