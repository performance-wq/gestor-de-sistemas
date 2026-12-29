-- =============================================================
-- Systems PEX — Consulta pública de proyectos (mentor / equipo de tráfico)
--
-- Un único enlace (/consulta) donde se busca un proyecto por nombre del
-- negocio o del empresario y se ve en qué etapa del avance está.
--
--   * NO lista proyectos: sin búsqueda (mínimo 3 letras) no devuelve nada.
--   * Devuelve como máximo 5 coincidencias.
--   * Solo lectura y solo los datos de la tarjeta: nombre, cliente,
--     fecha de incorporación, estado y el checklist de avance. Sin IDs
--     internos, sin onboarding, sin contactos.
--   * Excluye proyectos archivados.
--
-- Reutiliza checklist_items (el mismo avance que ve el equipo): no hay
-- nada que mantener aparte.
-- =============================================================

-- Normaliza para comparar sin mayúsculas ni tildes.
create or replace function public.consulta_norm(t text)
returns text language sql immutable as $$
  select translate(
    lower(coalesce(t, '')),
    'áàäâãéèëêíìïîóòöôõúùüûñç',
    'aaaaaeeeeiiiiooooouuuunc'
  );
$$;

create or replace function public.consulta_buscar(p_q text)
returns json
language sql security definer set search_path=public stable as $$
  with q as (
    select public.consulta_norm(
             btrim(regexp_replace(coalesce(p_q, ''), '\s+', ' ', 'g'))
           ) as n
  ),
  m as (
    select p.id, p.nombre, p.cliente, p.estado, p.fecha_incorporacion,
           row_number() over (
             order by (public.consulta_norm(p.nombre) = q.n
                       or public.consulta_norm(p.cliente) = q.n) desc,
                      p.nombre
           ) as rn
    from public.proyectos p, q
    where length(q.n) >= 3
      and p.archivado_en is null
      -- position() en vez de LIKE: los comodines (% _) no tienen efecto.
      and (position(q.n in public.consulta_norm(p.nombre)) > 0
           or position(q.n in public.consulta_norm(p.cliente)) > 0)
  )
  select coalesce(json_agg(json_build_object(
    'proyecto',           m.nombre,
    'cliente',            m.cliente,
    'estado',             m.estado,
    'fechaIncorporacion', m.fecha_incorporacion,
    'items', coalesce((
      select json_agg(json_build_object(
        'orden',        c.orden,
        'titulo',       c.titulo,
        'completado',   c.completado,
        'completadoEn', c.completado_en,
        'esGrupo',      c.es_grupo,
        'grupo',        c.grupo
      ) order by c.orden)
      from public.checklist_items c
      where c.proyecto_id = m.id
    ), '[]'::json)
  ) order by m.rn), '[]'::json)
  from m
  where m.rn <= 5;
$$;

revoke all on function public.consulta_buscar(text) from public;
grant execute on function public.consulta_buscar(text) to anon, authenticated;
