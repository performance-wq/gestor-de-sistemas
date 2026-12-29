-- =============================================================
-- Systems PEX — Servicios adicionales (módulo interno)
--
-- Registro mensual de paquetes de cambios / implementaciones vendidos
-- aparte (p. ej. 5 cambios = $50, 10 cambios = $80) y de cada cambio
-- gestionado dentro del paquete.
--
--   * El paquete pertenece al MES de su fecha de incorporación.
--   * Vence al cierre de ese mes y NO es acumulable: los cambios solo
--     pueden tener fecha dentro del mes del paquete.
--   * No se pueden registrar más cambios que los comprados.
--   * Cualquier usuario activo del equipo puede registrar y actualizar.
--   * Solo quien lo registró o un administrador puede eliminar.
--
-- ADITIVO: dos tablas nuevas; no modifica tablas ni datos existentes.
-- =============================================================

create table if not exists public.servicios_adicionales (
  id                  uuid primary key default gen_random_uuid(),
  proyecto_id         uuid references public.proyectos(id) on delete set null,
  proyecto_nombre     text not null,
  mes                 date not null,
  cantidad            integer not null check (cantidad > 0 and cantidad <= 500),
  monto               numeric(10,2) not null check (monto >= 0),
  fecha_incorporacion date not null default current_date,
  notas               text,
  creado_por          uuid references public.profiles(id) on delete set null,
  creado_por_nombre   text,
  created_at          timestamptz not null default now()
);

create table if not exists public.servicio_cambios (
  id                uuid primary key default gen_random_uuid(),
  servicio_id       uuid not null references public.servicios_adicionales(id) on delete cascade,
  descripcion       text not null check (length(btrim(descripcion)) > 0),
  estado            text not null default 'pendiente'
                      check (estado in ('pendiente','en_gestion','hecho')),
  fecha_solicitud   date not null default current_date,
  fecha_completado  date,
  creado_por        uuid references public.profiles(id) on delete set null,
  creado_por_nombre text,
  created_at        timestamptz not null default now()
);

create index if not exists servicios_adicionales_mes_idx
  on public.servicios_adicionales (mes desc);
create index if not exists servicios_adicionales_proyecto_idx
  on public.servicios_adicionales (proyecto_id);
create index if not exists servicio_cambios_servicio_idx
  on public.servicio_cambios (servicio_id);

-- ---------- Sellos: mes, autor ----------
create or replace function public.fn_servicio_sellar()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  new.mes := date_trunc('month', new.fecha_incorporacion)::date;
  if tg_op = 'INSERT' then
    new.creado_por := auth.uid();
    select nombre into new.creado_por_nombre
      from public.profiles where id = auth.uid();
  else
    new.creado_por := old.creado_por;
    new.creado_por_nombre := old.creado_por_nombre;
    if new.cantidad < (select count(*) from public.servicio_cambios c
                        where c.servicio_id = new.id) then
      raise exception 'El paquete ya tiene más cambios registrados que esa cantidad.';
    end if;
    if exists (select 1 from public.servicio_cambios c
                where c.servicio_id = new.id
                  and date_trunc('month', c.fecha_solicitud)::date <> new.mes) then
      raise exception 'El paquete ya tiene cambios registrados en su mes; no se puede mover a otro mes.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_servicio_sellar on public.servicios_adicionales;
create trigger trg_servicio_sellar
  before insert or update on public.servicios_adicionales
  for each row execute function public.fn_servicio_sellar();

-- ---------- Reglas del cambio: cupo y vigencia mensual ----------
create or replace function public.fn_cambio_validar()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_mes date;
  v_cantidad integer;
  v_usados integer;
begin
  select s.mes, s.cantidad into v_mes, v_cantidad
    from public.servicios_adicionales s
   where s.id = new.servicio_id
     for update;
  if not found then
    raise exception 'El paquete no existe.';
  end if;

  if date_trunc('month', new.fecha_solicitud)::date <> v_mes then
    raise exception 'El paquete vence al cierre de su mes: la fecha del cambio debe estar dentro de ese mes.';
  end if;

  if tg_op = 'INSERT' then
    select count(*) into v_usados
      from public.servicio_cambios c where c.servicio_id = new.servicio_id;
    if v_usados >= v_cantidad then
      raise exception 'El paquete ya usó todos sus cambios.';
    end if;
    new.creado_por := auth.uid();
    select nombre into new.creado_por_nombre
      from public.profiles where id = auth.uid();
  else
    new.servicio_id := old.servicio_id;
    new.creado_por := old.creado_por;
    new.creado_por_nombre := old.creado_por_nombre;
  end if;

  if new.estado = 'hecho' then
    new.fecha_completado := coalesce(new.fecha_completado, current_date);
  else
    new.fecha_completado := null;
  end if;
  return new;
end $$;

drop trigger if exists trg_cambio_validar on public.servicio_cambios;
create trigger trg_cambio_validar
  before insert or update on public.servicio_cambios
  for each row execute function public.fn_cambio_validar();

-- ---------- Auditoría (mismo registro de actividad de la app) ----------
create or replace function public.fn_auditar_servicios()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_uid uuid := auth.uid();
  v_nombre text;
  v_accion text;
  v_entidad text;
  v_proyecto_id uuid;
  v_detalle text;
