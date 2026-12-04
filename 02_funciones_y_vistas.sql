-- =====================================================================
-- HabitaERP · Fase 0 · 02 Funciones, triggers y vistas (las reglas del negocio)
-- Ejecutar DESPUÉS de 01_esquema.sql.
-- =====================================================================

-- ---------- Parámetros y utilidades ----------
create or replace function public.param(p_clave text, p_fecha date default current_date)
returns numeric language sql stable as $$
  select valor from public.parametros
  where clave = p_clave and vigente_desde <= p_fecha
  order by vigente_desde desc limit 1
$$;

create or replace function public.fn_meses(p_inicio date, p_fin date)
returns integer language sql immutable as $$
  select greatest(1, ((extract(year from coalesce(p_fin, p_inicio)) - extract(year from p_inicio)) * 12
        + extract(month from coalesce(p_fin, p_inicio)) - extract(month from p_inicio) + 1)::int)
$$;

create or replace function public.fn_vigencia_id(p_cuarto text, p_periodo date)
returns bigint language sql stable as $$
  select id from public.vigencias
  where cuarto = p_cuarto and desde <= p_periodo and (hasta is null or hasta >= p_periodo)
  limit 1
$$;

-- Recargo: $ por semana de atraso a partir del día de gracia (regla del Excel: con 14 días de gracia, el día 15 ya cobra 1 semana)
create or replace function public.fn_recargo(p_periodo date, p_fecha date)
returns numeric language sql stable as $$
  select case
    when (p_fecha - p_periodo) >= public.param('dias_gracia', p_periodo)
    then public.param('recargo_semanal', p_periodo)
         * (floor(((p_fecha - p_periodo) - public.param('dias_gracia', p_periodo)) / 7) + 1)
    else 0 end
$$;

-- ---------- Roles ----------
create or replace function public.rol_actual()
returns text language sql stable security definer set search_path = public as $$
  select rol from public.perfiles where user_id = auth.uid() and activo
$$;
create or replace function public.es_propietario()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.rol_actual() = 'propietario', false)
$$;
create or replace function public.es_administrador()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(public.rol_actual() in ('propietario', 'administrador'), false)
$$;

-- ---------- Pronto Pago (hoja ProntoPago del Excel) ----------
-- Devuelve una fila por cuarto ocupado. meses = 12 símbolos: ✔ a tiempo · ✘ tarde · ? sin registro · … pendiente a tiempo · · futuro · — antes de llegar
create or replace function public.fn_pronto_pago(p_anio integer default null)
returns table (
  cuarto text, inquilino text, inicio date, cumple_antiguedad boolean, ventana_inicio date,
  meses text, a_tiempo integer, tarde integer, por_completar integer,
  estado text, perdio_en date, descuento numeric
)
language sql stable as $$
  with cfg as (
    select public.param('mes_descuento')::int as mes,
           public.param('dia_limite_pronto_pago')::int as lim,
           public.param('meses_antiguedad_pronto_pago')::int as ant,
           public.param('descuento_pronto_pago') as monto,
           (select primer_periodo from public.app_config where id = 1) as primer,
           date_trunc('month', current_date)::date as hoy_mes
  ),
  anio as (
    select coalesce(p_anio,
             extract(year from current_date)::int + case when extract(month from current_date) > cfg.mes then 1 else 0 end) as v
    from cfg
  ),
  base as (
    select e.cuarto, i.nombre, e.inicio, e.pronto_pago_previo,
           make_date((select v from anio) - 1, cfg.mes, 1) as v_ini,
           make_date((select v from anio), cfg.mes, 1) as v_desc
    from public.estancias e
    join public.inquilinos i on i.id = e.inquilino_id
    cross join cfg
    where e.fin is null
  ),
  celdas as (
    select b.cuarto, b.nombre, b.inicio, b.v_ini, b.v_desc, mm.mes,
      case
        when b.inicio is not null and (mm.mes + interval '1 month' - interval '1 day')::date < b.inicio then '—'
        when p.id is not null and p.fecha_pago is not null
             then case when (p.fecha_pago - mm.mes) <= cfg.lim - 1 then '✔' else '✘' end
        when p.id is not null
             then case when (current_date - mm.mes) >= cfg.lim then '✘' else '…' end
        when mm.mes < cfg.primer
             then case b.pronto_pago_previo when true then '✔' when false then '✘' else '?' end
        when mm.mes > cfg.hoy_mes then '·'
        else '?'
      end as s
    from base b
    cross join cfg
    cross join lateral (select (b.v_ini + make_interval(months => n))::date as mes from generate_series(0, 11) as n) as mm
    left join public.pagos p on p.cuarto = b.cuarto and p.periodo = mm.mes
  ),
  res as (
    select cuarto, nombre, inicio, v_ini, v_desc,
           string_agg(s, '' order by mes) as meses,
           (count(*) filter (where s = '✔'))::int as ok,
           (count(*) filter (where s = '✘'))::int as tarde,
           (count(*) filter (where s in ('?', '…', '·')))::int as pend,
           min(mes) filter (where s = '✘') as perdio
    from celdas
    group by cuarto, nombre, inicio, v_ini, v_desc
  ),
  x as (
    select r.*, (r.inicio is not null
                 and r.inicio <= (r.v_desc - make_interval(months => (select ant from cfg)))::date) as cumple
    from res r
  )
  select x.cuarto, x.nombre, x.inicio, x.cumple, x.v_ini, x.meses, x.ok, x.tarde, x.pend,
         case when not x.cumple then 'No aplica (antigüedad)'
              when x.tarde > 0 then 'Perdió'
              when x.ok = 12 then 'Elegible'
              else 'Incompleto' end,
         case when x.cumple and x.tarde > 0 then x.perdio end,
         case when x.cumple and x.tarde = 0 and x.ok = 12 then (select monto from cfg) else 0 end
  from x
  order by x.cuarto
