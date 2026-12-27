// Foto del agricultor: se guarda en almacenamiento privado y solo se muestra en el registro de agricultores
(() => {
  const almacen = () => supabaseClient.storage.from('fotos-agricultores');

  // reduce la foto a 600 px para que suba rápido desde el campo
  async function reducir(archivo) {
    const img = await createImageBitmap(archivo).catch(() => null);
    if (!img) throw new Error('El archivo no es una foto válida.');
    const k = Math.min(1, 600 / Math.max(img.width, img.height));
    const lienzo = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
    lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
    return new Promise((ok) => lienzo.toBlob(ok, 'image/jpeg', 0.82));
  }

  async function subir(archivo) {
    const ruta = `${centroIdActual}/${crypto.randomUUID()}.jpg`;
    const { error } = await almacen().upload(ruta, await reducir(archivo), { contentType: 'image/jpeg' });
    if (error) throw new Error('No se pudo subir la foto: ' + error.message);
    return ruta;
  }

  const borrar = (ruta) => ruta && almacen().remove([ruta]);

  async function direcciones(rutas) {
    if (!rutas.length || navigator.onLine === false) return {};
    const { data } = await almacen().createSignedUrls(rutas, 3600);
    return Object.fromEntries((data || []).filter((x) => x.signedUrl).map((x) => [x.path, x.signedUrl]));
  }

  // pone las fotos en los huecos marcados con data-foto="ruta"
  async function pintar(zona) {
    const huecos = [...zona.querySelectorAll('[data-foto]')];
    const url = await direcciones(huecos.map((h) => h.dataset.foto));
    huecos.forEach((h) => {
      if (!url[h.dataset.foto]) return;
      const img = Object.assign(document.createElement('img'), { src: url[h.dataset.foto], alt: 'Foto del agricultor' });
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;border-radius:inherit';
      h.replaceChildren(img);
    });
  }

  // cambiar la foto de un agricultor ya registrado
  function cambiar(id, anterior, alTerminar) {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    input.addEventListener('change', async () => {
      if (!input.files[0]) return;
      if (navigator.onLine === false) return alert('Sin conexión: la foto necesita Internet.');
      let ruta = null;
      try {
        ruta = await subir(input.files[0]);
        const { error } = await supabaseClient.from('agricultores').update({ foto: ruta }).eq('id', id);
        if (error) throw error;
        await borrar(anterior);
        alert('Foto guardada.');
        alTerminar?.();
      } catch (e) { await borrar(ruta); alert(e.message); }
    });
    input.click();
  }

  window.fotos = { subir, borrar, pintar, cambiar };
})();
