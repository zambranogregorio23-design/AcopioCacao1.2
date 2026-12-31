// Módulos del plan: el propietario los activa o desactiva por empresa en su panel.
// Sin registro = activado. Aquí solo se ocultan pantallas y botones; no cambia ningún cálculo.
(() => {
  'use strict';
  const PANTALLAS = {
    compras: ['#tabComprar', '#tabFacturas'],
    recepcion: ['#tabRecepcion'],
    calidad: ['#tabCalidad'],
    bodega: ['#tabBodega'],
    ventas: ['#tabVentas'],
    contratos: ['#tabContratos'],
    embarques: ['#tabExportaciones'],
    chocolate: ['#tabChocolate'],
    clientes: ['#tabClientes'],
    anticipos: ['#tabAnticipos'],
    cuentas: ['#tabCuentas'],
    bancos: ['#tabTesoreriaNomina'],
    empleados: ['#tabNomina'],
    activos: ['#tabActivos'],
    ajustes: ['#tabAjustes'],
    asistente: ['#tabAsistente'],
    caja: ['#tabCaja', '#tabProyeccion'],
    precios: ['#tabBolsa', 'div:has(> #cfgPrecioBase)', 'div:has(> #cfgPrecioCafe)', 'div:has(> #cfgPrecioPimienta)', 'div:has(> #cfgPrecioMaracuyaKg)'],
    agricultores: ['#tabAgricultores', '#tabApoyos'],
    cupos: ['.mod-cupo'],
    liquidaciones: ['#tabSri', '#tabFirma'],
    reportes: ['#tabControl', '#tabReportes', '#tabUtilidad'],
    alertas: ['#tabAlertas'],
    sucursales: ['#tabSucursales', '#tabTraslados'],
    trazabilidad: ['#tabTrazabilidad', '#tabCampo'],
    balanza: ['button[onclick*="Balanza"]'],
  };
  const CLAVE = 'modulos_bloqueados';
  let bloqueados = [];
  let ocultos = [];
  const estilo = document.head.appendChild(document.createElement('style'));
  window.planBloqueado = (m) => bloqueados.includes(m);
  window.avisoPlan = () => alert('Esta función no está incluida en su plan. Comuníquese con AcopioCacao para activarla.');

  function aplicar(lista) {
    bloqueados = lista;
    ocultos = lista.flatMap((m) => PANTALLAS[m] || []);
    // una regla por selector: si un navegador no entiende alguno, las demás siguen
    estilo.textContent = ocultos.map((s) => `${s}{display:none !important}`).join('\n');
    // un título del menú sin ninguna opción visible también se oculta
    document.querySelectorAll('#appNav .grupo').forEach((g) => {
      let b = g.nextElementSibling;
      let alguna = false;
      for (; b && !b.classList.contains('grupo'); b = b.nextElementSibling) alguna ||= getComputedStyle(b).display !== 'none';
      g.style.display = alguna ? '' : 'none';
    });
  }
  // también frena los accesos que abren una pantalla oculta desde otro botón
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button, a');
    if (!b || !ocultos.some((s) => b.matches(s))) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    window.avisoPlan();
  }, true);

  try { aplicar(JSON.parse(localStorage.getItem(CLAVE)) || []); } catch (e) { /* sin copia guardada */ }

  async function consultar() {
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return;
    const { data, error } = await supabaseClient.rpc('modulos_bloqueados');
    if (error || !Array.isArray(data)) return; // sin conexión: queda lo último que se supo
    localStorage.setItem(CLAVE, JSON.stringify(data));
    aplicar(data);
  }
  consultar().catch(() => {});
  window.addEventListener('focus', () => consultar().catch(() => {}));
})();