$$;

-- Descuento que le toca a un cuarto en un mes (solo aplica en el mes del descuento; evalúa los 12 meses del año anterior)
create or replace function public.fn_descuento(p_cuarto text, p_periodo date)
returns numeric language plpgsql stable as $$
declare v numeric;
begin
  if extract(month from p_periodo)::int <> coalesce(public.param('mes_descuento')::int, 1) then
    return 0;
  end if;
  select f.descuento into v from public.fn_pronto_pago(extract(year from p_periodo)::int) f where f.cuarto = p_cuarto;
  return coalesce(v, 0);
end $$;

-- Cuartos con vigencia en un mes que todavía no tienen su cargo
create or replace function public.fn_cuartos_sin_cargo(p_mes date)
returns table (cuarto text, inquilino text, renta numeric)
language sql stable as $$
  select v.cuarto, i.nombre, v.total
  from public.vigencias v
  join public.estancias e on e.id = v.estancia_id
  join public.inquilinos i on i.id = e.inquilino_id
  where v.desde <= p_mes and (v.hasta is null or v.hasta >= p_mes)
    and p_mes >= (select primer_periodo from public.app_config where id = 1)
    and (e.inicio is null or (p_mes + interval '1 month' - interval '1 day')::date >= e.inicio)
    and not exists (select 1 from public.pagos p where p.cuarto = v.cuarto and p.periodo = p_mes)
  order by v.cuarto
$$;

-- ---------- Triggers de protección ----------
create or replace function public.trg_pagos_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.importando', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op = 'DELETE' then
    if old.cerrado then
      raise exception 'El pago % está cerrado y no se puede borrar. Reabre el mes primero.', old.id;
    end if;
    return old;
  end if;
  if tg_op = 'UPDATE' and old.cerrado and coalesce(current_setting('app.reabriendo', true), '') <> 'on' then
    raise exception 'El pago % está cerrado (historial fijo). Reabre el mes para modificarlo.', old.id;
  end if;
  if new.fecha_pago is not null and new.fecha_pago > current_date then
    raise exception 'La fecha de pago no puede ser futura.';
  end if;
  -- al registrar el pago se fijan recargo y descuento (como al "congelar" la fila en el Excel)
  if new.fecha_pago is not null and (tg_op = 'INSERT' or old.fecha_pago is null) then
    if not new.recargo_manual then
      new.recargo := public.fn_recargo(new.periodo, new.fecha_pago);
    end if;
    if new.descuento = 0 then
      new.descuento := public.fn_descuento(new.cuarto, new.periodo);
    end if;
  end if;
  if tg_op = 'UPDATE' then new.actualizado_en := now(); end if;
  return new;
