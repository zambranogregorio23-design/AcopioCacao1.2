// Proyección de efectivo: cuánto tener en caja según lo pagado en días parecidos (mismo día de la semana, 8 semanas).
(function () {
  'use strict';

  const DIA_MS = 86400000;
  const NOMBRES = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const usd = (v) => '$' + Number(v || 0).toLocaleString('es-EC', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const aFecha = (d) => new Date(d + 'T12:00:00Z'); // «AAAA-MM-DD» a mediodía, sin saltos de zona
  const texto = (f) => f.toISOString().slice(0, 10);
  const mas = (d, n) => texto(new Date(aFecha(d).getTime() + n * DIA_MS));

  // pagos: [{dia, efectivo, transferencia}]. Devuelve lo esperado en hoy y los 6 días siguientes.
  function proyectar(pagos, hoy) {
    const desde = mas(hoy, -56);
    const usados = pagos.filter((p) => p.dia >= desde && p.dia < hoy);
    const primero = usados.reduce((a, p) => (p.dia < a ? p.dia : a), hoy);
    const historia = [];
    for (let d = primero; d < hoy; d = mas(d, 1)) historia.push(d);
    const suma = (dias, campo) => usados.reduce((a, p) => a + (dias.includes(p.dia) ? Number(p[campo]) || 0 : 0), 0);
    const dias = Array.from({ length: 7 }, (_, i) => {
      const dia = mas(hoy, i);
      const semana = aFecha(dia).getUTCDay();
      const parecidos = historia.filter((d) => aFecha(d).getUTCDay() === semana);
      const base = parecidos.length ? parecidos : historia; // sin ese día todavía: promedio general
      const media = (campo) => (base.length ? Math.round(suma(base, campo) / base.length * 100) / 100 : 0);
      return { dia, nombre: NOMBRES[semana], efectivo: media('efectivo'), transferencia: media('transferencia'), muestras: parecidos.length };
    });
    return { dias, diasHistoria: historia.length };
  }

  async function todas(consulta) {
    const filas = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await consulta().range(i, i + 999);
      if (error) throw new Error(error.message);
      filas.push(...(data || []));
      if (!data || data.length < 1000) return filas;
    }
  }

  async function modulo(el) {
    const sucursal = document.getElementById('verSucursal')?.value || '';
    const nombreSucursal = sucursal ? document.getElementById('verSucursal').selectedOptions[0].textContent.replace('●', '').trim() : 'todos sus centros';
    const hoy = fechaLocalEcuador();
    const desde = mas(hoy, -56) + 'T00:00:00-05:00';
    const delCentro = (q) => (sucursal ? q.eq('bodega_id', sucursal) : q);
    const [compras, gastos, cuentas, deudas] = await Promise.all([
      todas(() => delCentro(supabaseClient.from('documentos_comerciales').select('fecha_emision, efectivo, transferencia')
        .in('tipo_documento', ['LIQUIDACION_COMPRA', 'FACTURA_COMPRA']).eq('anulada', false).gte('fecha_emision', desde)).order('fecha_emision')),
      todas(() => delCentro(supabaseClient.from('gastos').select('fecha, monto').gte('fecha', desde)).order('fecha')),
      todas(() => delCentro(supabaseClient.from('cuentas_tesoreria').select('tipo, saldo_actual, comprador_id').eq('activa', true)).order('tipo')),
      supabaseClient.rpc('cuentas_por_pagar').then((r) => { if (r.error) throw new Error(r.error.message); return r.data || []; }),
    ]);
    const dia = (v) => fechaLocalEcuador(new Date(v));
    const pagos = [
      ...compras.map((c) => ({ dia: dia(c.fecha_emision), efectivo: c.efectivo, transferencia: c.transferencia })),
      ...gastos.map((g) => ({ dia: dia(g.fecha), efectivo: g.monto, transferencia: 0 })),
    ];
    const p = proyectar(pagos, hoy);
    // de lo previsto para hoy se descuenta lo que ya salió
    const salidoHoy = (campo) => pagos.filter((x) => x.dia === hoy).reduce((a, x) => a + (Number(x[campo]) || 0), 0);
    p.dias[0].efectivo = Math.max(0, p.dias[0].efectivo - salidoHoy('efectivo'));
    p.dias[0].transferencia = Math.max(0, p.dias[0].transferencia - salidoHoy('transferencia'));
    const saldo = (caja) => cuentas.filter((c) => (c.tipo === 'CAJA_ACOPIO') === caja).reduce((a, c) => a + Number(c.saldo_actual || 0), 0);
    const enCaja = saldo(true), enBancos = saldo(false);
    // las cajas de los compradores móviles cuentan, pero ese efectivo lo llevan ellos
    const enMoviles = cuentas.filter((c) => c.tipo === 'CAJA_ACOPIO' && c.comprador_id).reduce((a, c) => a + Number(c.saldo_actual || 0), 0);
    const pendiente = deudas.filter((d) => !sucursal || d.sucursal === nombreSucursal).reduce((a, d) => a + Number(d.saldo || 0), 0);
    let margen = 10;
    try { margen = Number(localStorage.getItem('proyeccion_margen') ?? 10); } catch (e) { /* sin almacenamiento */ }

    el.innerHTML = `<div class="mod-titulo"><h2>Proyección de efectivo</h2></div>
      <div class="caja space-y-2">
        <p class="suave">Calculado para ${nombreSucursal.replace(/[<>&]/g, '')}, con las compras y gastos de las últimas 8 semanas.</p>
        ${p.diasHistoria < 14 ? `<p style="color:#b45309;font-weight:600">Todavía hay poco historial (${p.diasHistoria} día${p.diasHistoria === 1 ? '' : 's'}): tome estas cifras solo como referencia.</p>` : ''}
        <label class="block">Para cuántos días<select data-dias><option value="1">Solo hoy</option><option value="2" selected>Hoy y mañana</option><option value="3">3 días</option><option value="7">7 días</option></select></label>
        <label class="block">Colchón de seguridad (%)<input type="number" min="0" max="200" step="1" data-margen value="${margen}"></label>
        <label class="block"><input type="checkbox" data-pendiente style="width:auto;display:inline-block;margin-right:6px">Pagar también en efectivo lo que debo a agricultores (${usd(pendiente)})</label>
        <div data-resultado></div>
      </div>
      <div class="caja"><h3>Día por día</h3><div class="tabla"><table><thead><tr><th>Día</th><th>Efectivo esperado</th><th>Transferencias esperadas</th><th>Días parecidos usados</th></tr></thead><tbody>
        ${p.dias.map((d, i) => `<tr><td>${i ? d.nombre + ' ' + d.dia.slice(8) + '/' + d.dia.slice(5, 7) : 'Hoy (lo que falta)'}</td><td style="font-weight:700">${usd(d.efectivo)}</td><td>${usd(d.transferencia)}</td><td>${d.muestras}</td></tr>`).join('')}
        </tbody></table></div>
        <p class="suave">Es una estimación con lo que ya pasó: una cosecha fuerte, un feriado o un cambio de precio la pueden mover.</p>
      </div>`;

    const q = (s) => el.querySelector(s);
    function pintar() {
      const n = Number(q('[data-dias]').value);
      const m = Math.max(0, Number(q('[data-margen]').value) || 0);
      try { localStorage.setItem('proyeccion_margen', m); } catch (e) { /* sin almacenamiento */ }
      const tramo = p.dias.slice(0, n);
      const necesita = tramo.reduce((a, d) => a + d.efectivo, 0) * (1 + m / 100) + (q('[data-pendiente]').checked ? pendiente : 0);
      const banco = tramo.reduce((a, d) => a + d.transferencia, 0) * (1 + m / 100);
      const falta = necesita - enCaja;
      q('[data-resultado]').innerHTML = `<p>Debe tener en caja <strong style="font-size:1.5rem">${usd(necesita)}</strong></p>
        <p>Hoy tiene ${usd(enCaja)} en efectivo: ${usd(enCaja - enMoviles)} en la caja del centro y ${usd(enMoviles)} con los compradores móviles.</p>
        <p style="font-weight:700;color:${falta > 0.004 ? '#b91c1c' : '#15803d'}">${falta > 0.004 ? 'Le faltan ' + usd(falta) : 'Le alcanza; sobran ' + usd(-falta)}</p>
        ${banco > 0 ? `<p>Para transferencias: ${usd(banco)} (en bancos tiene ${usd(enBancos)}).</p>` : ''}`;
    }
    el.oninput = pintar;
    el.onchange = pintar;
    pintar();
  }

  window.moduloProyeccion = modulo;
  window.proyeccionEfectivo = { proyectar };
})();
