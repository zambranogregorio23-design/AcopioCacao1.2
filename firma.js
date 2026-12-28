// Firma electrónica de cada empresa (.p12). Se guarda cifrada en el servidor; la app no puede descargarla.
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fecha = (v) => new Date(v).toLocaleDateString('es-EC', { timeZone: 'America/Guayaquil', year: 'numeric', month: '2-digit', day: '2-digit' });
  const DIAS_AVISO = 45;

  function aviso(texto, mal) {
    const a = document.getElementById('modAviso');
    a.textContent = texto;
    a.className = 'visible' + (mal ? ' mal' : '');
    clearTimeout(aviso.t);
    aviso.t = setTimeout(() => { a.className = ''; }, 6000);
  }

  const aBase64 = (archivo) => new Promise((ok, mal) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] || '');
    r.onerror = () => mal(new Error('No se pudo leer el archivo.'));
    r.readAsDataURL(archivo);
  });

  window.moduloFirma = async function moduloFirma(el) {
    const { data: f, error } = await supabaseClient.from('firmas_electronicas')
      .select('titular, identificacion, emisor, valido_desde, valido_hasta, subido_en').maybeSingle();
    if (error) throw new Error(error.message);

    let estado = '<p class="suave">Esta empresa todavía no ha subido su firma electrónica.</p>';
    if (f) {
      const dias = Math.ceil((new Date(f.valido_hasta) - Date.now()) / 864e5);
      const chip = dias <= 0 ? '<span class="chip mal">Vencida</span>'
        : dias <= DIAS_AVISO ? `<span class="chip aviso">Vence en ${dias} día(s)</span>`
          : '<span class="chip ok">Vigente</span>';
      estado = `<p><b>${esc(f.titular)}</b> ${chip}</p>
        <p class="suave">RUC o cédula: ${esc(f.identificacion || 'no indicado')}<br>Emitida por: ${esc(f.emisor || 'no indicado')}<br>
        Válida del ${fecha(f.valido_desde)} al ${fecha(f.valido_hasta)}<br>Subida el ${fecha(f.subido_en)}</p>
        <button type="button" class="btn peligro" data-eliminar>Eliminar firma</button>`;
    }

    el.innerHTML = `<div class="mod-titulo"><h2>Firma electrónica</h2></div>
      <div class="caja">${estado}</div>
      <form class="caja">
        <h3>${f ? 'Reemplazar la firma' : 'Subir la firma'}</h3>
        <div class="campos">
          <div><label>Archivo de la firma (.p12 o .pfx)</label><input name="archivo" type="file" accept=".p12,.pfx" required></div>
          <div><label>Clave de la firma</label><input name="clave" type="password" autocomplete="new-password" required></div>
        </div>
        <p><label><input name="autorizo" type="checkbox" required> Autorizo guardar la firma de mi empresa, cifrada, en el servidor de esta aplicación.</label></p>
        <p class="suave">La app no permite descargarla. El administrador de la plataforma tiene acceso al servidor donde se guarda.
          Con la firma guardada puede emitir en <b>Facturación SRI</b>.</p>
        <button class="btn pri" type="submit">Guardar firma</button>
      </form>`;

    const form = el.querySelector('form');
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      if (navigator.onLine === false) return aviso('Sin conexión: esta acción necesita Internet.', true);
      const boton = form.querySelector('[type=submit]');
      const archivo = form.archivo.files[0];
      if (!archivo) return aviso('Elija el archivo de la firma.', true);
      if (archivo.size > 100 * 1024) return aviso('El archivo es demasiado grande para ser una firma.', true);
      boton.disabled = true;
      try {
        const { data, error: e } = await supabaseClient.functions.invoke('firma-electronica', {
          body: { p12: await aBase64(archivo), clave: form.clave.value, autorizo: form.autorizo.checked },
        });
        if (e) throw new Error((await e.context?.json?.().catch(() => null))?.error || e.message);
        form.reset();
        await moduloFirma(el);
        aviso(data.aviso ? 'Firma guardada. ' + data.aviso : 'Firma guardada. Siga en Facturación SRI.', !!data.aviso);
        if (!data.aviso) setTimeout(() => document.getElementById('tabSri')?.click(), 1200);
      } catch (e) {
        aviso(e.message, true);
      } finally {
        boton.disabled = false;
      }
    });

    el.querySelector('[data-eliminar]')?.addEventListener('click', async (ev) => {
      if (!confirm('¿Eliminar la firma electrónica de la empresa?')) return;
      ev.target.disabled = true;
      const { error: e } = await supabaseClient.rpc('eliminar_firma');
      if (e) { ev.target.disabled = false; return aviso(e.message, true); }
      await moduloFirma(el);
      aviso('Firma eliminada.');
    });
  };
})();
