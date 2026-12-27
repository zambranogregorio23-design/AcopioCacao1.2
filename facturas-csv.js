// CSV de facturas según la búsqueda de la pantalla: una fila por producto vendido
(() => {
  const v = (id) => document.getElementById(id).value.trim();
  const num = (n) => Number(n || 0).toFixed(2);
  const diaEc = (f) => fechaLocalEcuador(new Date(f));
  const celda = (x) => { let t = String(x ?? ''); if (/^[=+@]/.test(t) || /^-(?![\d.])/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };

  // trae todo, de 1000 en 1000
  async function todas(consulta) {
    const filas = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await consulta().range(i, i + 999);
      if (error) throw new Error(error.message);
      filas.push(...(data || []));
      if (!data || data.length < 1000) return filas;
    }
  }

  async function descargar() {
    let desde = v('fbDesde');
    let hasta = v('fbHasta');
    const producto = v('fbProducto');
    const texto = v('fbTexto').toLowerCase();
    // sin búsqueda, se descarga lo que se ve: las de hoy o todas
    if (!desde && !hasta && !producto && !texto && soloFacturasDelDia) desde = hasta = fechaLocalEcuador();
    if (desde && hasta && desde > hasta) return alert('"Desde" debe ser anterior o igual a "Hasta".');

    const facturas = (await todas(() => {
      let q = supabaseClient.from('facturas')
        .select('id, fecha, total, retencion, neto, efectivo, transferencia, con_factura, anulada, bono_acumulado, descuento_anticipos, agricultor_id, agricultores(nombre)')
        .eq('centro_id', centroIdActual);
      if (desde) q = q.gte('fecha', rangoDiaEcuadorUTC(desde).inicio);
      if (hasta) q = q.lte('fecha', rangoDiaEcuadorUTC(hasta).fin);
      return q.order('fecha').order('id');
    })).filter((f) => !f.anulada && (!texto || String(f.agricultores?.nombre || '').toLowerCase().includes(texto)));

    const items = {};
    for (let i = 0; i < facturas.length; i += 150) {
      const ids = facturas.slice(i, i + 150).map((f) => f.id);
      (await todas(() => supabaseClient.from('compra_items').select('id, factura_id, producto, unidad, peso_neto, precio_unitario, total').eq('centro_id', centroIdActual).in('factura_id', ids).order('id')))
        .forEach((it) => (items[it.factura_id] ||= []).push(it));
    }
    const lista = facturas.filter((f) => !producto || (items[f.id] || []).some((it) => claveProductoConversion(it.producto) === producto));
    if (!lista.length) return alert('No hay facturas con esa búsqueda.');

    const resumen = await supabaseClient.rpc('resumen_agricultores');
    if (resumen.error) throw new Error(resumen.error.message);
    const bonos = new Map((resumen.data || []).map((r) => [r.tercero_id, r.bono]));

    const suma = { libras: 0, con: 0, sin: 0, subtotal: 0, retencion: 0, anticipo: 0, pagado: 0, bono: 0 };
    const filas = lista.flatMap((f) => {
      const pagado = Number(f.efectivo || 0) + Number(f.transferencia || 0);
      const conF = f.con_factura !== false;
      suma.con += conF ? Number(f.neto) : 0;
      suma.sin += conF ? 0 : Number(f.neto);
      suma.subtotal += Number(f.total || 0);
      suma.retencion += Number(f.retencion || 0);
      suma.anticipo += Number(f.descuento_anticipos || 0);
      suma.pagado += pagado;
      suma.bono += Number(f.bono_acumulado || 0);
      // los valores de la factura van solo en su primera fila, para que las columnas se puedan sumar
      return (items[f.id] || [{}]).map((it, i) => {
        const libras = Number(it.peso_neto || 0) / 0.45359237; // peso_neto se guarda en kg
        suma.libras += libras;
        const deFactura = i === 0
          ? [conF ? num(f.neto) : '', conF ? '' : num(f.neto), num(f.total), num(f.retencion), num(f.descuento_anticipos), num(pagado), num(f.bono_acumulado), num(bonos.get(f.agricultor_id))]
          : Array(8).fill('');
        return [diaEc(f.fecha), f.agricultores?.nombre, it.producto, num(libras), it.precio_unitario, it.unidad || 'lb', num(it.total), conF ? 'Sí' : 'No', ...deFactura];
      });
    });
    filas.push(['TOTALES', '', '', num(suma.libras), '', '', '', '', num(suma.con), num(suma.sin), num(suma.subtotal), num(suma.retencion), num(suma.anticipo), num(suma.pagado), num(suma.bono), '']);

    const cabecera = 'fecha,agricultor,producto,libras,precio,precio_por,valor_producto,hizo_factura,valor_a_pagar_con_factura,valor_a_pagar_sin_factura,subtotal,descuento_retencion,anticipo_descontado,total_pagado,bono_de_la_compra,bono_acumulado_agricultor';
    descargarCSV(`facturas_${desde || 'inicio'}_${hasta || fechaLocalEcuador()}.csv`, [cabecera, ...filas.map((f) => f.map(celda).join(','))].join('\n'));
  }

  document.getElementById('fbCsv').addEventListener('click', async (e) => {
    if (navigator.onLine === false) return alert('Sin conexión: la descarga necesita Internet.');
    const boton = e.currentTarget;
    boton.disabled = true;
    try { await descargar(); } catch (err) { alert('No se pudo descargar: ' + err.message); }
    boton.disabled = false;
  });
})();
