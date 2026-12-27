import forge from 'npm:node-forge@1.3.1';

export class ErrorFirma extends Error {}

const esClaveIncorrecta = /password|mac could not be verified/i;

// Abre un .p12/.pfx y devuelve los datos del certificado de firma. No guarda ni registra nada.
export function leerFirma(p12Base64: string, clave: string, ahora = new Date()) {
  let p12: any;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.decode64(p12Base64));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, clave);
  } catch (e) {
    throw new ErrorFirma(esClaveIncorrecta.test(String((e as Error).message))
      ? 'La clave de la firma no es correcta.'
      : 'No se pudo leer el archivo. Debe ser la firma en formato .p12 o .pfx.');
  }
  const bolsas = (tipo: string): any[] => p12.getBags({ bagType: tipo })[tipo] ?? [];
  const llaves = [...bolsas(forge.pki.oids.pkcs8ShroudedKeyBag), ...bolsas(forge.pki.oids.keyBag)];
  if (!llaves.length) throw new ErrorFirma('El archivo no contiene la clave privada, no sirve para firmar.');
  const modulos = llaves.map((b) => b.key?.n?.toString(16)).filter(Boolean);

  const certs: any[] = bolsas(forge.pki.oids.certBag).map((b) => b.cert).filter(Boolean)
    .filter((c: any) => !c.getExtension('basicConstraints')?.cA)
    .filter((c: any) => !modulos.length || modulos.includes(c.publicKey?.n?.toString(16)));
  if (!certs.length) throw new ErrorFirma('No se encontró un certificado de firma dentro del archivo.');

  // primero los vigentes, luego los marcados para firmar, luego el que vence más tarde
  const puntos = (c: any) => {
    const uso: any = c.getExtension('keyUsage');
    return (c.validity.notAfter > ahora ? 4 : 0) + (uso?.nonRepudiation ? 2 : 0) + (uso?.digitalSignature ? 1 : 0);
  };
  certs.sort((a, b) => puntos(b) - puntos(a) || b.validity.notAfter - a.validity.notAfter);
  const c = certs[0];
  if (c.validity.notAfter <= ahora) throw new ErrorFirma(`La firma venció el ${c.validity.notAfter.toISOString().slice(0, 10)}.`);

  const campo = (attrs: any[], nombre: string) => String(attrs.find((a) => a.name === nombre || a.shortName === nombre)?.value ?? '');
  // las entidades de Ecuador guardan RUC o cédula en extensiones propias
  const textos: string[] = c.extensions.filter((x: any) => String(x.id).startsWith('1.3.6.1.4.1.')).map((x: any) => String(x.value));
  textos.push(campo(c.subject.attributes, 'serialNumber'));
  const buscar = (largo: number) => {
    for (const t of textos) {
      const m = t.match(new RegExp(`(?<!\\d)\\d{${largo}}(?!\\d)`));
      if (m) return m[0];
    }
    return null;
  };

  return {
    titular: campo(c.subject.attributes, 'commonName') || 'Sin nombre',
    emisor: campo(c.issuer.attributes, 'organizationName') || campo(c.issuer.attributes, 'commonName') || null,
    identificacion: buscar(13) ?? buscar(10),
    desde: c.validity.notBefore.toISOString() as string,
    hasta: c.validity.notAfter.toISOString() as string,
  };
}
