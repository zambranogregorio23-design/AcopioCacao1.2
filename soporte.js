// Soporte técnico a distancia. El cliente decide cuándo se conectan: genera un código de un solo uso
// en Escritorio remoto de Chrome y lo envía por WhatsApp. La app no controla el equipo ni guarda códigos.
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
  d.style.cssText = 'width:min(460px,92vw);border:0;border-radius:16px;padding:20px;box-shadow:0 20px 60px rgba(0,0,0,.35);color:#1f2937';
  d.innerHTML = `
    <h2 class="text-base font-bold mb-2">Soporte técnico remoto</h2>
    <p class="text-sm mb-3">Usted autoriza la conexión y puede cortarla cuando quiera. Mientras dure, el técnico verá su pantalla y podrá usar su computadora: cierre antes lo que sea privado.</p>
    <p class="text-sm font-bold mb-1">En computadora</p>
    <ol class="text-sm mb-3" style="list-style:decimal;padding-left:20px">
      <li>Abra Escritorio remoto de Chrome con el botón 1.</li>
      <li>En "Recibir asistencia", instale lo que le pida y toque "Generar código".</li>
      <li>Envíe el código por WhatsApp con el botón 2. Vence en 5 minutos y sirve una sola vez.</li>
      <li>Acepte la conexión. Para terminar, toque "Detener uso compartido".</li>
    </ol>
    <p class="text-sm mb-3"><b>En celular:</b> escríbanos con el botón 2 y comparta su pantalla en una videollamada de WhatsApp.</p>
    <p class="text-xs mb-3" style="color:#b91c1c">Nunca le pediremos su contraseña ni claves del banco.</p>
    <a class="btn-outline w-full py-2.5 text-sm mb-2" style="display:block;text-align:center" href="https://remotedesktop.google.com/support" target="_blank" rel="noopener">1. Abrir Escritorio remoto de Chrome</a>
    <a class="btn-primary w-full py-2.5 text-sm mb-2" style="display:block;text-align:center" data-wa target="_blank" rel="noopener">2. Pedir soporte por WhatsApp</a>
    <p class="text-xs mb-2" data-estado></p>
    <button type="button" class="btn-outline w-full py-2 text-sm" data-cerrar>Cerrar</button>`;

  const wa = d.querySelector('[data-wa]');
  const estado = d.querySelector('[data-estado]');
  boton.addEventListener('click', () => {
    const correo = document.getElementById('correoSesion')?.textContent.trim() || '';
    wa.href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Hola, necesito soporte técnico de AcopioCacao. Mi usuario: ${correo}. Mi código de conexión es: `)}`;
    estado.textContent = '';
    d.showModal();
  });
  // además del WhatsApp, el pedido queda anotado en el panel del propietario
  wa.addEventListener('click', async () => {
    const { error } = await supabaseClient.rpc('pedir_soporte', { p_detalle: '' });
    estado.textContent = error ? 'No se pudo anotar el pedido; escríbanos igual por WhatsApp.' : 'Pedido anotado. Envíe el mensaje en WhatsApp.';
  });
  d.querySelector('[data-cerrar]').addEventListener('click', () => d.close());
})();