end $$;

create trigger pagos_guard before insert or update or delete on public.pagos
  for each row execute function public.trg_pagos_guard();

create or replace function public.trg_vigencias_guard()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.importando', true), '') = 'on' then
    return coalesce(new, old);
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.hasta is not null then
    raise exception 'La vigencia % ya está cerrada y no se puede modificar. Agrega una vigencia nueva.', old.id;
  end if;
  return coalesce(new, old);
end $$;

create trigger vigencias_guard before update or delete on public.vigencias
  for each row execute function public.trg_vigencias_guard();

-- ---------- Bitácora (quién cambió qué) ----------
create or replace function public.trg_bitacora()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.importando', true), '') = 'on' then
    return null;
  end if;
  insert into public.bitacora (usuario, tabla, operacion, registro_id, antes, despues)
  values (
    auth.uid(), tg_table_name, tg_op,
    case when tg_op = 'DELETE' then coalesce(to_jsonb(old)->>'id', to_jsonb(old)->>'codigo')
         else coalesce(to_jsonb(new)->>'id', to_jsonb(new)->>'codigo') end,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end $$;

create trigger bitacora_pagos      after insert or update or delete on public.pagos      for each row execute function public.trg_bitacora();
create trigger bitacora_vigencias  after insert or update or delete on public.vigencias  for each row execute function public.trg_bitacora();
create trigger bitacora_gastos     after insert or update or delete on public.gastos     for each row execute function public.trg_bitacora();
create trigger bitacora_inquilinos after insert or update or delete on public.inquilinos for each row execute function public.trg_bitacora();
create trigger bitacora_estancias  after insert or update or delete on public.estancias  for each row execute function public.trg_bitacora();
create trigger bitacora_cuartos    after insert or update or delete on public.cuartos    for each row execute function public.trg_bitacora();

-- ---------- Operaciones (las llama la PWA) ----------
create or replace function public.generar_cargos(p_periodo date)
returns integer language plpgsql as $$
declare n integer;
begin
  if extract(day from p_periodo) <> 1 then
    raise exception 'El periodo debe ser el día 1 del mes.';
  end if;
  insert into public.pagos (cuarto, periodo, vigencia_id, inquilino_nombre, renta)
  select v.cuarto, p_periodo, v.id, i.nombre, v.total
  from public.vigencias v
  join public.estancias e on e.id = v.estancia_id
  join public.inquilinos i on i.id = e.inquilino_id
  where v.desde <= p_periodo and (v.hasta is null or v.hasta >= p_periodo)
  on conflict (cuarto, periodo) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public.registrar_pago(p_cuarto text, p_periodo date, p_fecha date, p_metodo text default 'Transferencia')
returns public.pagos language plpgsql as $$
declare r public.pagos;
begin
  update public.pagos set fecha_pago = p_fecha, metodo = p_metodo
  where cuarto = p_cuarto and periodo = p_periodo and fecha_pago is null
  returning * into r;
  if r.id is null then
    raise exception 'No hay un cargo pendiente para % en %.', p_cuarto, to_char(p_periodo, 'YYYY-MM');
  end if;
  return r;
end $$;

create or replace function public.cerrar_mes(p_periodo date)
returns void language plpgsql security definer set search_path = public as $$
declare cerrados int; pendientes int;
begin
  if not public.es_propietario() then raise exception 'Solo el propietario puede cerrar un mes.'; end if;
  if extract(day from p_periodo) <> 1 then raise exception 'El periodo debe ser el día 1 del mes.'; end if;
  update public.pagos set cerrado = true where periodo = p_periodo and fecha_pago is not null and not cerrado;
  select count(*) filter (where cerrado), count(*) filter (where fecha_pago is null)
    into cerrados, pendientes from public.pagos where periodo = p_periodo;
  insert into public.cierres_mes (periodo, cerrado_por, pagos_cerrados, pagos_pendientes)
  values (p_periodo, auth.uid(), cerrados, pendientes)
  on conflict (periodo) do update
    set cerrado_por = excluded.cerrado_por, cerrado_en = now(),
        pagos_cerrados = excluded.pagos_cerrados, pagos_pendientes = excluded.pagos_pendientes;
end $$;

create or replace function public.reabrir_mes(p_periodo date)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_propietario() then raise exception 'Solo el propietario puede reabrir un mes.'; end if;
  perform set_config('app.reabriendo', 'on', true);
  update public.pagos set cerrado = false where periodo = p_periodo and cerrado;
  delete from public.cierres_mes where periodo = p_periodo;
  perform set_config('app.reabriendo', 'off', true);
end $$;

create or replace function public.exportar_respaldo()
returns jsonb language plpgsql as $$
begin
  if not public.es_propietario() then raise exception 'Solo el propietario puede exportar el respaldo.'; end if;
  return jsonb_build_object(
    'generado_en', now(),
    'app_config',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.app_config t),
    'metodos_pago',     (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.metodos_pago t),
    'medidores',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.medidores t),
    'cuartos',          (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.cuartos t),
    'parametros',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.parametros t),
    'categorias_gasto', (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.categorias_gasto t),
    'inquilinos',       (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.inquilinos t),
    'estancias',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.estancias t),
    'vigencias',        (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.vigencias t),
    'pagos',            (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.pagos t),
    'cierres_mes',      (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.cierres_mes t),
    'gastos',           (select coalesce(jsonb_agg(to_jsonb(t)), '[]') from public.gastos t)
  );
