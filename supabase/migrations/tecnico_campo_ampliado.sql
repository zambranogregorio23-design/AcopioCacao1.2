-- El técnico de campo edita datos del agricultor, lleva la trazabilidad de fincas y registra apoyos
create or replace function public.limitar_tecnico() returns trigger language plpgsql set search_path = public as $$
declare libres text[] := array['razon_social','telefono','direccion','hectareas','foto','recinto','zona','fecha_ingreso_programa',
  'estado_finca','certificaciones','codigo_guia','gps','poligono','revision_deforestacion','revision_nota','revision_fecha','updated_at'];
begin
  if not es_tecnico() then return new; end if;
  if tg_op = 'INSERT' then new.es_cliente := false; return new; end if;
  if (to_jsonb(new) - libres) is distinct from (to_jsonb(old) - libres) then
    raise exception 'El técnico de campo no puede cambiar ese dato. Pídalo en la oficina.';
  end if;
  return new;
end $$;

create or replace function public.puede_finca(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from terceros_socios t join agencias_bodegas b on b.id = t.centro_id
    where t.id = p and b.empresa_id = mi_empresa() and (es_admin() or t.centro_id = mi_centro()))
    and not coalesce(es_comprador(), false) $$;

alter policy crear on public.finca_documentos with check (empresa_id = mi_empresa() and puede_finca(tercero_id)
  and (mi_rol() in ('superadmin','admin','operador') or es_tecnico()) and creado_por = auth.uid() and not anulado
  and split_part(archivo, '/', 1) = mi_empresa()::text);

alter policy expedientes_subir on storage.objects with check (bucket_id = 'expedientes' and puede_expediente(name)
  and (mi_rol() in ('superadmin','admin','operador') or es_tecnico()));
alter policy evidencias_subir on storage.objects with check (bucket_id = 'evidencias' and (storage.foldername(name))[1] = mi_centro()::text
  and (mi_rol() in ('superadmin','admin','operador') or es_tecnico()));
alter policy tecnico_no_ve on storage.objects using (not es_tecnico() or bucket_id in ('expedientes','evidencias'));
alter policy tecnico_solo_foto on storage.objects with check (not es_tecnico() or bucket_id in ('fotos-agricultores','expedientes','evidencias'));

drop policy tecnico_no_ve on public.apoyos_productor;
alter policy crear on public.apoyos_productor with check (empresa_id = mi_empresa() and centro_id = mi_centro()
  and (mi_rol() in ('superadmin','admin','operador') or es_tecnico())
  and exists (select 1 from terceros_socios t where t.id = tercero_id and t.centro_id = mi_centro()));
alter policy evidencia_actualizar on public.apoyos_productor
  using (empresa_id = mi_empresa() and centro_id = mi_centro() and (mi_rol() in ('superadmin','admin','operador') or es_tecnico()) and (es_admin() or evidencia is null));
