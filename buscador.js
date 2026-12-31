// Buscador de acciones de la barra superior: escribe lo que necesitas y te lleva directo
(() => {
  // [pantalla, título, otras palabras con las que se busca, elemento al que se salta]
  const ACCIONES = [
    ['tabComprar', 'Hacer una compra', 'nueva compra comprar pesar factura ticket cacao maracuya cafe pimienta', '#buscarAgricultor'],
    ['tabFacturas', 'Buscar facturas', 'factura fecha corregir anular contabilidad sri', '#fbDesde'],
    ['tabFacturas', 'Descargar facturas en Excel', 'exportar excel archivo', '#fbCsv'],
    ['tabRecepcion', 'Recibir producto del comprador móvil', 'pesar entrega faltante merma contraste recepcion'],
    ['tabAgricultores', 'Registrar agricultor', 'nuevo productor cedula codigo finca', '#nombre'],
    ['tabCampo', 'Recorrer una finca y medir su área', 'tecnico campo gps ubicacion hectareas poligono'],
    ['tabAgricultores', 'Importar agricultores', 'subir archivo csv lista', '#archivoImportar'],
    ['tabCaja', 'Abrir o cerrar caja', 'cuadre billetes monedas efectivo arqueo ingresar dinero', '#cardCuadre'],
    ['tabCaja', 'Registrar un gasto', 'gastos transporte combustible sueldos', '#gastoDescripcion'],
    ['tabCaja', 'Buscar gastos por fecha', 'categoria', '#gbDesde'],
    ['tabAnticipos', 'Entregar un anticipo', 'adelanto prestamo agricultor', '#formAnticipo select'],
    ['tabCuentas', 'Pagar o cobrar pendientes', 'deudas saldo por pagar por cobrar clientes'],
    ['tabApoyos', 'Registrar apoyo a un productor', 'capacitacion visita insumo evidencia foto', '#seccionApoyos [data-nuevo] select'],
    ['tabApoyos', 'Productores por certificación, recinto o zona', 'padron exportar coordenadas geolocalizacion ubicacion hectareas'],
    ['tabControl', 'Ver compras por producto y fecha', 'grafico reporte dia agricultor vendio quintales'],
    ['tabReportes', 'Cierre del periodo y auditoría', 'reportes retenciones bitacora quien cambio'],
    ['tabBodega', 'Inventario de bodega', 'insumos productos ingreso salida ajuste precio stock'],
    ['tabCalidad', 'Analizar calidad de un lote', 'humedad secado fumigacion ensacado'],
    ['tabTrazabilidad', 'Ficha y mapa de una finca', 'poligono deforestacion gps origen'],
    ['tabTraslados', 'Enviar o recibir un traslado', 'traslado transferencia sucursal bodega guia chofer', '#seccionTraslados [name=destino]'],
    ['tabSri', 'Emitir factura o liquidación de compra (SRI)', 'sri factura electronica liquidacion compra comprobante autorizacion', '#seccionSri'],
    ['tabVentas', 'Registrar una venta local', 'vender venta exportadora cliente cobrar ganancia', '#seccionVentas [name=producto_id]'],
    ['tabUtilidad', 'Ver la utilidad del mes', 'ganancia perdida resultado rentabilidad ventas gastos sueldos'],
    ['tabBolsa', 'Ver el precio de bolsa y el sugerido', 'cotizacion nueva york cacao sugerencia subio bajo'],
    ['tabProyeccion', 'Saber cuánto efectivo tener en caja', 'proyeccion dinero falta manana semana'],
    ['tabContratos', 'Crear contrato de venta', 'toneladas bolsa precio exportacion'],
    ['tabExportaciones', 'Crear o revisar un embarque', 'exportacion contenedor aduana documentos'],
    ['tabChocolate', 'Registrar un lote de chocolate', 'produccion receta porcentaje cacao merma grano'],
    ['tabClientes', 'Clientes', 'ruc comprador'],
    ['tabProveedores', 'Proveedores: a quién le pago', 'ruc proveedor pagos'],
    ['tabSucursales', 'Crear centro de acopio o usuario', 'sucursal operador correo contraseña permisos'],
    ['tabFirma', 'Firma electrónica', 'p12 certificado'],
    ['tabAjustes', 'Mensajes SMS al agricultor', 'mensaje celular aviso pago venta prueba', '#cardSms input'],
    ['tabAjustes', 'Cambiar logo, RUC o datos del ticket', 'ajustes configuracion impresora telefono nombre'],
    ['tabTesoreriaNomina', 'Cuentas de caja y bancos', 'tesoreria saldo cuenta editar eliminar traspaso banco'],
    ['tabNomina', 'Empleados y sueldos', 'personal sueldo trabajador nomina rol de pagos'],
    ['tabActivos', 'Activos del centro', 'equipos balanza vehiculo'],
    ['tabAlertas', 'Alertas y rendimiento por zona', 'conversion monilla baba escurrido avisos'],
  ];
  const limpio = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const boton = document.getElementById('btnBuscar');
  const zona = document.getElementById('buscadorApp');
  const input = zona.querySelector('input');
  const lista = zona.querySelector('ul');
  let hallados = [];
  let marcado = 0;

  // solo las pantallas que este usuario tiene en el menú
  const disponible = (id) => {
    const b = document.getElementById(id);
    return Boolean(b) && !b.hidden && !b.classList.contains('hidden') && getComputedStyle(b).display !== 'none';
  };
  function opciones() {
    const menu = [...document.querySelectorAll('#appNav button[id]')].map((b) => [b.id, b.textContent.trim(), '']);
    return [...ACCIONES, ...menu].filter(([id]) => disponible(id));
  }

  function pintar() {
    const palabras = limpio(input.value).split(/\s+/).filter((p) => p.length > 1 || /\d/.test(p));
    hallados = !input.value.trim() ? [] : opciones()
      .map((a) => {
        const titulo = limpio(a[1]);
        const texto = `${titulo} ${limpio(a[2])} ${limpio(document.getElementById(a[0]).textContent)}`;
        const ok = palabras.length ? palabras.every((p) => texto.includes(p)) : titulo.startsWith(limpio(input.value.trim()));
        return { a, ok, peso: palabras.filter((p) => titulo.includes(p)).length };
      })
      .filter((x) => x.ok).sort((x, y) => y.peso - x.peso).slice(0, 8).map((x) => x.a);
    marcado = 0;
    dibujar();
  }
  function dibujar() {
    lista.hidden = !input.value.trim();
    lista.innerHTML = hallados.length
      ? hallados.map(([id, titulo], i) => `<li role="option" data-i="${i}" aria-selected="${i === marcado}">${titulo}<small>${document.getElementById(id).textContent.trim()}</small></li>`).join('')
      : '<li class="nada">No se encontró. Pruebe con otra palabra.</li>';
  }

  function cerrar() {
    input.value = '';
    pintar();
    input.blur();
    document.body.classList.remove('buscando');
  }
  // las pantallas se cargan de a poco: se espera a que aparezca el elemento
  function saltar(selector, intentos = 30) {
    const el = document.querySelector(selector);
    if (!el || !el.getClientRects().length) {
      if (intentos) setTimeout(() => saltar(selector, intentos - 1), 150);
      return;
    }
    el.scrollIntoView({ block: 'center' });
    if (el.matches('input, select, textarea, button')) el.focus({ preventScroll: true });
  }
  function ir(accion) {
    if (!accion) return;
    const [id, , , destino] = accion;
    cerrar();
    document.getElementById(id).click();
    if (destino) setTimeout(() => saltar(destino), 200);
  }

  input.addEventListener('input', pintar);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return cerrar();
    if (e.key === 'Enter') { e.preventDefault(); return ir(hallados[marcado]); }
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hallados.length) {
      e.preventDefault();
      marcado = (marcado + (e.key === 'ArrowDown' ? 1 : -1) + hallados.length) % hallados.length;
      dibujar();
    }
  });
  lista.addEventListener('mousedown', (e) => e.preventDefault());
  lista.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) ir(hallados[Number(li.dataset.i)]); });
  boton.addEventListener('click', () => { document.body.classList.toggle('buscando'); if (document.body.classList.contains('buscando')) input.focus(); else cerrar(); });
  document.addEventListener('click', (e) => { if (!zona.contains(e.target) && e.target !== boton && (input.value || document.body.classList.contains('buscando'))) cerrar(); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.body.classList.add('buscando'); input.focus(); }
  });
})();