end $$;

-- ---------- Vistas (reemplazan las fórmulas de las hojas) ----------
create or replace view public.v_pagos with (security_invoker = true) as
select
  p.id, p.codigo_excel, p.cuarto, p.periodo, p.inquilino_nombre, p.renta, p.fecha_pago, p.metodo,
  (coalesce(p.fecha_pago, current_date) - p.periodo) as dias,
  case when p.fecha_pago is not null or p.recargo_manual then coalesce(p.recargo, 0)
       else public.fn_recargo(p.periodo, current_date) end as recargo_actual,
  case when p.fecha_pago is not null then p.descuento
       else public.fn_descuento(p.cuarto, p.periodo) end as descuento_actual,
  case when p.fecha_pago is null then 'Debe' else 'Pagado' end as estado,
  case when p.fecha_pago is null
         then case when (current_date - p.periodo) >= public.param('dia_limite_pronto_pago', p.periodo)::int then 'No' else 'Pendiente' end
       else case when (p.fecha_pago - p.periodo) <= public.param('dia_limite_pronto_pago', p.periodo)::int - 1 then 'Sí' else 'No' end
  end as pronto_pago,
  p.renta
    + case when p.fecha_pago is not null or p.recargo_manual then coalesce(p.recargo, 0)
           else public.fn_recargo(p.periodo, current_date) end
    - case when p.fecha_pago is not null then p.descuento
           else public.fn_descuento(p.cuarto, p.periodo) end as total_actual,
  case when p.cerrado then '✅ Historial fijo'
       when p.periodo >= date_trunc('month', current_date)::date then 'Abierto'
       when p.fecha_pago is null then 'Pendiente de pago'
       else '⚠ Congelar' end as estado_registro,
  case when v.id is null then '⚠ Sin vigencia'
       when p.renta = v.total then '✅' else '⚠ Difiere' end as verif_vigencia,
  p.cerrado, p.nota
from public.pagos p
left join public.vigencias v on v.id = p.vigencia_id;

create or replace view public.v_vigencia_actual with (security_invoker = true) as
select c.codigo as cuarto, c.medidor, v.id as id_vigencia, i.nombre as inquilino, i.telefono,
       e.inicio as inicio_estancia, e.deposito, v.renta_base, v.refrigerador, v.internet_adicional, v.total,
       case when v.id is null then 'Desactivo' else 'Activo' end as estado
from public.cuartos c
left join public.vigencias v on v.cuarto = c.codigo
     and v.desde <= date_trunc('month', current_date)::date
     and (v.hasta is null or v.hasta >= date_trunc('month', current_date)::date)
left join public.estancias e on e.id = v.estancia_id
left join public.inquilinos i on i.id = e.inquilino_id
where c.activo
order by c.codigo;