begin
  v_accion := case tg_op when 'INSERT' then 'creado'
                         when 'UPDATE' then 'editado'
                         when 'DELETE' then 'eliminado' end;
  select nombre into v_nombre from public.profiles where id = v_uid;

  if tg_table_name = 'servicios_adicionales' then
    v_entidad := 'servicio adicional';
    if tg_op = 'DELETE' then
      v_proyecto_id := old.proyecto_id;
      v_detalle := old.proyecto_nombre || ' · ' || old.cantidad || ' cambios · $' || old.monto;
      insert into public.auditoria(user_id, user_nombre, accion, entidad, entidad_id, proyecto_id, detalle)
      values (v_uid, coalesce(v_nombre, 'Sistema'), v_accion, v_entidad, old.id, v_proyecto_id, v_detalle);
      return old;
    end if;
    v_proyecto_id := new.proyecto_id;
    v_detalle := new.proyecto_nombre || ' · ' || new.cantidad || ' cambios · $' || new.monto;
    insert into public.auditoria(user_id, user_nombre, accion, entidad, entidad_id, proyecto_id, detalle)
    values (v_uid, coalesce(v_nombre, 'Sistema'), v_accion, v_entidad, new.id, v_proyecto_id, v_detalle);
    return new;
  end if;

  v_entidad := 'cambio adicional';
  if tg_op = 'DELETE' then
    select s.proyecto_id into v_proyecto_id
      from public.servicios_adicionales s where s.id = old.servicio_id;
    insert into public.auditoria(user_id, user_nombre, accion, entidad, entidad_id, proyecto_id, detalle)
    values (v_uid, coalesce(v_nombre, 'Sistema'), v_accion, v_entidad, old.id, v_proyecto_id, old.descripcion);
    return old;
  end if;
  select s.proyecto_id into v_proyecto_id
    from public.servicios_adicionales s where s.id = new.servicio_id;
  v_detalle := new.descripcion;
  if tg_op = 'UPDATE' and new.estado is distinct from old.estado then
    v_detalle := new.descripcion || ' · ' ||
      case new.estado when 'hecho' then 'hecho'
                      when 'en_gestion' then 'en gestión'
                      else 'pendiente' end;
  end if;
  insert into public.auditoria(user_id, user_nombre, accion, entidad, entidad_id, proyecto_id, detalle)
  values (v_uid, coalesce(v_nombre, 'Sistema'), v_accion, v_entidad, new.id, v_proyecto_id, v_detalle);
  return new;
end $$;

drop trigger if exists trg_auditar_servicios on public.servicios_adicionales;
create trigger trg_auditar_servicios
  after insert or update or delete on public.servicios_adicionales
  for each row execute function public.fn_auditar_servicios();

drop trigger if exists trg_auditar_cambios on public.servicio_cambios;
create trigger trg_auditar_cambios
  after insert or update or delete on public.servicio_cambios
  for each row execute function public.fn_auditar_servicios();

-- ---------- Permisos (RLS) ----------
create or replace function public.es_usuario_activo()
returns boolean language sql security definer set search_path=public stable as $$
  select exists (select 1 from public.profiles where id = auth.uid() and activo);
$$;
grant execute on function public.es_usuario_activo() to authenticated;

alter table public.servicios_adicionales enable row level security;
alter table public.servicio_cambios enable row level security;

drop policy if exists servicios_select on public.servicios_adicionales;
create policy servicios_select on public.servicios_adicionales for select to authenticated
  using (public.es_usuario_activo());
drop policy if exists servicios_insert on public.servicios_adicionales;
create policy servicios_insert on public.servicios_adicionales for insert to authenticated
  with check (public.es_usuario_activo());
drop policy if exists servicios_update on public.servicios_adicionales;
create policy servicios_update on public.servicios_adicionales for update to authenticated
  using (public.es_usuario_activo()) with check (public.es_usuario_activo());
drop policy if exists servicios_delete on public.servicios_adicionales;
create policy servicios_delete on public.servicios_adicionales for delete to authenticated
  using (public.es_usuario_activo() and (creado_por = auth.uid() or public.is_admin()));

drop policy if exists cambios_select on public.servicio_cambios;
create policy cambios_select on public.servicio_cambios for select to authenticated
  using (public.es_usuario_activo());
drop policy if exists cambios_insert on public.servicio_cambios;
create policy cambios_insert on public.servicio_cambios for insert to authenticated
  with check (public.es_usuario_activo());
drop policy if exists cambios_update on public.servicio_cambios;
create policy cambios_update on public.servicio_cambios for update to authenticated
  using (public.es_usuario_activo()) with check (public.es_usuario_activo());
drop policy if exists cambios_delete on public.servicio_cambios;
create policy cambios_delete on public.servicio_cambios for delete to authenticated
  using (public.es_usuario_activo() and (creado_por = auth.uid() or public.is_admin()));

revoke all on public.servicios_adicionales from anon;
revoke all on public.servicio_cambios from anon;
grant select, insert, update, delete on public.servicios_adicionales to authenticated;
grant select, insert, update, delete on public.servicio_cambios to authenticated;
