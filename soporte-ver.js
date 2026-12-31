// Panel del propietario: ver la pantalla que un cliente comparte para darle soporte.
(() => {
  'use strict';
  let s = null; // { canal, par, pendientes, reloj }
  const d = document.body.appendChild(document.createElement('dialog'));
  d.id = 'dlgVer';
  d.style.cssText = 'width:96vw;max-width:1200px;background:#0d1f16;color:#fff;border:1px solid #2a4a38;border-radius:16px;padding:14px';
  d.innerHTML = `
    <div style="display:flex;justify-content:space-between;gap:12px;align-items:center;margin-bottom:8px">
      <span data-estado style="font-size:14px"></span>
      <span style="margin-left:auto"></span>
      <button type="button" data-pedir style="background:#2563eb;color:#fff;border-radius:8px;padding:8px 14px;font-weight:700">Pedir control</button>
      <button type="button" data-completa style="border:1px solid #2a4a38;color:#fff;border-radius:8px;padding:8px 14px">Pantalla completa</button>
      <button type="button" data-fin style="background:#dc2626;color:#fff;border-radius:8px;padding:8px 14px;font-weight:700">Terminar</button>
    </div>
    <video autoplay playsinline muted tabindex="0" style="width:100%;max-height:70vh;background:#000;border-radius:10px;cursor:crosshair;object-fit:contain"></video>
    <p style="font-size:12px;opacity:.7;margin:6px 0"><span data-modo>Haga clic sobre la imagen para señalarle al cliente dónde tocar.</span></p>
    <form style="display:flex;gap:8px"><input type="text" maxlength="200" placeholder="Escriba una indicación para el cliente" style="flex:1;margin:0"><button type="submit" style="background:#22c55e;color:#06210f;border-radius:8px;padding:8px 16px;font-weight:700">Enviar</button></form>`;
  const video = d.querySelector('video');
  const estado = d.querySelector('[data-estado]');
  const enviar = (m) => s?.canal.send({ type: 'broadcast', event: 'm', payload: m });

  function cerrar(avisar) {
    if (s) {
      if (avisar) enviar({ t: 'fin' });
      const v = s;
      s = null;
      clearInterval(v.reloj);
      v.par?.close();
      sb.removeChannel(v.canal);
    }
    video.srcObject = null;
    modo(false);
  }

  let control = false;
  function modo(si) {
    control = si;
    video.style.outline = si ? '4px solid #f59e0b' : 'none';
    d.querySelector('[data-pedir]').style.display = si ? 'none' : '';
    d.querySelector('[data-modo]').textContent = si
      ? 'TIENE EL CONTROL: haga clic, escriba y use la rueda sobre la imagen. En las listas use las flechas arriba y abajo.'
      : 'Haga clic sobre la imagen para señalarle al cliente dónde tocar. Para manejarla, pídale que toque "Permitir control".';
    if (si) video.focus();
  }

  async function recibir(m) {
    if (!s) return;
    if (m.t === 'oferta') {
      clearInterval(s.reloj);
      s.par?.close();
      const par = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
      s.par = par;
      par.ontrack = (e) => { video.srcObject = e.streams[0]; };
      par.onicecandidate = (e) => e.candidate && enviar({ t: 'ice', c: e.candidate.toJSON() });
      par.onconnectionstatechange = () => {
        if (s?.par !== par) return;
        if (par.connectionState === 'connected') estado.textContent = 'Conectado: está viendo la pantalla del cliente.';
        if (par.connectionState === 'failed') estado.textContent = 'No se pudo conectar. La red de alguno de los dos lo impide.';
      };
      await par.setRemoteDescription({ type: 'offer', sdp: m.sdp });
      for (const c of s.pendientes.splice(0)) await par.addIceCandidate(c);
      await par.setLocalDescription(await par.createAnswer());
      enviar({ t: 'resp', sdp: par.localDescription.sdp });
    }
    if (m.t === 'ice') {
      if (s.par?.remoteDescription) await s.par.addIceCandidate(m.c);
      else s.pendientes.push(m.c);
    }
    if (m.t === 'control') modo(Boolean(m.si));
    if (m.t === 'espera') { clearInterval(s.reloj); estado.textContent = 'Esperando que el cliente toque "Aceptar"…'; }
    if (m.t === 'rechazo') estado.textContent = 'El cliente no aceptó la conexión.';
    if (m.t === 'nota') estado.textContent = 'Cliente: ' + String(m.texto).slice(0, 200);
    if (m.t === 'fin') { cerrar(false); estado.textContent = 'El cliente terminó la sesión.'; }
  }

  window.verPantalla = (id) => {
    cerrar(true);
    estado.textContent = 'Conectando…';
    d.showModal();
    const canal = sb.channel('soporte-' + id);
    s = { canal, pendientes: [] };
    let intentos = 0;
    canal.on('broadcast', { event: 'm' }, ({ payload }) => recibir(payload).catch(() => {})).subscribe((e) => {
      if (e !== 'SUBSCRIBED' || s?.canal !== canal) return;
      enviar({ t: 'hola' });
      s.reloj = setInterval(() => {
        if (++intentos < 5) return enviar({ t: 'hola' });
        clearInterval(s.reloj);
        estado.textContent = 'El cliente no está disponible. Pídale que toque "Soporte técnico" y "Pedir soporte".';
      }, 3000);
    });
  };

  // posición dentro de la imagen, descontando las franjas negras que deja el video
  function lugar(e) {
    if (!video.videoWidth) return null;
    const r = video.getBoundingClientRect();
    const k = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
    const x = (e.clientX - r.left - (r.width - video.videoWidth * k) / 2) / (video.videoWidth * k);
    const y = (e.clientY - r.top - (r.height - video.videoHeight * k) / 2) / (video.videoHeight * k);
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
  }
  let ultimo = 0;
  video.addEventListener('click', (e) => {
    const p = lugar(e);
    video.focus();
    if (p) enviar({ t: control ? 'clic' : 'punto', ...p });
  });
  video.addEventListener('mousemove', (e) => {
    const p = control && Date.now() - ultimo > 120 && lugar(e);
    if (p) { ultimo = Date.now(); enviar({ t: 'punto', ...p }); }
  });
  video.addEventListener('keydown', (e) => {
    if (!control || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (e.key !== 'Escape') enviar({ t: 'tecla', k: e.key });
  });
  video.addEventListener('wheel', (e) => {
    const p = control && lugar(e);
    if (!p) return;
    e.preventDefault();
    enviar({ t: 'rueda', ...p, dy: e.deltaY });
  }, { passive: false });
  d.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = d.querySelector('input');
    if (i.value.trim()) enviar({ t: 'nota', texto: i.value.trim() });
    i.value = '';
  });
  d.querySelector('[data-pedir]').addEventListener('click', () => {
    if (!video.videoWidth) return;
    enviar({ t: 'pedir-control' });
    estado.textContent = 'Control pedido: el cliente debe tocar "Permitir control" en su barra.';
  });
  d.querySelector('[data-completa]').addEventListener('click', () => video.requestFullscreen?.());

  // pantalla "Soporte remoto": casilla para el código y pedidos recientes
  const SESION = /sesion:([0-9a-f-]{36})/;
  const pedidos = () => tickets.filter((t) => t.asunto === 'Soporte remoto' && t.estado !== 'cerrado' && SESION.test(t.descripcion || ''));
  const codigoDe = (t) => (t.descripcion.match(/codigo:(\d{9})/) || [])[1] || '';
  const bonito = (c) => c.replace(/(\d{3})(?=\d)/g, '$1 ');
  async function conectar(codigo) {
    await loadAll();
    const t = pedidos().find((p) => codigoDe(p) === codigo);
    if (!t) return toast('No hay un pedido abierto con ese código.', 'error');
    window.verPantalla(t.descripcion.match(SESION)[1]);
  }
  window.renderSoporte = () => {
    const lista = pedidos();
    const c = document.getElementById('content');
    c.innerHTML = `
      <div class="card mb-4">
        <p class="text-[11px] uppercase tracking-wider text-white/50 mb-2">Conectar con el cliente</p>
        <form style="display:flex;gap:10px;flex-wrap:wrap">
          <input inputmode="numeric" placeholder="Código de 9 dígitos" maxlength="11" style="flex:1;min-width:220px;margin:0;font-size:22px;letter-spacing:2px">
          <button type="submit" class="btn-primary" style="padding:10px 28px">Conectar</button>
        </form>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <h3 class="font-display text-base font-bold text-white">Pedidos recientes</h3>
        <button type="button" class="btn-outline" data-actualizar>Actualizar</button>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px">
        ${lista.map((t) => `
          <div class="card">
            <p class="font-semibold text-white">${esc(empresaName(t.empresa_id))}</p>
            <p style="font-size:22px;letter-spacing:2px;color:#4ade80">${bonito(codigoDe(t))}</p>
            <p class="text-xs text-white/40 mb-2">${fmtDate(t.creado_en)}</p>
            <button type="button" class="btn-primary text-xs" data-c="${codigoDe(t)}">Conectar</button>
          </div>`).join('') || '<p class="text-white/40 text-sm">No hay pedidos abiertos.</p>'}
      </div>`;
    c.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); conectar(c.querySelector('input').value.replace(/\D/g, '')); });
    c.querySelector('[data-actualizar]').addEventListener('click', async () => { await loadAll(); renderSection(); });
    c.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => conectar(b.dataset.c)));
  };
  d.querySelector('[data-fin]').addEventListener('click', () => { cerrar(true); d.close(); });
  d.addEventListener('close', () => cerrar(true));
})();
