-- Datos del agricultor: solo se revisa lo que se ingresa o cambia
create or replace function public.validar_tercero() returns trigger language plpgsql set search_path = public as $$
declare c text := trim(coalesce(new.identificacion,'')); s int := 0; d int; m text[];
begin
  if new.es_productor and not coalesce(new.es_cliente,false) and (tg_op = 'INSERT' or new.identificacion is distinct from old.identificacion) then
    if c !~ '^(\d{10}|\d{10}001)$' or not (substr(c,1,2)::int between 1 and 24 or substr(c,1,2) = '30') then
      raise exception 'La cédula o RUC no es válida: deben ser 10 o 13 dígitos.'; end if;
    if length(c) = 10 then
      for i in 1..9 loop d := substr(c,i,1)::int * (case when i % 2 = 1 then 2 else 1 end); s := s + case when d > 9 then d - 9 else d end; end loop;
      if (10 - s % 10) % 10 <> substr(c,10,1)::int then raise exception 'La cédula no es válida: revise los dígitos.'; end if;
    end if;
  end if;
  if new.hectareas is not null and (tg_op = 'INSERT' or new.hectareas is distinct from old.hectareas) and (new.hectareas <= 0 or new.hectareas > 10000) then
    raise exception 'Las hectáreas deben ser mayores a cero.'; end if;
  if nullif(trim(new.gps),'') is not null and (tg_op = 'INSERT' or new.gps is distinct from old.gps) then
    m := regexp_match(new.gps, '^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$');
    if m is null or m[1]::numeric not between -5.1 and 1.8 or m[2]::numeric not between -92.1 and -75.1 then
      raise exception 'Las coordenadas no están en Ecuador. Escriba latitud, longitud (ej. -0.253000, -79.175000).'; end if;
  end if;
  return new;
end $$;
drop trigger if exists validar_tercero on public.terceros_socios;
create trigger validar_tercero before insert or update on public.terceros_socios for each row execute function public.validar_tercero();

-- Un solo producto por embarque y sin pasarse del contrato (5 % de tolerancia)
create or replace function public.contrato_excedido(p_contrato uuid, p_exportacion uuid, p_lote uuid, p_qq numeric) returns text
language plpgsql stable security definer set search_path = public as $$
declare c contratos; t numeric;
begin
  select * into c from contratos where id = p_contrato;
  if c.id is null then return null; end if;
  select (coalesce(sum(el.cantidad),0) + coalesce(p_qq,0)) * 45.36 / 1000 into t
    from exportacion_lotes el join exportaciones e on e.id = el.exportacion_id
   where e.estado <> 'ANULADO' and (e.contrato_id = c.id or e.id = p_exportacion)
     and not (el.exportacion_id = p_exportacion and el.lote_id is not distinct from p_lote);
  if t > c.toneladas * 1.05 then
    return format('El contrato %s es de %s t y quedarían %s t. Reduzca la cantidad.', c.codigo, trim_scale(c.toneladas), round(t,2)); end if;
  return null;
end $$;

create or replace function public.reglas_lote_embarque() returns trigger language plpgsql security definer set search_path = public as $$
declare msg text;
begin
  if exists (select 1 from exportacion_lotes el join lotes a on a.id = el.lote_id join lotes b on b.id = new.lote_id
              where el.exportacion_id = new.exportacion_id and el.lote_id <> new.lote_id and a.producto_id <> b.producto_id) then
    raise exception 'El embarque lleva otro producto. Solo se admite un producto por embarque.'; end if;
  msg := contrato_excedido((select contrato_id from exportaciones where id = new.exportacion_id), new.exportacion_id, new.lote_id, new.cantidad);
  if msg is not null then raise exception '%', msg; end if;
  return new;
end $$;
drop trigger if exists reglas_lote on public.exportacion_lotes;
create trigger reglas_lote before insert or update on public.exportacion_lotes for each row execute function public.reglas_lote_embarque();