create or replace view public.v_cobranza with (security_invoker = true) as
select p.cuarto, p.inquilino_nombre as inquilino, a.telefono, p.periodo, p.dias,
       case when p.dias >= public.param('dias_gracia', p.periodo)::int then 'Vencido' else 'En gracia' end as estado,
       p.renta, p.recargo_actual as recargo, p.total_actual as total_a_cobrar,
       case when p.dias < public.param('dias_gracia', p.periodo)::int
              then public.param('dias_gracia', p.periodo)::int - p.dias
            else 7 - ((p.dias - public.param('dias_gracia', p.periodo)::int) % 7) end as proximo_recargo_en_dias
from public.v_pagos p
left join public.v_vigencia_actual a on a.cuarto = p.cuarto
where p.fecha_pago is null and p.periodo <= date_trunc('month', current_date)::date
order by p.dias desc, p.periodo, p.cuarto;

create or replace view public.v_gastos_mensual with (security_invoker = true) as
select g.id, gm.mes::date as mes, g.categoria, c.tipo, g.medidor, g.cuarto,
       g.monto / public.fn_meses(g.periodo_inicio, g.periodo_fin) as monto_mensual,
       g.consumo / public.fn_meses(g.periodo_inicio, g.periodo_fin) as consumo_mensual
from public.gastos g
join public.categorias_gasto c on c.nombre = g.categoria
cross join lateral generate_series(g.periodo_inicio::timestamp,
                                   coalesce(g.periodo_fin, g.periodo_inicio)::timestamp,
                                   interval '1 month') as gm(mes);

create or replace view public.v_gastos_alertas with (security_invoker = true) as
select g.id, g.codigo_excel, g.periodo_inicio, g.categoria, g.medidor, g.concepto,
       g.monto / public.fn_meses(g.periodo_inicio, g.periodo_fin) as monto_mensual,
       prev.promedio as promedio_previo,
       case when prev.promedio > 0
            then (g.monto / public.fn_meses(g.periodo_inicio, g.periodo_fin)) / prev.promedio - 1 end as variacion,
       coalesce((g.monto / public.fn_meses(g.periodo_inicio, g.periodo_fin)) / nullif(prev.promedio, 0) - 1
                > public.param('alerta_consumo_pct'), false) as alerta
from public.gastos g
left join lateral (
  select avg(g2.monto / public.fn_meses(g2.periodo_inicio, g2.periodo_fin)) as promedio
  from public.gastos g2
  where g2.categoria = g.categoria and g2.medidor is not distinct from g.medidor
    and g2.periodo_inicio < g.periodo_inicio
) prev on true;

create or replace view public.v_resumen_cobranza with (security_invoker = true) as
select p.periodo,
  sum(p.renta - p.descuento_actual) as renta_facturada,
  coalesce(sum(p.renta - p.descuento_actual) filter (where p.estado = 'Pagado'), 0) as renta_cobrada,
  coalesce(sum(p.recargo_actual) filter (where p.estado = 'Pagado'), 0) as recargos_cobrados,
  coalesce(sum(p.total_actual) filter (where p.estado = 'Debe' and p.dias < public.param('dias_gracia', p.periodo)::int), 0) as por_vencer,
  coalesce(sum(p.total_actual) filter (where p.estado = 'Debe' and p.dias >= public.param('dias_gracia', p.periodo)::int), 0) as vencido,
  count(*) as cuartos_facturados,
  count(*) filter (where p.estado = 'Pagado') as cuartos_cobrados,
  round(coalesce(sum(p.renta - p.descuento_actual) filter (where p.estado = 'Pagado'), 0)
        / nullif(sum(p.renta - p.descuento_actual), 0), 4) as pct_cobranza,
  round((count(*) filter (where p.estado = 'Pagado' and p.dias < public.param('dias_gracia', p.periodo)::int))::numeric
        / nullif(count(*) filter (where p.estado = 'Pagado'), 0), 4) as pct_puntualidad,
  round(avg(p.dias) filter (where p.estado = 'Pagado'), 1) as dias_promedio_pago
from public.v_pagos p
group by p.periodo
order by p.periodo;

