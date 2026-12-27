// Caja del día: apertura y cierre contando billetes y monedas, y reposición de efectivo
(() => {
  const BILLETES = [['b100', 10000], ['b50', 5000], ['b20', 2000], ['b10', 1000], ['b5', 500], ['b1', 100]];
  const MONEDAS = [['m100', 100], ['m50', 50], ['m25', 25], ['m10', 10], ['m5', 5], ['m1', 1]];
  const usd = (n) => '$' + Number(n || 0).toFixed(2);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nombre = (cent) => (cent >= 100 ? '$' + cent / 100 : cent + '¢');
  const hora = (v) => new Date(v).toLocaleTimeString('es-EC', { timeZone: 'America/Guayaquil', hour: '2-digit', minute: '2-digit' });
  const diferencia = (d) => (Math.abs(d) < 0.005 ? '<b class="text-green-600">Cuadra exacto</b>'
    : d > 0 ? `<b class="text-green-600">Sobran ${usd(d)}</b>` : `<b class="text-red-600">Faltan ${usd(-d)}</b>`);

  const totalDe = (detalle) => [...BILLETES, ...MONEDAS].reduce((s, [k, c]) => s + c * (Number(detalle?.[k]) || 0), 0) / 100;

  const resumen = (detalle) => [...BILLETES, ...MONEDAS].filter(([k]) => Number(detalle?.[k]) > 0)
    .map(([k, c]) => `${detalle[k]} × ${k[0] === 'b' ? 'billete' : 'moneda'} ${nombre(c)}`).join(' · ') || 'sin efectivo';

  function contador(valores) {
    const grupo = (titulo, lista) => `<div><p class="text-xs font-semibold mb-1">${titulo}</p>${lista.map(([k, c]) => `
      <label class="flex items-center gap-2 mb-1 text-xs"><span style="width:2.5rem">${nombre(c)}</span>
        <input type="number" min="0" step="1" inputmode="numeric" data-den="${k}" value="${Number(valores?.[k]) || ''}" placeholder="0" style="width:4rem;min-width:0">
        <span data-sub="${k}" class="text-gray-500 ml-auto">${usd(c * (Number(valores?.[k]) || 0) / 100)}</span></label>`).join('')}</div>`;
    return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px">${grupo('Billetes (cantidad)', BILLETES)}${grupo('Monedas (cantidad)', MONEDAS)}</div>
      <p class="flex justify-between text-sm my-2"><span>Total contado</span><b data-total>${usd(totalDe(valores))}</b></p>`;
  }

  // lee las cantidades escritas; devuelve null si alguna no es un número entero
  function leer(zona) {
    const detalle = {};
    for (const i of zona.querySelectorAll('[data-den]')) {
      const n = i.value === '' ? 0 : Number(i.value);
      if (!Number.isInteger(n) || n < 0 || i.validity.badInput) return null;
      if (n) detalle[i.dataset.den] = n;
    }
    return detalle;
  }

  function activarContador(zona, alCambiar) {
    zona.addEventListener('input', (e) => {
      if (!e.target.dataset.den) return;
      for (const [k, c] of [...BILLETES, ...MONEDAS]) {
        zona.querySelector(`[data-sub="${k}"]`).textContent = usd(c * Math.max(0, Math.floor(Number(zona.querySelector(`[data-den="${k}"]`).value) || 0)) / 100);
      }
      const d = leer(zona);
      zona.querySelector('[data-total]').textContent = d ? usd(totalDe(d)) : '—';
      alCambiar?.(d ? totalDe(d) : null);
    });
  }

  async function llamar(boton, fn, args) {
    if (navigator.onLine === false) { alert('Sin conexión: la caja necesita Internet.'); return false; }
    boton.disabled = true;
    const { error } = await supabaseClient.rpc(fn, args);
    boton.disabled = false;
    if (error) { alert(error.message); return false; }
    return true;
  }

  async function cargar() {
    const tarjeta = document.getElementById('cardCuadre');
    if (!tarjeta) return;
    const { data: e, error } = await supabaseClient.rpc('estado_caja_hoy');
    if (error || !e) {
      tarjeta.innerHTML = `<h3 class="text-base font-bold mb-2">Caja de hoy</h3><p class="text-sm text-gray-500">${error ? 'No se pudo cargar la caja. Revisa tu conexión.' : 'Elige tu centro de acopio para abrir caja.'}</p>`;
      return;
    }
    const movil = typeof soloCompras !== 'undefined' && soloCompras; // comprador móvil: su propia caja
    const a = e.apertura;
    const z = e.cierre;
    const esperado = a ? Number(a.total) + Number(e.movimiento) : null;
    const { data: esAdmin } = await supabaseClient.rpc('es_admin');
    let cuentas = [];
    if (esAdmin) cuentas = (await supabaseClient.from('cuentas_tesoreria').select('id, nombre, saldo_actual').eq('activa', true).order('nombre')).data || [];

    let html = `<h3 class="text-base font-bold mb-1">${movil ? 'Mi caja de hoy' : 'Caja de hoy'} · ${esc(e.sucursal)}</h3>`;
    if (z) {
      const esp = z.esperado ?? null;
      html += `<p class="text-sm mb-2">Caja cerrada.</p>
        <p class="text-sm">Abrió con <b>${usd(z.inicial)}</b> · Contado al cierre <b>${usd(z.contado)}</b></p>
        ${esp != null ? `<p class="text-sm">Esperado ${usd(esp)} · ${diferencia(Number(z.contado) - Number(esp))}</p>` : ''}
        ${z.detalle ? `<p class="text-xs text-gray-500 mt-1">Cierre: ${resumen(z.detalle)}</p>` : ''}
        ${a ? `<p class="text-xs text-gray-500">Apertura: ${resumen(a.detalle)}</p>` : ''}`;
      tarjeta.innerHTML = html;
      return;
    }

    if (!a) {
      html += `<p class="text-xs text-gray-500 mb-2">Cuente el efectivo con el que abre. El sistema registra ${usd(e.saldo_sistema)} en caja.</p>
        <div data-apertura>${contador()}<button type="button" class="btn-primary w-full py-2.5" data-abrir>Abrir caja</button></div>`;
    } else {
      const dif = Number(a.total) - Number(a.saldo_sistema || 0);
      html += `<p class="text-sm">Abrió a las ${hora(a.hora)} con <b>${usd(a.total)}</b></p>
        <p class="text-xs text-gray-500">${resumen(a.detalle)}</p>
        ${Math.abs(dif) >= 0.005 ? `<p class="text-xs text-red-600">Al abrir había ${usd(Math.abs(dif))} ${dif > 0 ? 'más' : 'menos'} que lo registrado en el sistema.</p>` : ''}
        ${a.puedo_corregir ? `<details class="my-1"><summary class="text-xs cursor-pointer">Corregir el conteo de apertura</summary>
          <div data-apertura>${contador(a.detalle)}<button type="button" class="btn-outline w-full py-2" data-abrir>Guardar corrección</button></div></details>` : ''}`;
    }

    if (!movil) html += `<details class="border-t mt-3 pt-2" data-reponer><summary class="text-sm font-semibold cursor-pointer">Ingresar más efectivo a la caja</summary>
      <div class="space-y-2 mt-2">
        <label class="block text-xs">Monto ($)<input type="number" min="0.01" step="0.01" data-monto></label>
        ${esAdmin ? `<label class="block text-xs">De dónde sale<select data-origen><option value="">Dinero que no está en una cuenta registrada</option>${cuentas.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)} (${usd(c.saldo_actual)})</option>`).join('')}</select></label>` : ''}
        <label class="block text-xs">Detalle<input type="text" maxlength="120" data-nota placeholder="Ej: entregó el propietario"></label>
        <button type="button" class="btn-outline w-full py-2" data-ingresar>Ingresar efectivo</button>
      </div></details>`;
    html += `${e.ingresos.length ? `<div class="text-xs mt-2">${e.ingresos.map((i) => `<p>${hora(i.hora)} · ingresó <b>${usd(i.monto)}</b> · ${esc(i.concepto)}</p>`).join('')}</div>` : ''}`;

    if (a) {
      html += `<div class="border-t mt-3 pt-2" data-cierre>
        <p class="text-sm font-semibold mb-1">Cierre: cuente el efectivo que queda</p>
        <p class="flex justify-between text-sm"><span class="text-gray-500">Efectivo esperado</span><b>${usd(esperado)}</b></p>
        <p class="text-xs text-gray-500 mb-2">Apertura ${usd(a.total)} ${Number(e.movimiento) < 0 ? '−' : '+'} movimientos ${usd(Math.abs(e.movimiento))}</p>
        ${contador()}
        <p class="text-sm mb-2" data-dif></p>
        <button type="button" class="btn-primary w-full py-2.5" data-cerrar>Cerrar caja</button></div>`;
    }
    tarjeta.innerHTML = html;

    const apertura = tarjeta.querySelector('[data-apertura]');
    if (apertura) {
      activarContador(apertura);
      apertura.querySelector('[data-abrir]').addEventListener('click', async (ev) => {
        const d = leer(apertura);
        if (!d) return alert('Revise las cantidades: deben ser números enteros.');
        if (!confirm(`¿Guardar apertura con ${usd(totalDe(d))}?`)) return;
        if (await llamar(ev.target, 'abrir_caja', { p_detalle: d })) await cargar();
      });
    }

    tarjeta.querySelector('[data-ingresar]')?.addEventListener('click', async (ev) => {
      const monto = Number(tarjeta.querySelector('[data-monto]').value);
      if (!(monto > 0)) return alert('Escriba el monto que ingresa.');
      if (!confirm(`¿Ingresar ${usd(monto)} a la caja?`)) return;
      const ok = await llamar(ev.target, 'reponer_caja', { p_monto: monto, p_origen: tarjeta.querySelector('[data-origen]')?.value || null, p_nota: tarjeta.querySelector('[data-nota]').value });
      if (ok) await cargar();
    });

    const cierre = tarjeta.querySelector('[data-cierre]');
    if (cierre) {
      activarContador(cierre, (total) => { cierre.querySelector('[data-dif]').innerHTML = total == null ? '' : diferencia(total - esperado); });
      cierre.querySelector('[data-cerrar]').addEventListener('click', async (ev) => {
        const d = leer(cierre);
        if (!d) return alert('Revise las cantidades: deben ser números enteros.');
        if ((await window.offline?.contarPendientes?.()) > 0) return alert('Hay operaciones sin sincronizar. Sincronícelas antes de cerrar la caja.');
        const dif = totalDe(d) - esperado;
        const texto = Math.abs(dif) < 0.005 ? 'La caja cuadra.' : dif > 0 ? `Sobran ${usd(dif)}.` : `Faltan ${usd(-dif)}.`;
        if (!confirm(`Contado ${usd(totalDe(d))}. ${texto}\nDespués de cerrar no se puede cambiar. ¿Cerrar caja?`)) return;
        if (await llamar(ev.target, 'cerrar_caja', { p_detalle: d })) await cargar();
      });
    }
  }

  async function compradores() {
    let tarjeta = document.getElementById('cardCompradores');
    if ((typeof soloCompras !== 'undefined' && soloCompras) || rolUsuario === 'consulta') { tarjeta?.remove(); return; }
    const { data } = await supabaseClient.rpc('cajas_compradores');
    if (!Array.isArray(data) || !data.length) { tarjeta?.remove(); return; }
    const { data: esAdmin } = await supabaseClient.rpc('es_admin');
    if (!tarjeta) {
      tarjeta = document.createElement('div');
      tarjeta.id = 'cardCompradores';
      tarjeta.className = 'card';
      document.getElementById('cardCuadre').after(tarjeta);
    }
    tarjeta.innerHTML = `<h3 class="text-base font-bold mb-1">Cajas de compradores móviles</h3>
      <p class="text-xs text-gray-500 mb-2">Registre aquí el efectivo que entrega a cada comprador y el que le devuelve.</p>${data.map((x) => `
      <div class="border-t pt-2 mt-2" data-comprador="${esc(x.id)}">
        <p class="text-sm font-semibold">${esc(x.comprador)} <span class="text-xs text-gray-500">· ${esc(x.centro)}</span></p>
        <p class="text-xs">${x.contado != null ? `Cerrada · abrió con ${usd(x.apertura)} · esperado ${usd(x.esperado)} · contado ${usd(x.contado)} · ${diferencia(Number(x.contado) - Number(x.esperado))}`
          : x.apertura != null ? `Abierta con ${usd(x.apertura)}` : 'Sin abrir hoy'}</p>
        <p class="text-xs text-gray-500">Compras hoy: ${x.compras} · pagado en efectivo ${usd(x.pagado_efectivo)} · saldo en sistema ${usd(x.saldo)}</p>
        ${x.detalle_cierre ? `<p class="text-xs text-gray-500">Cierre: ${resumen(x.detalle_cierre)}</p>` : ''}
        <div class="flex flex-wrap gap-2 mt-1 items-center">
          <input type="number" min="0.01" step="0.01" placeholder="Monto $" data-monto style="width:7rem;min-width:0">
          <button type="button" class="btn-outline px-3 py-1 text-xs" data-mover="entregar">Entregar</button>
          <button type="button" class="btn-outline px-3 py-1 text-xs" data-mover="recibir">Recibir</button>
          ${esAdmin ? '<label class="text-xs flex items-center gap-1"><input type="checkbox" data-externo style="width:auto">Dinero que no sale de la caja del centro</label>' : ''}
        </div></div>`).join('')}`;
    tarjeta.querySelectorAll('[data-mover]').forEach((b) => b.addEventListener('click', async () => {
      const fila = b.closest('[data-comprador]');
      const monto = Number(fila.querySelector('[data-monto]').value);
      const sentido = b.dataset.mover;
      if (!(monto > 0)) return alert('Escriba el monto.');
      if (!confirm(`¿${sentido === 'entregar' ? 'Entregar' : 'Recibir'} ${usd(monto)}?`)) return;
      const externo = sentido === 'entregar' && Boolean(fila.querySelector('[data-externo]')?.checked);
      if (await llamar(b, 'mover_efectivo_comprador', { p_comprador: fila.dataset.comprador, p_monto: monto, p_sentido: sentido, p_externo: externo })) await cargarTodo();
    }));
  }
  async function cargarTodo() { await cargar(); await compradores(); }

  window.cajaEfectivo = { cargar: cargarTodo };
})();
