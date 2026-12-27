// Mensajes SMS al agricultor: activar, probar y ver qué salió (solo administrador)
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cuando = (v) => new Date(v).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' });
  const ESTADOS = { pendiente: ['En espera', 'text-amber-700'], enviando: ['Enviando', 'text-amber-700'], enviado: ['Pasado al teléfono emisor', 'text-green-600'], error: ['No se pudo enviar', 'text-red-600'], vencido: ['Vencido sin enviar', 'text-red-600'], sin_telefono: ['Sin celular válido', 'text-red-600'] };

  async function cargar() {
    const seccion = document.getElementById('seccionAjustes');
    if (!seccion) return;
    const { data, error } = await supabaseClient.rpc('sms_estado');
    let tarjeta = document.getElementById('cardSms');
    if (error || !data) { tarjeta?.remove(); return; }
    if (!tarjeta) {
      tarjeta = document.createElement('div');
      tarjeta.id = 'cardSms';
      tarjeta.className = 'card';
      seccion.prepend(tarjeta);
    }
    tarjeta.innerHTML = `<h3 class="text-base font-bold mb-1">Mensajes SMS al agricultor</h3>
      <p class="text-xs text-gray-500 mb-2">Se envían solos al registrar una venta, al pagar un saldo pendiente y al dar un adelanto. El mensaje empieza con «(empresa) te saluda». Solo a quienes tienen celular registrado.</p>
      <label class="flex items-center gap-2 text-sm mb-2"><input type="checkbox" data-activo style="width:auto" ${data.activo ? 'checked' : ''}> Enviar mensajes automáticamente</label>
      <label class="block text-xs mb-2">Nombre de la empresa en el mensaje<input type="text" maxlength="30" data-remitente value="${esc(data.remitente)}"></label>
      <button type="button" class="btn-primary w-full py-2" data-guardar>Guardar</button>
      <div class="flex gap-2 mt-3"><input type="tel" placeholder="Su celular: 0991234567" data-prueba style="min-width:0"><button type="button" class="btn-outline px-3 text-xs whitespace-nowrap" data-probar>Enviar prueba</button></div>
      <div class="flex justify-between items-center mt-3"><p class="text-sm font-semibold">Últimos mensajes</p><button type="button" class="btn-outline px-3 py-1 text-xs" data-actualizar>Actualizar</button></div>
      ${data.mensajes.length ? data.mensajes.map((m) => { const [t, c] = ESTADOS[m.estado] || [m.estado, '']; return `<div class="border-t pt-1 mt-1 text-xs"><p>${cuando(m.fecha)} · ${esc(m.agricultor || m.telefono || '')} · <b class="${c}">${t}</b></p><p class="text-gray-500">${esc(m.texto)}${m.error ? ' — ' + esc(m.error) : ''}</p></div>`; }).join('') : '<p class="text-xs text-gray-500">Todavía no hay mensajes.</p>'}`;
    const rpc = async (boton, fn, args) => {
      boton.disabled = true;
      const res = await supabaseClient.rpc(fn, args);
      boton.disabled = false;
      if (res.error) { alert(res.error.message); return false; }
      return true;
    };
    tarjeta.querySelector('[data-guardar]').addEventListener('click', async (e) => {
      if (await rpc(e.target, 'sms_guardar', { p_activo: tarjeta.querySelector('[data-activo]').checked, p_remitente: tarjeta.querySelector('[data-remitente]').value })) { alert('Guardado.'); await cargar(); }
    });
    tarjeta.querySelector('[data-probar]').addEventListener('click', async (e) => {
      if (await rpc(e.target, 'sms_probar', { p_telefono: tarjeta.querySelector('[data-prueba]').value })) { await new Promise((r) => setTimeout(r, 3000)); await cargar(); }
    });
    tarjeta.querySelector('[data-actualizar]').addEventListener('click', cargar);
  }

  document.getElementById('tabAjustes')?.addEventListener('click', () => cargar());
})();
