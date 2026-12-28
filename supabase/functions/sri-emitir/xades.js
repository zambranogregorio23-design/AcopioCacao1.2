// Firma XAdES-BES que pide el SRI. Cada bloque firmado se escribe ya en forma canónica (C14N).
// cripto: { sha1(texto) -> base64 de SHA-1 en UTF-8, firmar(texto) -> base64 RSA-SHA1 }
const DS = 'http://www.w3.org/2000/09/xmldsig#';
const ETSI = 'http://uri.etsi.org/01903/v1.3.2#';
const NS = ` xmlns:ds="${DS}" xmlns:etsi="${ETSI}"`;
const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const alg = (etiqueta, a) => `<ds:${etiqueta} Algorithm="${a}"></ds:${etiqueta}>`;
const digest = (valor) => `${alg('DigestMethod', DS + 'sha1')}<ds:DigestValue>${valor}</ds:DigestValue>`;

// cert: { base64, huella (SHA-1 del DER en base64), emisor (RFC 2253), serie (decimal), modulo, exponente }
export function firmarXml(xml, cert, cripto, ahora = new Date()) {
  const n = () => Math.floor(Math.random() * 900000) + 100000;
  const id = `Signature${n()}`;
  const idProp = `${id}-SignedProperties${n()}`, idCert = `Certificate${n()}`, idRef = `Reference-ID-${n()}`;
  const hora = new Date(ahora.getTime() - 5 * 3600e3).toISOString().slice(0, 19) + '-05:00';

  const propiedades = (ns) => `<etsi:SignedProperties${ns} Id="${idProp}"><etsi:SignedSignatureProperties><etsi:SigningTime>${hora}</etsi:SigningTime>`
    + `<etsi:SigningCertificate><etsi:Cert><etsi:CertDigest>${digest(cert.huella)}</etsi:CertDigest><etsi:IssuerSerial><ds:X509IssuerName>${esc(cert.emisor)}</ds:X509IssuerName>`
    + `<ds:X509SerialNumber>${cert.serie}</ds:X509SerialNumber></etsi:IssuerSerial></etsi:Cert></etsi:SigningCertificate></etsi:SignedSignatureProperties>`
    + `<etsi:SignedDataObjectProperties><etsi:DataObjectFormat ObjectReference="#${idRef}"><etsi:Description>contenido comprobante</etsi:Description><etsi:MimeType>text/xml</etsi:MimeType></etsi:DataObjectFormat></etsi:SignedDataObjectProperties></etsi:SignedProperties>`;
  const clave = (ns) => `<ds:KeyInfo${ns} Id="${idCert}"><ds:X509Data><ds:X509Certificate>${cert.base64}</ds:X509Certificate></ds:X509Data>`
    + `<ds:KeyValue><ds:RSAKeyValue><ds:Modulus>${cert.modulo}</ds:Modulus><ds:Exponent>${cert.exponente}</ds:Exponent></ds:RSAKeyValue></ds:KeyValue></ds:KeyInfo>`;
  const firmado = (ns) => `<ds:SignedInfo${ns} Id="${id}-SignedInfo">${alg('CanonicalizationMethod', 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315')}${alg('SignatureMethod', DS + 'rsa-sha1')}`
    + `<ds:Reference Id="SignedPropertiesID${n0}" Type="http://uri.etsi.org/01903#SignedProperties" URI="#${idProp}">${digest(cripto.sha1(propiedades(NS)))}</ds:Reference>`
    + `<ds:Reference URI="#${idCert}">${digest(cripto.sha1(clave(NS)))}</ds:Reference>`
    + `<ds:Reference Id="${idRef}" URI="#comprobante"><ds:Transforms>${alg('Transform', DS + 'enveloped-signature')}</ds:Transforms>${digest(cripto.sha1(xml))}</ds:Reference></ds:SignedInfo>`;
  const n0 = n();

  const valor = cripto.firmar(firmado(NS));
  const firma = `<ds:Signature${NS} Id="${id}">${firmado('')}<ds:SignatureValue Id="SignatureValue${n()}">${valor}</ds:SignatureValue>${clave('')}`
    + `<ds:Object Id="${id}-Object"><etsi:QualifyingProperties Target="#${id}">${propiedades('')}</etsi:QualifyingProperties></ds:Object></ds:Signature>`;
  const corte = xml.lastIndexOf('</');
  return '<?xml version="1.0" encoding="UTF-8"?>' + xml.slice(0, corte) + firma + xml.slice(corte);
}
