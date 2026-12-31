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
      <button type="button" data-fin style="background:#dc2626;color:#fff;border-radius:8px;padding:8px 14px;font-weight:700">Terminar</button>
    </div>
    <video autoplay playsinline muted style="width:100%;max-height:70vh;background:#000;border-radius:10px;cursor:crosshair;object-fit:contain"></video>
    <p style="font-size:12px;opacity:.7;margin:6px 0">Haga clic sobre la imagen para señalarle al cliente dónde tocar.</p>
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
    if (m.t === 'fin') { cerrar(false); estado.textContent = 'El cliente dejó de compartir.'; }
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
        estado.textContent = 'El cliente no está compartiendo en este momento. Pídale que toque "Compartir mi pantalla".';
      }, 3000);
    });
  };

  // señalar: se descuentan las franjas negras que deja el video
  video.addEventListener('click', (e) => {
    if (!video.videoWidth) return;
    const r = video.getBoundingClientRect();
    const k = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
    const x = (e.clientX - r.left - (r.width - video.videoWidth * k) / 2) / (video.videoWidth * k);
    const y = (e.clientY - r.top - (r.height - video.videoHeight * k) / 2) / (video.videoHeight * k);
    if (x >= 0 && x <= 1 && y >= 0 && y <= 1) enviar({ t: 'punto', x, y });
  });
  d.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = d.querySelector('input');
    if (i.value.trim()) enviar({ t: 'nota', texto: i.value.trim() });
    i.value = '';
  });
  d.querySelector('[data-fin]').addEventListener('click', () => { cerrar(true); d.close(); });
  d.addEventListener('close', () => cerrar(true));
})();
