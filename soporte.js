// Soporte técnico dentro de la página. El cliente comparte su pantalla (con permiso del navegador),
// el propietario la ve en su panel, señala dónde tocar y le escribe. No puede manejar el equipo.
// La imagen viaja cifrada de un equipo al otro (WebRTC) y no se graba.
(() => {
  'use strict';
  const WHATSAPP = '593958740062';
  const nav = document.getElementById('appNav');
  const boton = document.createElement('button');
  boton.type = 'button';
  boton.id = 'btnSoporte';
  boton.textContent = 'Soporte técnico';
  nav.appendChild(boton);

  const d = document.body.appendChild(document.createElement('dialog'));
  d.id = 'dlgSoporte';
  d.style.cssText = 'width:min(440px,92vw);border:0;border-radius:16px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.35);color:#1f2937';
  d.innerHTML = `
    <h2 class="text-base font-bold mb-2">Soporte técnico</h2>
    <p class="text-sm mb-2">Comparta su pantalla y el técnico la verá para guiarle: le señala dónde tocar y le escribe. No puede manejar su equipo y usted puede cortar cuando quiera.</p>
    <p class="text-sm mb-3">Cuando el navegador pregunte, elija <b>esta pestaña</b>.</p>
    <p class="text-xs mb-3" style="color:#b91c1c">Nunca le pediremos su contraseña ni claves del banco.</p>
    <button type="button" class="btn-primary w-full py-2.5 text-sm mb-2" data-compartir>Compartir mi pantalla</button>
    <p class="text-xs mb-2" data-estado></p>
    <a class="text-xs" style="display:block;text-align:center;text-decoration:underline;margin-bottom:10px" data-wa target="_blank" rel="noopener">Avisar además por WhatsApp (opcional)</a>
    <button type="button" class="btn-outline w-full py-2 text-sm" data-cerrar>Cerrar</button>`;

  // barra visible todo el tiempo que se comparte
  const barra = document.body.appendChild(document.createElement('div'));
  barra.id = 'barraSoporte';
  barra.style.cssText = 'display:none;position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:100000;background:#111827;color:#fff;border-radius:14px;padding:10px 14px;gap:12px;align-items:center;font-size:13px;max-width:92vw;box-shadow:0 10px 30px rgba(0,0,0,.4)';
  barra.innerHTML = '<span data-texto></span><button type="button" data-cortar style="background:#dc2626;color:#fff;border-radius:8px;padding:6px 10px;font-weight:700;white-space:nowrap">Dejar de compartir</button>';
  const punto = document.body.appendChild(document.createElement('div'));
  punto.id = 'puntoSoporte';
  punto.style.cssText = 'display:none;position:fixed;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;border:5px solid #f59e0b;background:rgba(245,158,11,.25);z-index:100001;pointer-events:none';

  const estado = d.querySelector('[data-estado]');
  const wa = d.querySelector('[data-wa]');
  const texto = (t) => { barra.querySelector('[data-texto]').textContent = t; };
  let sesion = null; // { canal, pantalla, par, pendientes, tiempo }
  let reloj;

  const enviar = (m) => sesion?.canal.send({ type: 'broadcast', event: 'm', payload: m });

  function terminar(avisar = true) {
    if (!sesion) return;
    if (avisar) enviar({ t: 'fin' });
    const s = sesion;
    sesion = null;
    clearTimeout(s.tiempo);
    s.par?.close();
    s.pantalla.getTracks().forEach((t) => t.stop());
    supabaseClient.removeChannel(s.canal);
    barra.style.display = 'none';
    punto.style.display = 'none';
  }

  async function ofrecer() {
    sesion.par?.close();
    const par = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    sesion.par = par;
    sesion.pendientes = [];
    sesion.pantalla.getTracks().forEach((t) => par.addTrack(t, sesion.pantalla));
    par.onicecandidate = (e) => e.candidate && enviar({ t: 'ice', c: e.candidate.toJSON() });
    par.onconnectionstatechange = () => {
      if (!sesion || sesion.par !== par) return;
      if (par.connectionState === 'connected') texto('Soporte está viendo su pantalla.');
      if (par.connectionState === 'failed') texto('No se pudo conectar. Pruebe con otra red de Internet.');
    };
    await par.setLocalDescription(await par.createOffer());
    enviar({ t: 'oferta', sdp: par.localDescription.sdp });
  }

  async function recibir(m) {
    if (!sesion) return;
    if (m.t === 'hola') return ofrecer();
    if (m.t === 'resp' && sesion.par) {
      await sesion.par.setRemoteDescription({ type: 'answer', sdp: m.sdp });
      for (const c of sesion.pendientes.splice(0)) await sesion.par.addIceCandidate(c);
    }
    if (m.t === 'ice' && sesion.par) {
      if (sesion.par.remoteDescription) await sesion.par.addIceCandidate(m.c);
      else sesion.pendientes.push(m.c);
    }
    if (m.t === 'nota') texto('Soporte: ' + String(m.texto).slice(0, 200));
    if (m.t === 'punto') {
      // el punto solo coincide cuando se comparte esta pestaña
      if (sesion.pantalla.getVideoTracks()[0].getSettings().displaySurface !== 'browser' && !window.soporteSiempreSenala) return;
      punto.style.left = Math.min(1, Math.max(0, m.x)) * innerWidth + 'px';
      punto.style.top = Math.min(1, Math.max(0, m.y)) * innerHeight + 'px';
      punto.style.display = 'block';
      clearTimeout(reloj);
      reloj = setTimeout(() => { punto.style.display = 'none'; }, 2500);
    }
    if (m.t === 'fin') { terminar(false); alert('El técnico terminó la sesión de soporte.'); }
  }

  async function compartir() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      estado.textContent = 'Este equipo no permite compartir pantalla desde la página (pasa en celulares). Entre desde una computadora o avísenos por WhatsApp.';
      return;
    }
    let pantalla;
    try {
      pantalla = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false, preferCurrentTab: true });
    } catch (e) {
      estado.textContent = 'No se compartió la pantalla.';
      return;
    }
    terminar();
    const id = crypto.randomUUID(); // solo lo conocen este equipo y el panel del propietario
    const canal = supabaseClient.channel('soporte-' + id);
    sesion = { canal, pantalla, pendientes: [], tiempo: setTimeout(() => terminar(), 30 * 60000) };
    canal.on('broadcast', { event: 'm' }, ({ payload }) => recibir(payload).catch(() => {})).subscribe();
    pantalla.getVideoTracks()[0].addEventListener('ended', () => terminar());
    const { error } = await supabaseClient.rpc('pedir_soporte', { p_detalle: 'sesion:' + id });
    if (error) { terminar(false); estado.textContent = 'No se pudo avisar al técnico: ' + error.message; return; }
    d.close();
    texto('Compartiendo. Esperando que el técnico se conecte…');
    barra.style.display = 'flex';
  }

  boton.addEventListener('click', () => {
    const correo = document.getElementById('correoSesion')?.textContent.trim() || '';
    wa.href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hola, necesito soporte técnico de AcopioCacao. Mi usuario: ${correo}.`)}`;
    estado.textContent = '';
    d.showModal();
  });
  d.querySelector('[data-compartir]').addEventListener('click', compartir);
  d.querySelector('[data-cerrar]').addEventListener('click', () => d.close());
  barra.querySelector('[data-cortar]').addEventListener('click', () => terminar());
  window.addEventListener('pagehide', () => terminar());
})();
