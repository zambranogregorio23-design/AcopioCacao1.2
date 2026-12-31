// Precio de bolsa: cotización de Nueva York y precio sugerido por producto (solo referencia, no cambia precios de compra).
(function () {
  'use strict';

  // promedio de Valle Hermoso (233; 67…89) y El Recreo (220; 63…88), con la bolsa en 5.700
  const BASE = { bolsa: 5700, precios: { seco: 226.5, semiseco: 215, d0: 65, d1: 76, d2: 79, d3: 82, d4: 85, d5: 88.5 } };
  const FILAS = [['seco', 'Cacao seco (0 %)', 'Seco'], ['semiseco', 'Cacao semiseco (solo El Recreo)', 'Semiseco'], ['d0', 'En baba, cogido el mismo día', 'Baba hoy'], ['d1', '1 día de cogido', '1 día'], ['d2', '2 días de cogido', '2 días'], ['d3', '3 días de cogido', '3 días'], ['d4', '4 días de cogido', '4 días'], ['d5', '5 días de cogido', '5 días']];
  const usd = (v) => '$' + Number(v).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dia = (v) => new Date(v).toLocaleString('es-EC', { timeZone: 'America/Guayaquil', dateStyle: 'short', timeStyle: 'short' });

  // sube o baja en la misma proporción que la bolsa
  function calcular(hoy, refBolsa, referencias) {
    const h = Number(hoy) || 0, r = Number(refBolsa) || 0;
    if (h <= 0 || r <= 0) return null;
    return Object.fromEntries(Object.entries(referencias).map(([k, v]) => [k, Math.round((Number(v) || 0) * h / r * 100) / 100]));
  }

  // flecha y diferencia contra el valor anterior
  function cambio(hoy, antes, formato) {
    if (!(antes > 0) || !(hoy > 0)) return '';
    const d = Math.round((hoy - antes) * 100) / 100;
    if (!d) return '<span style="color:#6b7280">= igual</span>';
    return `<span style="color:${d > 0 ? '#15803d' : '#b91c1c'};white-space:nowrap">${d > 0 ? '▲ subió' : '▼ bajó'} ${formato(Math.abs(d))}</span>`;
  }

  let reloj = null;
  let activa = false;
  const TEXTO_ACTIVA = 'Activa: la cotización se actualiza sola mientras esta pantalla esté abierta.';

  async function modulo(el, sinConsultar) {
    const { data: cfg, error } = await supabaseClient.from('configuracion_centro')
      .select('calculo_precio, mostrar_precio_agricultor').eq('centro_id', centroIdActual).maybeSingle();
    if (error) throw new Error(error.message);
    let guardado = cfg?.calculo_precio || {};
    let historial = guardado.historial || (guardado.bolsa ? [{ fecha: guardado.fecha, bolsa: guardado.bolsa }] : []);
    let visible = cfg?.mostrar_precio_agricultor === true;
    const admin = esAdmin();
    const refBolsa = guardado.refBolsa || BASE.bolsa;
    const refs = Object.fromEntries(FILAS.map(([k]) => [k, guardado.ref?.[k] || BASE.precios[k]]));
    const no = admin ? '' : 'disabled';

    el.innerHTML = `<div class="mod-titulo"><h2>Precio de bolsa</h2></div>
      <div class="caja space-y-2">
        <label class="block">Bolsa de Nueva York hoy (USD por tonelada)<input type="number" min="0" step="0.01" data-bolsa value="${Number(guardado.bolsa) || ''}" placeholder="Ej: 5300" ${no}></label>
        <p data-variacion></p>
        <p class="suave">${guardado.bolsa ? 'Anotada el ' + dia(guardado.fecha) : 'Todavía no se ha anotado ninguna cotización.'}</p>
        <label class="block"><input type="checkbox" data-visible style="width:auto;display:inline-block;margin-right:6px" ${visible ? 'checked' : ''} ${no}> Mostrar a mis agricultores el precio sugerido</label>
        ${admin ? '<button type="button" class="btn" data-guardar>Guardar precio de bolsa</button>' : ''}
        <p data-mensaje role="status"></p>
      </div>
      ${admin ? `<div class="caja space-y-2"><h3>Actualización automática</h3>
        <p class="suave" data-auto>Pendiente: se activa al contratar el plan pagado de cotizaciones. Mientras tanto, anote la bolsa a mano.</p>
        <button type="button" class="btn-outline px-3 py-1.5 text-xs" data-traer disabled>Actualizar desde la bolsa</button></div>` : ''}
      <div class="caja"><h3>Precio sugerido por quintal de 100 lb</h3>
        <div class="tabla"><table><thead><tr><th>Cacao</th><th>Referencia</th><th>Sugerido hoy</th><th>Cambio</th></tr></thead><tbody>
        ${FILAS.map(([k, t]) => `<tr><td>${t}</td><td><input type="number" min="0" step="0.01" data-ref="${k}" value="${refs[k]}" aria-label="Referencia ${t}" style="width:90px" ${no}></td><td style="font-weight:700" data-hoy="${k}">—</td><td data-cambio="${k}"></td></tr>`).join('')}
        </tbody></table></div>
        <label class="block">Bolsa cuando se pagaron los precios de referencia<input type="number" min="0" step="0.01" data-refbolsa value="${refBolsa}" ${no}></label>
        <p class="suave">Es solo una sugerencia: no cambia ningún precio de compra.</p>
      </div>
      <div class="caja"><h3>Historial de la bolsa</h3><div data-historial></div></div>`;

    const q = (s) => el.querySelector(s);
    const leerRefs = () => Object.fromEntries(FILAS.map(([k]) => [k, parseFloat(q(`[data-ref="${k}"]`).value) || 0]));

    function pintar() {
      const bolsa = parseFloat(q('[data-bolsa]').value) || 0;
      const rb = parseFloat(q('[data-refbolsa]').value) || 0;
      // se compara con la última cotización distinta a la que está en pantalla
      const antes = [...historial].reverse().find((h) => h.bolsa !== bolsa)?.bolsa;
      const s = calcular(bolsa, rb, leerRefs()), a = calcular(antes, rb, leerRefs());
      FILAS.forEach(([k]) => {
        q(`[data-hoy="${k}"]`).textContent = s && s[k] > 0 ? usd(s[k]) : '—';
        q(`[data-cambio="${k}"]`).innerHTML = cambio(s?.[k], a?.[k], usd);
      });
      q('[data-variacion]').innerHTML = cambio(bolsa, antes, usd) + (bolsa && antes ? ` frente a ${usd(antes)}` : '');
      const filas = historial.map((h, i) => ({ ...h, i, antes: historial[i - 1]?.bolsa })).reverse();
      q('[data-historial]').innerHTML = filas.length ? `<div class="tabla"><table><thead><tr><th>Fecha</th><th>Bolsa</th><th>Cambio</th>${FILAS.map((f) => `<th>${f[2]}</th>`).join('')}<th></th></tr></thead><tbody>${filas.map((h) => {
        const p = calcular(h.bolsa, rb, leerRefs()) || {};
        return `<tr><td>${dia(h.fecha)}</td><td>${usd(h.bolsa)}</td><td>${cambio(h.bolsa, h.antes, usd)}</td>${FILAS.map(([k]) => `<td>${p[k] > 0 ? usd(p[k]) : '—'}</td>`).join('')}<td>${admin ? `<button type="button" data-quitar="${h.i}" aria-label="Quitar esta cotización" style="color:#b91c1c">✕</button>` : ''}</td></tr>`;
      }).join('')}</tbody></table></div>` : '<p class="suave">Cada cotización que guarde quedará aquí.</p>';
    }

    async function guardar(nuevoHistorial, aviso) {
      const ultimo = nuevoHistorial[nuevoHistorial.length - 1];
      const calculo = { bolsa: ultimo?.bolsa || 0, fecha: ultimo?.fecha || null, refBolsa: parseFloat(q('[data-refbolsa]').value) || BASE.bolsa, ref: leerRefs(), historial: nuevoHistorial };
      const ver = q('[data-visible]').checked;
      const r = await supabaseClient.from('configuracion_centro').update({ calculo_precio: calculo, mostrar_precio_agricultor: ver }).eq('centro_id', centroIdActual).select('centro_id');
      if (r.error || !r.data?.length) { q('[data-mensaje]').textContent = 'No se pudo guardar. ' + (r.error?.message || 'Primero guarde los Ajustes de este centro.'); return; }
      historial = nuevoHistorial;
      await modulo(el, true); // redibuja sin volver a pedir la cotización
      el.querySelector('[data-mensaje]').textContent = aviso;
    }

    el.oninput = pintar;
    // con el plan activo trae la cotización al abrir y cada 15 minutos; queda una anotación por día
    async function traer() {
      const { data } = await supabaseClient.functions.invoke('precio-bolsa', { body: {} }).catch(() => ({}));
      if (!data?.activo || !el.isConnected) return;
      activa = true;
      q('[data-traer]').disabled = false;
      q('[data-auto]').textContent = data.error || TEXTO_ACTIVA;
      const ultimo = historial[historial.length - 1];
      if (!data.precio || ultimo?.bolsa === data.precio) return;
      const hoy = fechaLocalEcuador();
      const previos = ultimo && fechaLocalEcuador(new Date(ultimo.fecha)) === hoy ? historial.slice(0, -1) : historial;
      await guardar([...previos, { fecha: new Date().toISOString(), bolsa: data.precio }].slice(-60), 'Cotización actualizada desde la bolsa.');
    }
    clearInterval(reloj);
    if (admin) reloj = setInterval(() => { if (el.offsetParent) traer(); }, 15 * 60 * 1000);

    el.onclick = (e) => {
      if (e.target.closest('[data-traer]')) traer();
      if (e.target.closest('[data-guardar]')) {
        const bolsa = parseFloat(q('[data-bolsa]').value) || 0;
        if (bolsa <= 0) { q('[data-mensaje]').textContent = 'Escriba la cotización de la bolsa.'; return; }
        const igual = historial[historial.length - 1]?.bolsa === bolsa;
        guardar(igual ? historial : [...historial, { fecha: new Date().toISOString(), bolsa }].slice(-60), 'Guardado.');
      }
      const quitar = e.target.closest('[data-quitar]');
      if (quitar && confirm('¿Quitar esta cotización del historial?')) guardar(historial.filter((_, i) => i !== Number(quitar.dataset.quitar)), 'Cotización quitada.');
    };
    pintar();
    if (admin && !sinConsultar) traer();
    else if (admin && activa) { q('[data-traer]').disabled = false; q('[data-auto]').textContent = TEXTO_ACTIVA; }
  }

  window.moduloBolsa = modulo;
  window.precioSugerido = { calcular, cambio, BASE };
})();