create or replace function public.reglas_despacho() returns trigger language plpgsql security definer set search_path = public as $$
declare msg text; r record; k record; falta text[] := '{}';
begin
  if new.estado = 'ANULADO' then return new; end if;
  if new.contrato_id is distinct from old.contrato_id and new.contrato_id is not null then
    msg := contrato_excedido(new.contrato_id, new.id, null, 0);
    if msg is not null then raise exception '%', msg; end if;
  end if;
  if old.estado in ('EN_TRANSITO','ENTREGADO') and (
       (old.contenedor is not null and new.contenedor is distinct from old.contenedor) or
       (old.sello is not null and new.sello is distinct from old.sello) or
       (old.sacos is not null and new.sacos is distinct from old.sacos) or
       (old.booking is not null and new.booking is distinct from old.booking)) then
    raise exception 'El embarque ya salió: contenedor, sello, sacos y booking no se pueden cambiar.'; end if;
  if new.estado = 'EN_TRANSITO' and old.estado <> 'EN_TRANSITO' then
    if new.cliente_id is null then falta := falta || 'cliente'::text; end if;
    if nullif(trim(new.destino),'') is null then falta := falta || 'destino'::text; end if;
    if coalesce(new.ingreso_usd,0) <= 0 then falta := falta || 'valor de venta'::text; end if;
    if nullif(trim(new.contenedor),'') is null then falta := falta || 'contenedor'::text; end if;
    if nullif(trim(new.sello),'') is null then falta := falta || 'sello'::text; end if;
    for k in select * from (values ('factura_comercial','factura comercial'),('dae','DAE'),('fitosanitario','certificado fitosanitario'),('peso_calidad','certificado de peso y calidad')) v(c,t) loop
      if coalesce(new.documentos->>k.c,'') <> 'true' or nullif(trim(new.documentos_datos->>k.c),'') is null then
        falta := falta || (k.t || ' (marcado y con número)'); end if;
    end loop;
    if cardinality(falta) > 0 then raise exception 'No se puede despachar. Falta: %.', array_to_string(falta, ', '); end if;
    for r in select l.id, l.codigo, l.estado from exportacion_lotes el join lotes l on l.id = el.lote_id where el.exportacion_id = new.id loop
      if r.estado <> 'APTO' then raise exception 'El lote % no tiene análisis de calidad «Apto».', r.codigo; end if;
      if exists (select 1 from labores_lote lb where lb.lote_id = r.id and lb.tipo = 'FUMIGACION' and coalesce(lb.dias_carencia,0) > 0
                  and ((lb.fecha + make_interval(days => lb.dias_carencia)) at time zone 'America/Guayaquil')::date > (now() at time zone 'America/Guayaquil')::date) then
        raise exception 'El lote % sigue en espera por fumigación.', r.codigo; end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists reglas_despacho on public.exportaciones;
create trigger reglas_despacho before update on public.exportaciones for each row execute function public.reglas_despacho();

-- La compra guarda humedad, impurezas y fecha de cosecha en el lote
do $mig$
declare d text := pg_get_functiondef((select oid from pg_proc where proname = 'guardar_factura_completa' and pronamespace = 'public'::regnamespace));
  a text := $a$'precio_unitario', v_total / v_qq)$a$; b text := E'n := n + 1;\n';
begin
  if position('humedad_medida' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'guardar_factura_completa cambió'; end if;
  d := replace(d, a, $x$'precio_unitario', v_total / v_qq, 'humedad_pct', (j->>'humedad_medida')::numeric, 'impurezas_pct', (j->>'impurezas')::numeric)$x$);
  d := replace(d, b, b || $x$    update lotes set cosecha_desde = (j->>'cosecha')::date, cosecha_hasta = (j->>'cosecha')::date
      where documento_id = v_doc and j->>'cosecha' is not null and split_part(codigo, '-' || (v_res->>'numero') || '-', 2) like n || '-%';
$x$);
  execute d;
end $mig$;

revoke execute on function public.validar_tercero(), public.reglas_lote_embarque(), public.reglas_despacho(), public.contrato_excedido(uuid,uuid,uuid,numeric) from public, anon, authenticated;