create or replace view public.v_resumen_gastos with (security_invoker = true) as
select m.mes,
  coalesce(sum(m.monto_mensual) filter (where m.tipo = 'Operativo'), 0) as gastos_operativos,
  coalesce(sum(m.monto_mensual) filter (where m.tipo = 'Inversión'), 0) as inversiones,
  coalesce(sum(m.monto_mensual) filter (where m.categoria = 'Luz'), 0) as luz,
  coalesce(sum(m.monto_mensual) filter (where m.categoria = 'Agua'), 0) as agua,
  coalesce(sum(m.monto_mensual) filter (where m.categoria = 'Internet'), 0) as internet
from public.v_gastos_mensual m
group by m.mes
order by m.mes;

create or replace view public.v_revision with (security_invoker = true) as
select n, control, hoja, tipo, resultado,
       case when resultado = 0 then '✅'
            when tipo = 'Error' then '⚠ Revisar'
            when tipo = 'Aviso' then '⚠ Atender'
            else 'ℹ Ver' end as estado
from (
  select 1 as n, 'Pagos cuya renta no coincide con su vigencia' as control, 'Pagos' as hoja, 'Error' as tipo,
         (select count(*) from public.v_pagos where verif_vigencia <> '✅')::int as resultado
  union all
  select 2, 'Cuartos activos sin cargo el mes anterior', 'Pagos', 'Error',
         (select count(*) from public.fn_cuartos_sin_cargo((date_trunc('month', current_date) - interval '1 month')::date))::int
  union all
  select 3, 'Meses pasados pagados sin cerrar', 'Pagos', 'Aviso',
         (select count(*) from public.v_pagos where estado_registro = '⚠ Congelar')::int
  union all
  select 4, 'Cuartos activos sin cargo este mes', 'Pagos', 'Aviso',
         (select count(*) from public.fn_cuartos_sin_cargo(date_trunc('month', current_date)::date))::int
  union all
  select 5, 'Deudas antiguas (ver dias_deuda_antigua)', 'Pagos', 'Aviso',
         (select count(*) from public.v_pagos
          where fecha_pago is null and dias >= coalesce(public.param('dias_deuda_antigua'), 30))::int
  union all
  select 6, 'Recibos con consumo fuera de lo normal', 'Gastos', 'Aviso',
         (select count(*) from public.v_gastos_alertas where alerta)::int
  union all
  select 7, 'Pronto Pago: falta capturar el historial previo al ERP', 'Estancias', 'Aviso',
         (select count(*) from public.fn_pronto_pago() f
          join public.estancias e on e.cuarto = f.cuarto and e.fin is null
          where f.cumple_antiguedad and f.estado <> 'Perdió' and e.pronto_pago_previo is null
            and f.ventana_inicio < (select primer_periodo from public.app_config where id = 1))::int
  union all
  select 8, 'Inquilinos activos sin depósito registrado', 'Estancias', 'Info',
         (select count(*) from public.v_vigencia_actual where estado = 'Activo' and coalesce(deposito, 0) = 0)::int
  union all
  select 9, 'Cuartos vacíos hoy', 'Cuartos', 'Info',
         (select count(*) from public.v_vigencia_actual where estado = 'Desactivo')::int
) x
order by n;

comment on view public.v_pagos is 'Pagos con días, recargo y descuento en vivo, total actual, pronto pago, estado del registro y verificación contra vigencias. Equivale a la hoja Pagos.';
comment on view public.v_cobranza is 'Pendientes de cobro ordenados por urgencia, con teléfono y días para el próximo recargo. Equivale a la hoja Cobranza.';
comment on view public.v_vigencia_actual is 'Estado actual de cada cuarto: inquilino, renta, servicios, depósito y Activo/Desactivo. Equivale a la hoja Inquilinos.';
comment on view public.v_gastos_mensual is 'Gastos repartidos por mes (un recibo bimestral cuenta la mitad en cada mes).';
comment on view public.v_gastos_alertas is 'Variación de cada recibo contra el promedio de los anteriores de su categoría y medidor.';
comment on view public.v_resumen_cobranza is 'Resumen mensual de cobranza: facturado, cobrado, recargos, por vencer, vencido, % cobranza y puntualidad.';
comment on view public.v_resumen_gastos is 'Resumen mensual de gastos: operativos, inversiones, luz, agua e internet.';
comment on view public.v_revision is 'Controles automáticos con resultado y estado. Equivale a la hoja Revisión (los duplicados, totales y traslapes ahora los impide la base de datos).';
