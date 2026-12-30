-- Directorio: nuevo estado "En entrega" (empresa que todavía está en
-- implementación / entrega, antes de empezar a usar LexBrain).
alter table public.empresa_fichas
  drop constraint if exists empresa_fichas_estado_uso_check;
alter table public.empresa_fichas
  add constraint empresa_fichas_estado_uso_check
  check (estado_uso in ('sin_definir','en_entrega','muy_bien','activo','con_problemas','no_usa','inactivo'));
