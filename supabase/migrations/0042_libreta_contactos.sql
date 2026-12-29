-- =============================================================
-- Systems PEX — Libreta de contactos (módulo interno)
--
-- Por cada empresa (proyecto): varios números de contacto (empresa,
-- empresario, gestión, asistente, otro) y una ficha con el estado de uso de
-- LexBrain y la marca de "caso de éxito".
--
--   * Cualquier usuario activo del equipo puede ver y editar.
--   * No se expone a usuarios anónimos (no aparece en la consulta
--     pública ni en el enlace de avance).
--
-- ADITIVO: dos tablas nuevas; no modifica tablas ni datos existentes.
-- =============================================================

create table if not exists public.empresa_fichas (
  proyecto_id            uuid primary key references public.proyectos(id) on delete cascade,
  estado_uso             text not null default 'sin_definir'
                           check (estado_uso in ('sin_definir','muy_bien','activo','con_problemas','no_usa','inactivo')),
  caso_exito             boolean not null default false,
  nota                   text,
  actualizado_por        uuid references public.profiles(id) on delete set null,
  actualizado_por_nombre text,
  actualizado_en         timestamptz not null default now()
);

create table if not exists public.empresa_contactos (
  id                uuid primary key default gen_random_uuid(),
  proyecto_id       uuid not null references public.proyectos(id) on delete cascade,
  tipo              text not null default 'empresa'
                      check (tipo in ('empresa','empresario','gestion','asistente','otro')),
  nombre            text,
  telefono          text not null check (length(btrim(telefono)) between 5 and 40),
  nota              text,
  creado_por        uuid references public.profiles(id) on delete set null,
  creado_por_nombre text,
  created_at        timestamptz not null default now()
);

create index if not exists empresa_contactos_proyecto_idx
  on public.empresa_contactos (proyecto_id);

-- ---------- Sellos de autor ----------
create or replace function public.fn_ficha_sellar()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  new.actualizado_por := auth.uid();
  new.actualizado_en := now();
  select nombre into new.actualizado_por_nombre
    from public.profiles where id = auth.uid();
  return new;
end $$;

drop trigger if exists trg_ficha_sellar on public.empresa_fichas;
create trigger trg_ficha_sellar
  before insert or update on public.empresa_fichas
  for each row execute function public.fn_ficha_sellar();

create or replace function public.fn_contacto_sellar()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  new.telefono := btrim(new.telefono);
  if tg_op = 'INSERT' then
    new.creado_por := auth.uid();
    select nombre into new.creado_por_nombre
      from public.profiles where id = auth.uid();
  else
    new.proyecto_id := old.proyecto_id;
    new.creado_por := old.creado_por;
    new.creado_por_nombre := old.creado_por_nombre;
  end if;
  return new;
end $$;

drop trigger if exists trg_contacto_sellar on public.empresa_contactos;
create trigger trg_contacto_sellar
  before insert or update on public.empresa_contactos
  for each row execute function public.fn_contacto_sellar();

-- ---------- Auditoría (mismo registro de actividad de la app) ----------
create or replace function public.fn_auditar_libreta()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_uid uuid := auth.uid();
  v_nombre text;
  v_accion text;
begin
  v_accion := case tg_op when 'INSERT' then 'creado'
                         when 'UPDATE' then 'editado'
                         when 'DELETE' then 'eliminado' end;
  select nombre into v_nombre from public.profiles where id = v_uid;

  if tg_table_name = 'empresa_contactos' then
    if tg_op = 'DELETE' then
      insert into public.auditoria(user_id, user_nombre, accion, entidad, entidad_id, proyecto_id, detalle)
      values (v_uid, coalesce(v_nombre, 'Sistema'), v_accion, 'contacto', old.id, old.proyecto_id,
              coalesce(nullif(btrim(old.nombre), ''), old.tipo) || ' · ' || old.telefono);
      return old;
    end if;
    insert into public.auditoria(user_id, user_nombre, accion, entidad, entidad_id, proyecto_id, detalle)
    values (v_uid, coalesce(v_nombre, 'Sistema'), v_accion, 'contacto', new.id, new.proyecto_id,
            coalesce(nullif(btrim(new.nombre), ''), new.tipo) || ' · ' || new.telefono);
    return new;
  end if;

  if tg_op = 'UPDATE'
     and new.estado_uso is not distinct from old.estado_uso
     and new.caso_exito is not distinct from old.caso_exito then
    return new;
  end if;
  insert into public.auditoria(user_id, user_nombre, accion, entidad, entidad_id, proyecto_id, detalle)
  values (v_uid, coalesce(v_nombre, 'Sistema'), 'editado', 'estado de empresa', new.proyecto_id, new.proyecto_id,
          'uso: ' || replace(new.estado_uso, '_', ' ') ||
          case when new.caso_exito then ' · caso de éxito' else '' end);
  return new;
end $$;

drop trigger if exists trg_auditar_contactos on public.empresa_contactos;
create trigger trg_auditar_contactos
  after insert or update or delete on public.empresa_contactos
  for each row execute function public.fn_auditar_libreta();

drop trigger if exists trg_auditar_fichas on public.empresa_fichas;
create trigger trg_auditar_fichas
  after insert or update on public.empresa_fichas
  for each row execute function public.fn_auditar_libreta();

-- ---------- Permisos (RLS): cualquier usuario activo ----------
alter table public.empresa_fichas enable row level security;
alter table public.empresa_contactos enable row level security;

drop policy if exists fichas_todo on public.empresa_fichas;
create policy fichas_todo on public.empresa_fichas for all to authenticated
  using (public.es_usuario_activo()) with check (public.es_usuario_activo());

drop policy if exists contactos_todo on public.empresa_contactos;
create policy contactos_todo on public.empresa_contactos for all to authenticated
  using (public.es_usuario_activo()) with check (public.es_usuario_activo());

revoke all on public.empresa_fichas from anon;
revoke all on public.empresa_contactos from anon;
grant select, insert, update, delete on public.empresa_fichas to authenticated;
grant select, insert, update, delete on public.empresa_contactos to authenticated;
