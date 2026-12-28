-- EUDR: expediente de finca, conformidad, bloqueo de embarques a la UE y copia congelada del origen.

alter table terceros_socios add column if not exists codigo_guia text,
  add column if not exists revision_por uuid, add column if not exists revision_imagen date;
create or replace view agricultores with (security_invoker = true) as
  select id, centro_id, razon_social as nombre, identificacion as cedula, codigo_trazabilidad_finca as codigo_finca, hectareas, telefono, gps,
    activo, created_at as creado_en, es_productor, estado_finca, certificaciones, poligono, revision_deforestacion, revision_nota, revision_fecha,
    saldo_anticipos, recinto, zona, fecha_ingreso_programa, foto, codigo_guia, revision_por, revision_imagen
  from terceros_socios where es_productor and centro_id = mi_centro();

alter table exportaciones add column if not exists mercado_ue boolean not null default true,
  add column if not exists dds_referencia text, add column if not exists dds_verificacion text,
  add column if not exists partes jsonb not null default '{}';
alter table lotes add column if not exists cosecha_desde date, add column if not exists cosecha_hasta date;

create table if not exists finca_documentos (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null default mi_empresa() references empresas(id),
  tercero_id uuid not null references terceros_socios(id),
  tipo text not null check (tipo in ('tenencia','declaracion_legalidad','consentimiento','deforestacion','certificado','otro')),
  archivo text not null, numero text, vence date,
  anulado boolean not null default false,
  creado_por uuid not null default auth.uid(), creado_en timestamptz not null default now());
create index if not exists finca_documentos_tercero on finca_documentos(tercero_id);
alter table finca_documentos enable row level security;

create or replace function puede_finca(p uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from terceros_socios t join agencias_bodegas b on b.id = t.centro_id
    where t.id = p and b.empresa_id = mi_empresa() and (es_admin() or t.centro_id = mi_centro()))
    and not coalesce(es_comprador(), false) and not coalesce(es_tecnico(), false) $$;
revoke all on function puede_finca(uuid) from public, anon;
grant execute on function puede_finca(uuid) to authenticated;

create policy ver on finca_documentos for select to authenticated using (empresa_id = mi_empresa() and puede_finca(tercero_id));
create policy crear on finca_documentos for insert to authenticated with check (empresa_id = mi_empresa() and puede_finca(tercero_id)
  and mi_rol() in ('superadmin','admin','operador') and creado_por = auth.uid() and not anulado and split_part(archivo, '/', 1) = mi_empresa()::text);
create policy anular on finca_documentos for update to authenticated using (empresa_id = mi_empresa() and es_admin()) with check (empresa_id = mi_empresa());
-- la norma pide conservar 5 años: no se borran documentos, solo se anulan
revoke delete, update on finca_documentos from authenticated, anon;
grant update (anulado) on finca_documentos to authenticated;
create trigger aaa_solo_consulta before insert or update or delete on finca_documentos for each statement execute function bloquear_sin_licencia();
create trigger auditoria after insert or update or delete on finca_documentos for each row execute function registrar_auditoria();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expedientes', 'expedientes', false, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
-- la ruta es empresa/agricultor/archivo; CASE evita convertir rutas de otros depósitos
create or replace function puede_expediente(ruta text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select case when split_part(ruta, '/', 1) = mi_empresa()::text and split_part(ruta, '/', 2) ~ '^[0-9a-f-]{36}$'
    then puede_finca(split_part(ruta, '/', 2)::uuid) else false end $$;
revoke all on function puede_expediente(text) from public, anon;
grant execute on function puede_expediente(text) to authenticated;
create policy expedientes_ver on storage.objects for select to authenticated
  using (bucket_id = 'expedientes' and public.puede_expediente(name));
create policy expedientes_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'expedientes' and public.puede_expediente(name) and public.mi_rol() in ('superadmin','admin','operador'));

create or replace function proteger_revision_finca() returns trigger language plpgsql set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    new.revision_deforestacion := 'pendiente'; new.revision_nota := null; new.revision_fecha := null; new.revision_por := null; new.revision_imagen := null;
    return new;
  end if;
  if new.poligono is distinct from old.poligono or new.gps is distinct from old.gps then
    new.revision_deforestacion := 'pendiente'; new.revision_nota := null; new.revision_fecha := null; new.revision_por := null; new.revision_imagen := null;
  elsif new.revision_deforestacion is distinct from old.revision_deforestacion or new.revision_nota is distinct from old.revision_nota
     or new.revision_imagen is distinct from old.revision_imagen or new.revision_fecha is distinct from old.revision_fecha then
    if auth.uid() is not null and not coalesce(public.es_admin(), false) then
      raise exception 'Solo un administrador puede registrar la revision de deforestacion.';
    end if;
    new.revision_fecha := now(); new.revision_por := auth.uid();
  else
    new.revision_fecha := old.revision_fecha; new.revision_por := old.revision_por;
  end if;
  return new;
