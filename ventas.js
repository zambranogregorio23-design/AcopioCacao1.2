// Venta local: vende a una exportadora o comprador del país; descuenta bodega, ingresa el dinero y calcula la ganancia
(() => {
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 2) => Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 0, maximumFractionDigits: d });
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const dia = (v) => String(v).split('-').reverse().join('/');
  // cuántos quintales es una unidad de venta
  const EN_QQ = { qq: 1, lb: 1 / 100, kg: 1 / 45.359237 };
  const opciones = (lista, sel) => lista.map((x) => `<option value="${esc(x.id)}" ${x.id === sel ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('');
  const pedir = async (consulta) => {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message);
    return data;
  };
  let cobrando = null; // venta abierta para registrar un cobro

  const estilo = document.createElement('style');
  estilo.textContent = `#hojaVenta{display:none}@media print{body.solo-venta > :not(#hojaVenta){display:none!important}body.solo-venta #hojaVenta{display:block!important;font:12px/1.4 monospace;white-space:pre-wrap;color:#000}}`;
  document.head.appendChild(estilo);

  function comprobante(v, empresa) {
    const saldo = Number(v.total) - Number(v.cobrado);
    return [empresa?.nombre || '', empresa?.ruc ? `RUC ${empresa.ruc}` : '', v.bodega, '--------------------------------',
      `COMPROBANTE DE VENTA ${v.numero}`, `Fecha: ${dia(v.fecha)}`, `Cliente: ${v.cliente}`, `RUC/C.I.: ${v.identificacion}`, '--------------------------------',
      v.producto, `${num(v.cantidad)} ${v.unidad} x ${usd(v.precio)}`, `TOTAL: ${usd(v.total)}`, `Cobrado: ${usd(v.cobrado)}`, saldo > 0 ? `Saldo pendiente: ${usd(saldo)}` : '',
      '--------------------------------', 'No es factura autorizada por el SRI.', '', '', '______________      ______________', '   Entrega              Recibe'].filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
  }

  function imprimir(texto) {
    if (window.offline?.isNativeAndroidApp?.()) {
      const mac = obtenerMacImpresora(false);
      if (mac) window.offline.imprimirTextoBluetooth(mac, formatearTextoPara58mm(texto, 32));
      return;
    }
    document.getElementById('hojaVenta')?.remove();
    const hoja = document.createElement('div');
    hoja.id = 'hojaVenta';
    hoja.textContent = texto;
    document.body.appendChild(hoja);
    document.body.classList.add('solo-venta');
    const fin = () => { document.body.classList.remove('solo-venta'); hoja.remove(); window.removeEventListener('afterprint', fin); };
    window.addEventListener('afterprint', fin);
    window.print();
  }

  async function cargar(el) {
    const bf = window.buscarFechas;
    const rango = bf.rango('ventas');
    const d = await pedir(supabaseClient.rpc('ventas_locales_estado', { p_desde: rango.desde || null, p_hasta: rango.hasta || null }));
    if (!d) { el.innerHTML = '<div class="caja"><p>Tu usuario no tiene acceso a las ventas.</p></div>'; return; }
    const puede = rolUsuario !== 'consulta';
    const vigentes = d.ventas.filter((v) => !v.anulada);
    const suma = (campo) => vigentes.reduce((a, v) => a + Number(v[campo]), 0);
    const porCobrar = vigentes.reduce((a, v) => a + Number(v.total) - Number(v.cobrado), 0);
    const hoy = fechaLocalEcuador();

    el.innerHTML = `<div class="mod-titulo"><h2>Ventas locales</h2>${d.ventas.length ? '<button type="button" class="btn" data-excel>Exportar Excel</button>' : ''}</div>
      ${puede ? `<form class="caja campos" data-venta>
        <div><label>Bodega</label><select name="bodega_id" required>${opciones(d.bodegas, window.miSucursal)}</select></div>
        <div><label>Producto</label><select name="producto_id" required><option value="">Elija…</option>${opciones(d.productos)}</select></div>
        <div><label>Cliente</label><select name="cliente_id"><option value="">+ Cliente nuevo</option>${opciones(d.clientes)}</select></div>
        <div data-nuevo><label>Nombre del cliente</label><input name="cliente_nombre"></div>
        <div data-nuevo><label>RUC o cédula</label><input name="cliente_identificacion" inputmode="numeric"></div>
        <div><label>Fecha</label><input name="fecha" type="date" value="${hoy}" max="${hoy}" required></div>
        <div><label>Se vende en</label><select name="unidad"><option value="qq">Quintales (qq)</option><option value="lb">Libras (lb)</option><option value="kg">Kilos (kg)</option></select></div>
        <div><label>Cantidad</label><input name="cantidad" type="number" step="0.01" min="0.01" inputmode="decimal" required></div>
        <div><label>Precio por unidad (USD)</label><input name="precio" type="number" step="0.0001" min="0.0001" inputmode="decimal" required></div>
        <div><label>Cobrado ahora (USD)</label><input name="cobrado" type="number" step="0.01" min="0" inputmode="decimal" placeholder="Todo"></div>
        <div><label>Forma de cobro</label><select name="forma"><option value="TRANSFERENCIA">Transferencia</option><option value="EFECTIVO">Efectivo (a la caja)</option><option value="CHEQUE">Cheque</option></select></div>
        <div><label>Observación</label><input name="nota" maxlength="200"></div>
        <p class="suave" style="grid-column:1/-1" data-resumen></p>
        <p class="suave" style="grid-column:1/-1">Deje "Cobrado ahora" vacío si le pagan todo. Ponga 0 si le van a pagar después.</p>
        <div><button class="btn pri" type="submit">Registrar venta</button></div></form>` : ''}
      ${bf.html('ventas', `${vigentes.length} venta(s).`)}
      <div class="kpis"><div class="kpi"><span>Vendido</span><b>${usd(suma('total'))}</b><small>${num(suma('qq'))} qq</small></div>
        <div class="kpi"><span>Costo del producto</span><b>${usd(suma('costo'))}</b></div>
        <div class="kpi"><span>Ganancia</span><b>${usd(suma('ganancia'))}</b><small>antes de gastos y sueldos</small></div>
        <div class="kpi"><span>Por cobrar</span><b>${usd(porCobrar)}</b></div></div>
      <div class="caja">${d.ventas.length ? `<div class="tabla"><table><thead><tr>${['Venta', 'Cliente', 'Producto', 'Cantidad', 'Total', 'Ganancia', 'Cobro', ''].map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${d.ventas.map((v) => {
        const saldo = Number(v.total) - Number(v.cobrado);
        return `<tr><td><b>${esc(v.numero)}</b><br><span class="suave">${dia(v.fecha)} · ${esc(v.bodega)}</span></td><td>${esc(v.cliente)}</td><td>${esc(v.producto)}</td>
          <td>${num(v.cantidad)} ${v.unidad}<br><span class="suave">a ${usd(v.precio)}</span></td><td>${usd(v.total)}</td><td>${v.anulada ? '—' : usd(v.ganancia)}</td>
          <td>${v.anulada ? `<span class="chip mal">Anulada</span><br><span class="suave">${esc(v.motivo)}</span>` : saldo > 0 ? `<span class="chip aviso">Debe ${usd(saldo)}</span>` : '<span class="chip ok">Pagada</span>'}</td>
          <td>${!v.anulada ? `<button type="button" class="btn" data-imprimir="${v.id}">Imprimir</button> ` : ''}${!v.anulada && saldo > 0 && puede ? `<button type="button" class="btn" data-cobrar="${v.id}">Cobrar</button> ` : ''}${!v.anulada && esAdmin() ? `<button type="button" class="btn peligro" data-anular="${v.id}">Anular</button>` : ''}
            ${cobrando === v.id && saldo > 0 ? `<form data-cobro="${v.id}" class="campos" style="margin-top:6px"><div><label>Monto</label><input name="monto" type="number" step="0.01" min="0.01" max="${saldo.toFixed(2)}" value="${saldo.toFixed(2)}" required></div>
              <div><label>Forma</label><select name="forma"><option value="TRANSFERENCIA">Transferencia</option><option value="EFECTIVO">Efectivo</option><option value="CHEQUE">Cheque</option></select></div>
              <div><button class="btn pri" type="submit">Guardar cobro</button></div></form>` : ''}</td></tr>`;
      }).join('')}</tbody></table></div>` : '<p class="suave">No hay ventas en estas fechas.</p>'}</div>`;

    bf.conectar(el, 'ventas', () => cargar(el));
    el.querySelector('[data-cobro]')?.scrollIntoView({ block: 'center' });
    const form = el.querySelector('[data-venta]');
    if (form) {
      const c = form.elements;
      const resumen = () => {
        form.querySelectorAll('[data-nuevo]').forEach((x) => { x.style.display = c.cliente_id.value ? 'none' : ''; });
        const hay = Number(d.stock.find((s) => s.bodega === c.bodega_id.value && s.producto === c.producto_id.value)?.qq || 0);
        const qq = Number(c.cantidad.value || 0) * EN_QQ[c.unidad.value];
        const total = Number(c.cantidad.value || 0) * Number(c.precio.value || 0);
        form.querySelector('[data-resumen]').innerHTML = c.producto_id.value
          ? `En esta bodega hay <b>${num(hay, 4)} qq</b>.${qq ? ` Esta venta: <b>${num(qq, 4)} qq</b>, total <b>${usd(total)}</b>.` : ''}${qq > hay ? ' <b>No alcanza la existencia.</b>' : ''}`
          : 'Elija el producto para ver cuánto hay en bodega.';
      };
      form.addEventListener('input', resumen);
      form.addEventListener('change', resumen);
      resumen();
      let solicitud = crypto.randomUUID(); // evita registrar dos veces la misma venta si falla la red
      form.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const p = Object.fromEntries(new FormData(form));
        if (!p.cliente_id && (!p.cliente_nombre.trim() || !p.cliente_identificacion.trim())) return alert('Elija el cliente o escriba su nombre y RUC.');
        const total = Math.round(Number(p.cantidad) * Number(p.precio) * 100) / 100;
        p.cobrado = p.cobrado === '' ? total : Number(p.cobrado);
        if (!confirm(`¿Registrar la venta?\n${num(p.cantidad)} ${p.unidad} a ${usd(p.precio)} = ${usd(total)}\nCobrado ahora: ${usd(p.cobrado)}\nSe descuenta de la bodega.`)) return;
        ev.submitter.disabled = true;
        const res = await supabaseClient.rpc('registrar_venta_local', { p: { ...p, solicitud_id: solicitud } });
        ev.submitter.disabled = false;
        if (res.error) return alert(res.error.message);
        solicitud = crypto.randomUUID();
        alert(`Venta ${res.data.numero} registrada.`);
        await cargar(el);
      });
    }
    el.querySelectorAll('[data-imprimir]').forEach((b) => b.addEventListener('click', () => imprimir(comprobante(d.ventas.find((v) => v.id === b.dataset.imprimir), d.empresa))));
    el.querySelectorAll('[data-cobrar]').forEach((b) => b.addEventListener('click', () => { cobrando = b.dataset.cobrar; cargar(el); }));
    el.querySelectorAll('[data-cobro]').forEach((f) => {
      const solicitud = crypto.randomUUID();
      f.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const p = Object.fromEntries(new FormData(f));
        ev.submitter.disabled = true;
        const res = await supabaseClient.rpc('cobrar_venta_local', { p_venta: f.dataset.cobro, p_monto: Number(p.monto), p_forma: p.forma, p_solicitud: solicitud });
        ev.submitter.disabled = false;
        if (res.error) return alert(res.error.message);
        cobrando = null;
        await cargar(el);
      });
    });
    el.querySelectorAll('[data-anular]').forEach((b) => b.addEventListener('click', async () => {
      const motivo = prompt('Motivo de la anulación (el producto vuelve a la bodega y se revierte el dinero):');
      if (!motivo?.trim()) return;
      const res = await supabaseClient.rpc('anular_venta_local', { p_venta: b.dataset.anular, p_motivo: motivo });
      if (res.error) return alert(res.error.message);
      await cargar(el);
    }));
    el.querySelector('[data-excel]')?.addEventListener('click', () => {
      const celda = (v) => { let t = String(v ?? ''); if (/^[=+@]/.test(t) || /^-(?![\d.])/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
      const filas = d.ventas.map((v) => [v.fecha, v.numero, v.bodega, v.cliente, v.identificacion, v.producto, v.cantidad, v.unidad, v.precio, v.total, v.costo, v.ganancia, v.cobrado, Number(v.total) - Number(v.cobrado), v.anulada ? 'anulada' : 'vigente', v.nota]);
      descargarCSV(`ventas_locales_${fechaLocalEcuador()}.csv`, ['fecha,numero,bodega,cliente,identificacion,producto,cantidad,unidad,precio,total,costo,ganancia,cobrado,por_cobrar,estado,observacion', ...filas.map((f) => f.map(celda).join(','))].join('\n'));
    });
  }

  document.getElementById('tesTipoMov')?.addEventListener('change', (e) => { document.getElementById('tesAvisoVenta').hidden = e.target.value !== 'INGRESO_VENTA'; });

  window.moduloVentas = cargar;
  // desde "Por pagar y cobrar": abre la venta con el formulario de cobro a la vista
  window.abrirCobroVenta = (id) => {
    cobrando = id;
    Object.assign(window.buscarFechas.rango('ventas'), { desde: '', hasta: '' });
    document.getElementById('tabVentas').click();
  };
})();
