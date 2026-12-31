// Soporte técnico dentro de la página. El cliente comparte su pantalla (con permiso del navegador),
// el propietario la ve en su panel, señala dónde tocar y le escribe. Con un segundo permiso puede manejar solo esta página, no el resto del equipo.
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
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px">
      <h2 class="text-base font-bold">Soporte remoto</h2>
      <span style="font-size:12px;display:flex;align-items:center;gap:6px"><i data-luz style="width:9px;height:9px;border-radius:50%;background:#9ca3af"></i><span data-red>Sin activar</span></span>
    </div>
    <div style="border:1px solid #e5e7eb;border-radius:14px;padding:14px;margin-bottom:12px">
      <p style="font-size:12px;color:#6b7280">Su código de soporte</p>
      <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
        <b data-codigo style="font-size:30px;letter-spacing:2px;color:#4d7c2a">--- --- ---</b>
        <button type="button" class="btn-outline text-xs" style="padding:6px 10px" data-copiar>Copiar</button>
      </div>
      <p style="font-size:12px;color:#6b7280;margin-top:4px">Díctelo al técnico. Nadie ve su pantalla si usted no toca "Aceptar".</p>
    </div>
    <div data-solicitud style="display:none;border:2px solid #f59e0b;border-radius:14px;padding:14px;margin-bottom:12px">
      <p class="text-sm font-bold mb-1">El técnico quiere ver su pantalla</p>
      <p class="text-xs mb-2">La verá, le señalará dónde tocar y le escribirá. Solo podrá hacer clic y escribir si usted además toca "Permitir control". Elija <b>esta pestaña</b>.</p>
      <div style="display:flex;gap:8px">
        <button type="button" class="btn-primary text-sm" style="flex:1;padding:10px" data-aceptar>Aceptar</button>
        <button type="button" class="btn-danger text-sm" style="flex:1;padding:10px" data-rechazar>Rechazar</button>
      </div>
    </div>
    <button type="button" class="btn-primary w-full py-2.5 text-sm mb-2" data-pedir>Pedir soporte</button>
    <p class="text-xs mb-2" data-estado></p>
    <p class="text-xs mb-2" style="color:#b91c1c">Nunca le pediremos su contraseña ni claves del banco.</p>
    <a class="text-xs" style="display:block;text-align:center;text-decoration:underline;margin-bottom:10px" data-wa target="_blank" rel="noopener">Avisar además por WhatsApp (opcional)</a>
    <button type="button" class="btn-outline w-full py-2 text-sm" data-cerrar>Cerrar</button>`;

  // barra visible todo el tiempo que se comparte
  const barra = document.body.appendChild(document.createElement('div'));
  barra.id = 'barraSoporte';
  barra.style.cssText = 'display:none;position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:100000;background:#111827;color:#fff;border-radius:14px;padding:10px 14px;gap:12px;align-items:center;font-size:13px;max-width:92vw;box-shadow:0 10px 30px rgba(0,0,0,.4)';
  barra.innerHTML = '<span data-texto></span><form style="display:flex;gap:6px;margin:0"><input data-responder maxlength="200" placeholder="Responder…" style="width:150px;margin:0;padding:4px 8px;color:#111;border-radius:8px;font-size:13px"><button type="submit" style="background:#22c55e;color:#06210f;border-radius:8px;padding:4px 10px;font-weight:700">Enviar</button></form><button type="button" data-cortar style="background:#dc2626;color:#fff;border-radius:8px;padding:6px 10px;font-weight:700;white-space:nowrap">Dejar de compartir</button>';
  const permiso = barra.insertBefore(document.createElement('button'), barra.querySelector('[data-cortar]'));
  permiso.type = 'button';
  permiso.style.cssText = 'border-radius:8px;padding:6px 10px;font-weight:700;white-space:nowrap';
  let control = false;
  function darControl(si) {
    control = si;
    permiso.textContent = si ? 'Quitar control' : 'Permitir control';
    permiso.style.background = si ? '#f59e0b' : '#2563eb';
    barra.style.outline = si ? '3px solid #f59e0b' : 'none';
    enviar({ t: 'control', si });
  }
  permiso.addEventListener('click', () => {
    if (control) return darControl(false);
    if (sesion?.pantalla?.getVideoTracks()[0].getSettings().displaySurface !== 'browser' && !window.soporteSiempreSenala) {
      return alert('Para dar el control comparta "esta pestaña". Toque "Dejar de compartir" y pida soporte otra vez.');
    }
    if (confirm('El técnico podrá hacer clic y escribir en AcopioCacao con su usuario. Usted verá todo y puede quitarle el control con el botón o con la tecla Esc. ¿Permitir?')) darControl(true);
  });
  window.addEventListener('keydown', (e) => { if (e.isTrusted && e.key === 'Escape' && control) darControl(false); }, true);

  // Lo que el técnico nunca puede tocar: la barra de soporte, claves, archivos, la firma y cerrar sesión
  const PROHIBIDO = '#barraSoporte, #dlgSoporte, #btnSoporte, #btnLogout, #tabFirma, #seccionFirma, input[type=password], input[type=file]';
  const vetado = (el) => !el || el.closest(PROHIBIDO) || el.closest('label')?.querySelector('input[type=password], input[type=file]');
  let campo = null; // donde escribe el técnico
  let escrito = '';

  function clic(x, y) {
    const el = document.elementFromPoint(x, y);
    if (vetado(el)) return texto('Esa parte solo la puede tocar usted.');
    const destino = el.closest('label')?.control || el;
    if (destino.matches('input, textarea, select')) {
      campo = destino;
      escrito = destino.value;
      destino.focus();
      if (!['checkbox', 'radio', 'button', 'submit'].includes(destino.type)) return;
    }
    (el.closest('button, a, label, input, [onclick]') || el).click();
  }

  function cambiar(valor) {
    campo.value = valor;
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function tecla(k) {
    if (!campo?.isConnected || vetado(campo)) return;
    if (campo.tagName === 'SELECT') {
      const paso = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
      const i = paso ? campo.selectedIndex + paso : [...campo.options].findIndex((o) => o.text.toLowerCase().startsWith(k.toLowerCase()));
      if (i >= 0 && i < campo.options.length) { campo.selectedIndex = i; cambiar(campo.value); }
      return;
    }
    if (k === 'Enter') {
      if (campo.tagName === 'TEXTAREA') return cambiar((escrito += '\n'));
      campo.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
      return campo.form?.requestSubmit();
    }
    if (k !== 'Backspace' && k.length !== 1) return;
    escrito = k === 'Backspace' ? escrito.slice(0, -1) : escrito + k;
    cambiar(escrito); // un número a medio escribir ("12.") queda guardado en "escrito"
  }

  function rueda(x, y, dy) {
    let el = document.elementFromPoint(x, y);
    while (el && !(el.scrollHeight > el.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
    (el || document.scrollingElement).scrollBy(0, dy);
  }
  const punto = document.body.appendChild(document.createElement('div'));
  punto.id = 'puntoSoporte';
  punto.style.cssText = 'display:none;position:fixed;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;border:5px solid #f59e0b;background:rgba(245,158,11,.25);z-index:100001;pointer-events:none';

  const estado = d.querySelector('[data-estado]');
  const wa = d.querySelector('[data-wa]');
  const texto = (t) => { barra.querySelector('[data-texto]').textContent = t; };
  let sesion = null; // { canal, codigo, pantalla, par, pendientes, tiempo }
  let reloj;

  const enviar = (m) => sesion?.canal.send({ type: 'broadcast', event: 'm', payload: m });

  function terminar(avisar = true) {
    if (!sesion) return;
    if (avisar) enviar({ t: 'fin' });
    const s = sesion;
    sesion = null;
    clearTimeout(s.tiempo);
    s.par?.close();
    control = false;
    campo = null;
    s.pantalla?.getTracks().forEach((t) => t.stop());
    supabaseClient.removeChannel(s.canal);
    barra.style.display = 'none';
    punto.style.display = 'none';
    pintar();
  }

  function pintar() {
    const q = (x) => d.querySelector(x);
    q('[data-codigo]').textContent = sesion ? sesion.codigo.replace(/(\d{3})(?=\d)/g, '$1 ') : '--- --- ---';
    q('[data-luz]').style.background = sesion ? '#22c55e' : '#9ca3af';
    q('[data-red]').textContent = !sesion ? 'Sin activar' : sesion.pantalla ? 'En sesión' : 'Listo para conectar';
    q('[data-pedir]').textContent = sesion ? 'Terminar soporte' : 'Pedir soporte';
    if (!sesion || sesion.pantalla) q('[data-solicitud]').style.display = 'none';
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
    if (m.t === 'hola') {
      if (sesion.pantalla) return ofrecer();
      d.querySelector('[data-solicitud]').style.display = 'block';
      if (!d.open) d.showModal();
      return enviar({ t: 'espera' });
    }
    if (!sesion.pantalla) { if (m.t === 'fin') terminar(false); return; }
    if (m.t === 'resp' && sesion.par) {
      await sesion.par.setRemoteDescription({ type: 'answer', sdp: m.sdp });
      for (const c of sesion.pendientes.splice(0)) await sesion.par.addIceCandidate(c);
    }
    if (m.t === 'ice' && sesion.par) {
      if (sesion.par.remoteDescription) await sesion.par.addIceCandidate(m.c);
      else sesion.pendientes.push(m.c);
    }
    if (m.t === 'pedir-control' && sesion.pantalla && !control) {
      texto('El técnico pide el control. Si está de acuerdo, toque "Permitir control".');
      barra.style.outline = '3px solid #2563eb';
    }
    if (m.t === 'nota') texto('Soporte: ' + String(m.texto).slice(0, 200));
    if (control && ['clic', 'tecla', 'rueda'].includes(m.t)) {
      if (m.t === 'tecla') return tecla(String(m.k));
      const x = Math.min(1, Math.max(0, m.x)) * innerWidth;
      const y = Math.min(1, Math.max(0, m.y)) * innerHeight;
      if (m.t === 'rueda') return rueda(x, y, Math.max(-600, Math.min(600, m.dy)));
      punto.style.display = 'none';
      return clic(x, y);
    }
    if (m.t === 'punto' || m.t === 'clic') {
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

  // paso 1: se anota el pedido y aparece el código
  async function pedir() {
    if (sesion) return terminar();
    const id = crypto.randomUUID(); // canal secreto: solo lo conocen este equipo y el panel del propietario
    const codigo = String(100000000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000000));
    const canal = supabaseClient.channel('soporte-' + id);
    sesion = { canal, codigo, pantalla: null, pendientes: [], tiempo: setTimeout(() => terminar(), 30 * 60000) };
    canal.on('broadcast', { event: 'm' }, ({ payload }) => recibir(payload).catch(() => {})).subscribe();
    const { error } = await supabaseClient.rpc('pedir_soporte', { p_detalle: `codigo:${codigo} sesion:${id}` });
    if (error) { terminar(false); estado.textContent = 'No se pudo avisar al técnico: ' + error.message; return; }
    estado.textContent = 'Pedido enviado. Puede cerrar esta ventana y esperar.';
    pintar();
  }

  // paso 2: el cliente acepta y recién ahí el navegador comparte la pantalla
  async function aceptar() {
    if (!navigator.mediaDevices?.getDisplayMedia) {
      estado.textContent = 'Este equipo no permite compartir pantalla desde la página (pasa en celulares). Entre desde una computadora.';
      enviar({ t: 'rechazo' });
      return;
    }
    let pantalla;
    try {
      pantalla = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false, preferCurrentTab: true });
    } catch (e) {
      estado.textContent = 'No se compartió la pantalla.';
      return;
    }
    if (!sesion) return pantalla.getTracks().forEach((t) => t.stop());
    sesion.pantalla = pantalla;
    pantalla.getVideoTracks()[0].addEventListener('ended', () => terminar());
    pintar();
    d.close();
    texto('Compartiendo su pantalla con soporte.');
    barra.style.display = 'flex';
    darControl(false);
    await ofrecer();
  }

  boton.addEventListener('click', () => {
    const correo = document.getElementById('correoSesion')?.textContent.trim() || '';
    wa.href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hola, necesito soporte técnico de AcopioCacao. Mi usuario: ${correo}.`)}`;
    estado.textContent = '';
    pintar();
    d.showModal();
  });
  d.querySelector('[data-pedir]').addEventListener('click', pedir);
  d.querySelector('[data-aceptar]').addEventListener('click', aceptar);
  d.querySelector('[data-rechazar]').addEventListener('click', () => {
    enviar({ t: 'rechazo' });
    d.querySelector('[data-solicitud]').style.display = 'none';
  });
  d.querySelector('[data-copiar]').addEventListener('click', () => sesion && navigator.clipboard?.writeText(sesion.codigo));
  barra.querySelector('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const i = barra.querySelector('[data-responder]');
    if (i.value.trim()) enviar({ t: 'nota', texto: i.value.trim() });
    i.value = '';
  });
  d.querySelector('[data-cerrar]').addEventListener('click', () => d.close());
  barra.querySelector('[data-cortar]').addEventListener('click', () => terminar());
  window.addEventListener('pagehide', () => terminar());
})();