end $$;

-- máximo de decimales entre los números de un texto de coordenadas
create or replace function eudr_decimales(t text) returns int language sql immutable set search_path to 'public' as $$
  select coalesce(max(length(m[1])), 0) from regexp_matches(coalesce(t, ''), '\.(\d+)', 'g') m $$;

create or replace function eudr_faltas(p uuid) returns text[] language plpgsql stable security definer set search_path to 'public' as $$
declare t terceros_socios; f text[] := '{}'; d record;
begin
  select * into t from terceros_socios where id = p;
  if t.id is null then return array['lote sin agricultor de origen']; end if;
  if nullif(trim(t.identificacion), '') is null then f := f || 'cédula'::text; end if;
  if coalesce(t.hectareas, 0) <= 0 then f := f || 'hectáreas'::text; end if;
  if t.poligono is not null and jsonb_typeof(t.poligono) = 'array' and jsonb_array_length(t.poligono) >= 3 then
    if eudr_decimales(t.poligono::text) < 5 then f := f || 'coordenadas del polígono con 6 decimales'::text; end if;
  elsif nullif(trim(t.gps), '') is null then f := f || 'ubicación'::text;
  else
    if coalesce(t.hectareas, 0) > 4 then f := f || 'polígono (más de 4 ha)'::text; end if;
    if eudr_decimales(t.gps) < 6 then f := f || 'punto GPS con 6 decimales'::text; end if;
  end if;
  if t.revision_deforestacion = 'con_riesgo' then f := f || 'resolver riesgo de deforestación'::text;
  elsif t.revision_deforestacion <> 'sin_deforestacion' then f := f || 'revisión de deforestación'::text;
  else
    if t.revision_fecha is null or t.revision_fecha < now() - interval '1 year' then f := f || 'revisión vencida (más de 1 año)'::text; end if;
    if nullif(trim(t.revision_nota), '') is null then f := f || 'mapa o fuente de la revisión'::text; end if;
  end if;
  for d in select * from (values ('deforestacion','evidencia de la revisión'), ('tenencia','documento de tenencia de la tierra'),
                 ('declaracion_legalidad','declaración de legalidad'), ('consentimiento','consentimiento de datos')) v(tipo, texto) loop
    if not exists (select 1 from finca_documentos x where x.tercero_id = p and x.tipo = d.tipo and not x.anulado and (x.vence is null or x.vence >= current_date)) then
      f := f || d.texto; end if;
  end loop;
  return f;
end $$;
revoke all on function eudr_faltas(uuid) from public, anon, authenticated;

-- el EUDR alcanza cacao y café; pimienta y maracuyá no
create or replace function eudr_lote_faltas(p uuid) returns text[] language sql stable security definer set search_path to 'public' as $$
  select case when pr.nombre ~* '(cacao|caf[eé])' then eudr_faltas(l.tercero_id) else '{}'::text[] end
  from lotes l join productos pr on pr.id = l.producto_id where l.id = p $$;
revoke all on function eudr_lote_faltas(uuid) from public, anon, authenticated;

create or replace function eudr_fincas() returns table (id uuid, faltas text[], nombre text, cedula text, codigo_finca text, centro_id uuid,
    hectareas numeric, gps text, poligono jsonb, estado_finca text, certificaciones text[], revision_deforestacion text, revision_nota text)
language sql stable security definer set search_path to 'public' as $$
  select t.id, eudr_faltas(t.id), t.razon_social::text, t.identificacion::text, t.codigo_trazabilidad_finca::text, t.centro_id,
    t.hectareas, t.gps, t.poligono, t.estado_finca, t.certificaciones::text[], t.revision_deforestacion, t.revision_nota
  from terceros_socios t join agencias_bodegas b on b.id = t.centro_id
  where t.es_productor and b.empresa_id = mi_empresa() and (es_admin() or t.centro_id = mi_centro()) and not coalesce(es_comprador(), false) $$;
revoke all on function eudr_fincas() from public, anon;
grant execute on function eudr_fincas() to authenticated;

