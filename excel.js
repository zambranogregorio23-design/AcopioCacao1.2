// Convierte las exportaciones en un archivo de Excel (.xlsx): cada dato en su celda, sin depender
// del separador ni del formato de números que tenga configurado el equipo.
(() => {
  // lee el texto separado por comas que arman las pantallas
  function leer(texto) {
    const filas = [];
    let fila = [];
    let campo = '';
    let comillas = false;
    for (let i = 0; i < texto.length; i++) {
      const c = texto[i];
      if (comillas) {
        if (c !== '"') campo += c;
        else if (texto[i + 1] === '"') { campo += '"'; i++; }
        else if (i + 1 >= texto.length || /[,\r\n]/.test(texto[i + 1])) comillas = false;
        else campo += c;
      } else if (c === '"' && campo === '') comillas = true;
      else if (c === ',') { fila.push(campo); campo = ''; }
      else if (c === '\n') { fila.push(campo); filas.push(fila); fila = []; campo = ''; }
      else if (c !== '\r') campo += c;
    }
    if (campo !== '' || fila.length) { fila.push(campo); filas.push(fila); }
    while (filas.length && filas[filas.length - 1].every((v) => v === '')) filas.pop();
    return filas;
  }

  const ACENTOS = { cedula: 'cédula', codigo: 'código', hectareas: 'hectáreas', certificacion: 'certificación', retencion: 'retención', numero: 'número', categoria: 'categoría', descripcion: 'descripción', telefono: 'teléfono', transaccion: 'transacción', auditoria: 'auditoría', dia: 'día' };
  const titulo = (t) => {
    const s = t.replace(/_/g, ' ').split(' ').map((p) => ACENTOS[p.toLowerCase()] || p).join(' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  };
  // cédulas, códigos y teléfonos se quedan como texto para no perder ceros
  const ES_CODIGO = /c[eé]dula|identifica|ruc|tel[eé]fono|c[oó]digo|n[uú]mero|factura\s*id|facturaid|^factura$|^id$/i;
  const xml = (t) => String(t).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').slice(0, 32000)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const letra = (i) => (i < 26 ? '' : letra(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));
  const serial = (a, m, d, h = 0, mi = 0) => Date.UTC(a, m - 1, d, h, mi) / 864e5 + 25569;

  // estilos: 1 encabezado, 2 fecha, 3 fecha y hora, 4 número con decimales
  function celda(valor, ref, cabecera, esTitulo) {
    const v = valor.replace(/^'(?=[=+\-@])/, '');
    const texto = (estilo) => `<c r="${ref}" t="inlineStr"${estilo}><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
    if (v === '') return '';
    if (esTitulo) return texto(' s="1"');
    let m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return `<c r="${ref}" s="2"><v>${serial(+m[1], +m[2], +m[3])}</v></c>`;
    m = v.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return `<c r="${ref}" s="2"><v>${serial(+m[3], +m[2], +m[1])}</v></c>`;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && !Number.isNaN(Date.parse(v))) {
      const ec = new Date(Date.parse(v) - 5 * 36e5); // hora de Ecuador
      return `<c r="${ref}" s="3"><v>${serial(ec.getUTCFullYear(), ec.getUTCMonth() + 1, ec.getUTCDate(), ec.getUTCHours(), ec.getUTCMinutes())}</v></c>`;
    }
    if (/^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(v) && !ES_CODIGO.test(cabecera)) return `<c r="${ref}"${v.includes('.') ? ' s="4"' : ''}><v>${v}</v></c>`;
    return texto('');
  }

  function hoja(filas) {
    const cab = filas[0] || [];
    // una tabla simple lleva filtros; los resúmenes por bloques no
    let fin = filas.length;
    if (fin && filas[fin - 1][0] === 'TOTALES') {
      filas.splice(fin - 1, 0, []); // fila en blanco para que el filtro no mezcle los totales
      fin -= 1;
    }
    const tabla = cab.length > 2 && filas.slice(0, fin).every((f) => f.length === cab.length);
    const columnas = Math.max(1, ...filas.map((f) => f.length));
    const anchos = Array.from({ length: columnas }, (_, i) => Math.min(45, Math.max(10, ...filas.map((f) => (f[i] || '').length + 3))));
    const cuerpo = filas.map((f, r) => `<row r="${r + 1}">${f.map((v, i) => celda(r === 0 && tabla ? titulo(v) : v, letra(i) + (r + 1), cab[i] || '', r === 0)).join('')}</row>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0">${tabla ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ''}</sheetView></sheetViews>
<cols>${anchos.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join('')}</cols><sheetData>${cuerpo}</sheetData>${tabla ? `<autoFilter ref="A1:${letra(cab.length - 1)}${fin}"/>` : ''}</worksheet>`;
  }

  // un .xlsx es un zip; se arma sin comprimir
  const TABLA_CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLA_CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(archivos) {
    const enc = new TextEncoder();
    const n = (valor, bytes) => Array.from({ length: bytes }, (_, i) => (valor >>> (8 * i)) & 255);
    const partes = [];
    const indice = [];
    let pos = 0;
    archivos.forEach(([nombre, texto]) => {
      const nom = enc.encode(nombre);
      const datos = typeof texto === 'string' ? enc.encode(texto) : texto; // texto o bytes
      const comun = [...n(20, 2), ...n(0x800, 2), ...n(0, 2), ...n(0, 2), ...n(0x21, 2), ...n(crc(datos), 4), ...n(datos.length, 4), ...n(datos.length, 4), ...n(nom.length, 2), ...n(0, 2)];
      partes.push(new Uint8Array([...n(0x04034b50, 4), ...comun]), nom, datos);
      indice.push(new Uint8Array([...n(0x02014b50, 4), ...n(20, 2), ...comun, ...n(0, 2), ...n(0, 2), ...n(0, 2), ...n(0, 4), ...n(pos, 4)]), nom);
      pos += 30 + nom.length + datos.length;
    });
    const tam = indice.reduce((s, p) => s + p.length, 0);
    const final = new Uint8Array([...n(0x06054b50, 4), ...n(0, 4), ...n(archivos.length, 2), ...n(archivos.length, 2), ...n(tam, 4), ...n(pos, 4), ...n(0, 2)]);
    return new Blob([...partes, ...indice, final], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  window.crearZip = (archivos) => new Blob([zip(archivos)], { type: 'application/zip' });

  const NS = 'http://schemas.openxmlformats.org';
  window.crearExcel = (contenido) => zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Datos" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="${NS}/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFDCE6F5"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="5"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ['xl/worksheets/sheet1.xml', hoja(leer(contenido))],
  ]);
})();