create or replace function eudr_lotes() returns table (lote_id uuid, faltas text[])
language sql stable security definer set search_path to 'public' as $$
  select l.id, eudr_lote_faltas(l.id) from lotes l
  where l.empresa_id = mi_empresa() and l.estado <> 'ANULADO' and mi_rol() in ('superadmin','admin','operador')
    and (es_admin() or l.bodega_id = coalesce(mi_bodega(), l.bodega_id)) and not coalesce(es_comprador(), false) and not coalesce(es_tecnico(), false) $$;
revoke all on function eudr_lotes() from public, anon;
grant execute on function eudr_lotes() to authenticated;

create or replace function fijar_cosecha(p_lote uuid, p_desde date, p_hasta date) returns void language plpgsql security definer set search_path to 'public' as $$
begin
  if not coalesce(es_admin(), false) then raise exception 'Solo un administrador puede fijar la fecha de cosecha.'; end if;
  if p_desde is null or p_hasta is null or p_desde > p_hasta or p_hasta > current_date then raise exception 'Revise las fechas de cosecha.'; end if;
  if exists (select 1 from lotes l join exportacion_lotes el on el.lote_id = l.id join exportaciones e on e.id = el.exportacion_id
      where l.id = p_lote and e.estado in ('EN_TRANSITO','ENTREGADO')) then raise exception 'El lote ya fue despachado.'; end if;
  update lotes set cosecha_desde = p_desde, cosecha_hasta = p_hasta where id = p_lote and empresa_id = mi_empresa();
  if not found then raise exception 'Lote no valido.'; end if;
end $$;
revoke all on function fijar_cosecha(uuid, date, date) from public, anon;
grant execute on function fijar_cosecha(uuid, date, date) to authenticated;

create or replace function eudr_exigir_lote() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare f text[]; v_cod text;
begin
  if not exists (select 1 from exportaciones where id = new.exportacion_id and mercado_ue) then return new; end if;
  f := eudr_lote_faltas(new.lote_id);
  if cardinality(f) > 0 then
    select codigo into v_cod from lotes where id = new.lote_id;
    raise exception 'El lote % no puede ir a la Unión Europea. Falta: %.', v_cod, array_to_string(f, ', ');
  end if;
  return new;
end $$;
create trigger eudr_lote before insert or update on exportacion_lotes for each row execute function eudr_exigir_lote();

create or replace function eudr_exigir_embarque() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare r record; f text[];
begin
  if new.mercado_ue is distinct from old.mercado_ue and old.estado not in ('PREPARACION','EN_ADUANA') then
    raise exception 'El destino no se puede cambiar después del despacho.'; end if;
  if not new.mercado_ue or new.estado = 'ANULADO' then return new; end if;
  if (new.estado is distinct from old.estado and new.estado in ('EN_ADUANA','EN_TRANSITO')) or not old.mercado_ue then
    for r in select el.lote_id, l.codigo, l.cosecha_desde, l.cosecha_hasta, pr.nombre from exportacion_lotes el join lotes l on l.id = el.lote_id
        join productos pr on pr.id = l.producto_id where el.exportacion_id = new.id loop
      f := eudr_lote_faltas(r.lote_id);
      if cardinality(f) > 0 then raise exception 'El lote % no puede ir a la Unión Europea. Falta: %.', r.codigo, array_to_string(f, ', '); end if;
      if new.estado = 'EN_TRANSITO' and r.nombre ~* '(cacao|caf[eé])' and (r.cosecha_desde is null or r.cosecha_hasta is null) then
        raise exception 'Falta la fecha de cosecha del lote %.', r.codigo; end if;
    end loop;
  end if;
  if new.estado = 'EN_TRANSITO' and old.estado <> 'EN_TRANSITO' then
    if new.cliente_id is null then raise exception 'Elija el cliente comprador antes de despachar a la Unión Europea.'; end if;
    if nullif(trim(new.partes->>'importador_direccion'), '') is null or nullif(trim(new.partes->>'importador_correo'), '') is null then
      raise exception 'Faltan la dirección y el correo del importador.'; end if;
    if nullif(trim(new.partes->>'exportador_direccion'), '') is null then raise exception 'Falta la dirección del exportador.'; end if;
  end if;
  return new;
end $$;
create trigger eudr_embarque before update on exportaciones for each row execute function eudr_exigir_embarque();

create table if not exists exportacion_origen (
  exportacion_id uuid primary key references exportaciones(id),
  empresa_id uuid not null references empresas(id),
  datos jsonb not null, creado_por uuid, creado_en timestamptz not null default now());
alter table exportacion_origen enable row level security;
create policy ver on exportacion_origen for select to authenticated using (empresa_id = mi_empresa() and es_admin());
revoke insert, update, delete on exportacion_origen from authenticated, anon;

create or replace function eudr_construir(p uuid) returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'exportador', jsonb_build_object('nombre', m.nombre, 'ruc', m.ruc, 'correo', m.email, 'direccion', e.partes->>'exportador_direccion'),
    'importador', jsonb_build_object('nombre', c.razon_social, 'identificacion', c.identificacion, 'direccion', e.partes->>'importador_direccion',
      'correo', e.partes->>'importador_correo', 'eori', e.partes->>'importador_eori'),
    'embarque', jsonb_build_object('codigo', e.codigo, 'destino', e.destino, 'puerto', e.puerto, 'contenedor', e.contenedor, 'sello', e.sello,
      'fecha', e.fecha_embarque, 'mercado_ue', e.mercado_ue, 'pais_produccion', 'EC'),
    'lineas', coalesce((select jsonb_agg(jsonb_build_object(
        'lote', l.codigo, 'producto', pr.nombre,
        'codigo_sa', case when pr.nombre ~* 'cacao' then '1801' when pr.nombre ~* 'caf[eé]' then '0901' end,
        'especie', case when pr.nombre ~* 'cacao' then 'Theobroma cacao L.' when pr.nombre ~* 'caf[eé]' then 'Coffea spp.' end,
        'quintales', el.cantidad,
        'kg_netos', round(el.cantidad * coalesce((select k.kg_quintal from configuracion_centro k where k.centro_id = l.bodega_id), 45.36), 2),
        'cosecha_desde', l.cosecha_desde, 'cosecha_hasta', l.cosecha_hasta, 'compra', (l.creado_en at time zone 'America/Guayaquil')::date,
        'faltas', to_jsonb(eudr_lote_faltas(l.id)),
        'finca', case when t.id is null then null else jsonb_build_object('codigo', t.codigo_trazabilidad_finca, 'nombre', t.razon_social,
          'cedula', t.identificacion, 'hectareas', t.hectareas, 'gps', t.gps, 'poligono', t.poligono, 'codigo_guia', t.codigo_guia,
          'recinto', t.recinto, 'zona', t.zona,
          'revision', jsonb_build_object('estado', t.revision_deforestacion, 'fuente', t.revision_nota, 'fecha', t.revision_fecha, 'imagen', t.revision_imagen,
            'responsable', (select u.email from auth.users u where u.id = t.revision_por)),
          'documentos', coalesce((select jsonb_agg(jsonb_build_object('tipo', x.tipo, 'numero', x.numero, 'vence', x.vence, 'archivo', x.archivo) order by x.tipo)
            from finca_documentos x where x.tercero_id = t.id and not x.anulado), '[]')) end
      ) order by l.codigo)
      from exportacion_lotes el join lotes l on l.id = el.lote_id join productos pr on pr.id = l.producto_id
        left join terceros_socios t on t.id = l.tercero_id where el.exportacion_id = e.id), '[]'))
  from exportaciones e join empresas m on m.id = e.empresa_id left join terceros_socios c on c.id = e.cliente_id where e.id = p $$;
revoke all on function eudr_construir(uuid) from public, anon, authenticated;

create or replace function eudr_congelar() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if new.estado = 'EN_TRANSITO' and old.estado <> 'EN_TRANSITO' then
    insert into exportacion_origen (exportacion_id, empresa_id, datos, creado_por) values (new.id, new.empresa_id, eudr_construir(new.id), auth.uid())
    on conflict (exportacion_id) do nothing;
  end if;
  return null;
end $$;
create trigger eudr_congelar after update on exportaciones for each row execute function eudr_congelar();

create or replace function eudr_paquete(p uuid) returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare e exportaciones; o exportacion_origen; d jsonb;
begin
  select * into e from exportaciones where id = p and empresa_id = mi_empresa();
  if e.id is null or not coalesce(es_admin(), false) then raise exception 'Embarque no valido.'; end if;
  select * into o from exportacion_origen where exportacion_id = e.id;
  d := coalesce(o.datos, eudr_construir(e.id));
  return d || jsonb_build_object('congelado', o.creado_en, 'dds_referencia', e.dds_referencia, 'dds_verificacion', e.dds_verificacion);
end $$;
revoke all on function eudr_paquete(uuid) from public, anon;
grant execute on function eudr_paquete(uuid) to authenticated;
