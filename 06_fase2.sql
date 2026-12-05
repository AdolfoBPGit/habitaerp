-- =====================================================================
-- HabitaERP · Fase 2 · 06 Funciones y vistas nuevas
-- Ejecutar en Supabase → SQL Editor DESPUÉS de 01, 02 y 03 (la base ya importada y conciliada).
-- Es seguro ejecutarlo más de una vez (usa CREATE OR REPLACE / IF NOT EXISTS).
--
-- Qué agrega:
--   A. Teléfonos: validación y normalización automática (10 dígitos).
--   B. Inquilinos y estancias: alta_inquilino(), registrar_salida(), cambiar_renta(), v_estancias.
--   C. Gastos: v_gastos (lista con alertas) y fn_gasto_duplicado().
--   D. Medidores: v_consumo_medidor.
--   E. Cierre de mes: v_estado_meses (la PWA usa cerrar_mes / reabrir_mes ya existentes).
--   F. Pronto Pago: fn_pronto_pago_resumen().
--   G. Gráficas: v_metricas_mensuales.
--   H. Respaldo: respaldos_log, exportar_respaldo() mejorada y ultimo_respaldo().
--   I. Permisos de lo nuevo.
-- =====================================================================


-- ---------------------------------------------------------------
-- A. TELÉFONOS
-- Acepta 10 dígitos o 12 con prefijo 52, con espacios o guiones; guarda siempre 10 dígitos.
-- Vacío = sin teléfono. Cualquier otra longitud se rechaza con un mensaje claro.
-- ---------------------------------------------------------------
create or replace function public.fn_normaliza_telefono(p text)
returns text language plpgsql immutable as $$
declare d text;
begin
  if p is null or btrim(p) = '' then return null; end if;
  d := regexp_replace(p, '\D', '', 'g');
  if length(d) = 12 and left(d, 2) = '52' then d := substr(d, 3); end if;
  if length(d) <> 10 then
    raise exception 'El teléfono debe tener 10 dígitos (se recibió: %).', p;
  end if;
  return d;
end $$;

-- Solo valida cuando el teléfono es nuevo o cambia (así no estorba al editar otros datos de un registro viejo).
create or replace function public.trg_inquilinos_normaliza()
returns trigger language plpgsql as $$
begin
  if coalesce(current_setting('app.importando', true), '') = 'on' then
    return new;
  end if;
  new.nombre := btrim(new.nombre);
  if new.nombre = '' then raise exception 'El nombre del inquilino es obligatorio.'; end if;
  if tg_op = 'INSERT' or new.telefono is distinct from old.telefono then
    new.telefono := public.fn_normaliza_telefono(new.telefono);
  end if;
  return new;
end $$;

drop trigger if exists inquilinos_normaliza on public.inquilinos;
create trigger inquilinos_normaliza before insert or update on public.inquilinos
  for each row execute function public.trg_inquilinos_normaliza();


-- ---------------------------------------------------------------
-- B0. RELEVO EN EL MISMO MES (un cuarto puede tener dos inquilinos en un mismo mes)
-- Caso real: el inquilino A deja el cuarto el 15 y el inquilino B llega el 20 del mismo mes. Cada uno tiene
-- su propia estancia, su propia vigencia y su propio cargo en ese mes. Para eso:
--   · pagos.estancia_id identifica de qué estancia es cada cargo; la unicidad pasa a (cuarto, periodo, estancia).
--   · Las vigencias de un cuarto pueden compartir UN solo mes (el del relevo): una termina ese mes y la otra
--     empieza ese mismo mes. Cualquier otro traslape se sigue rechazando.
--   · generar_cargos, cuartos sin cargo, registrar_pago, Cobranza y Pronto Pago se ajustan a esto.
-- ---------------------------------------------------------------
alter table public.pagos add column if not exists estancia_id bigint references public.estancias (id);
comment on column public.pagos.estancia_id is 'Estancia (inquilino) a la que pertenece el cargo. Permite dos cargos del mismo cuarto en un mes cuando hay relevo de inquilinos.';

-- Completa las filas existentes (en un solo bloque: si algo falla, no queda nada a medias)
do $$
begin
  alter table public.pagos disable trigger user;
  update public.pagos p set estancia_id = v.estancia_id
    from public.vigencias v where v.id = p.vigencia_id and p.estancia_id is null;
  alter table public.pagos enable trigger user;
end $$;

-- Si un cargo nuevo no trae estancia, se toma de su vigencia
create or replace function public.trg_pagos_estancia()
returns trigger language plpgsql as $$
begin
  if new.estancia_id is null and new.vigencia_id is not null then
    select estancia_id into new.estancia_id from public.vigencias where id = new.vigencia_id;
  end if;
  return new;
end $$;
drop trigger if exists pagos_estancia on public.pagos;
create trigger pagos_estancia before insert on public.pagos
  for each row execute function public.trg_pagos_estancia();

-- Un cargo por cuarto, mes y estancia (antes: uno por cuarto y mes)
alter table public.pagos drop constraint if exists pagos_cuarto_periodo_key;
create unique index if not exists pagos_cuarto_periodo_estancia_key on public.pagos (cuarto, periodo, estancia_id);

-- Vigencias: se cambia la restricción automática de traslape por una regla que permite el relevo
do $$
declare c record;
begin
  for c in select conname from pg_constraint where conrelid = 'public.vigencias'::regclass and contype = 'x' loop
    execute format('alter table public.vigencias drop constraint %I', c.conname);
  end loop;
end $$;

create or replace function public.trg_vigencias_traslape()
returns trigger language plpgsql as $$
declare o public.vigencias;
begin
  if coalesce(current_setting('app.importando', true), '') = 'on' then return new; end if;
  for o in
    select * from public.vigencias v
    where v.cuarto = new.cuarto and v.id is distinct from new.id
      and v.desde <= coalesce(new.hasta, date '9999-12-01')
      and coalesce(v.hasta, date '9999-12-01') >= new.desde
  loop
    -- Permitido solo el relevo: otra estancia y el traslape es un único mes (una termina el mes en que la otra empieza)
    if o.estancia_id <> new.estancia_id and (o.hasta = new.desde or new.hasta = o.desde) then
      continue;
    end if;
    raise exception 'La vigencia se traslapa con otra del cuarto % (% a %). Solo se permite compartir el mes del relevo entre dos inquilinos distintos.',
      new.cuarto, to_char(o.desde, 'YYYY-MM'), coalesce(to_char(o.hasta, 'YYYY-MM'), 'abierta');
  end loop;
  return new;
end $$;
drop trigger if exists vigencias_traslape on public.vigencias;
create trigger vigencias_traslape before insert or update on public.vigencias
  for each row execute function public.trg_vigencias_traslape();

-- Generar cargos: uno por cada vigencia que cubre el mes (con relevo, dos en el mes del cambio)
create or replace function public.generar_cargos(p_periodo date)
returns integer language plpgsql as $$
declare n integer;
begin
  if extract(day from p_periodo) <> 1 then
    raise exception 'El periodo debe ser el día 1 del mes.';
  end if;
  insert into public.pagos (cuarto, periodo, vigencia_id, estancia_id, inquilino_nombre, renta)
  select v.cuarto, p_periodo, v.id, v.estancia_id, i.nombre, v.total
  from public.vigencias v
  join public.estancias e on e.id = v.estancia_id
  join public.inquilinos i on i.id = e.inquilino_id
  where v.desde <= p_periodo and (v.hasta is null or v.hasta >= p_periodo)
  on conflict (cuarto, periodo, estancia_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- Vigencias sin cargo en un mes (ahora por estancia)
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
    and not exists (select 1 from public.pagos p where p.cuarto = v.cuarto and p.periodo = p_mes and p.estancia_id = v.estancia_id)
  order by v.cuarto
$$;

-- Registrar pago: con relevo puede haber dos cargos pendientes del mismo cuarto y mes; se elige con p_pago_id.
-- Sin p_pago_id sigue funcionando igual (si solo hay un cargo pendiente); si hay dos, pide elegir.
drop function if exists public.registrar_pago(text, date, date, text);
create or replace function public.registrar_pago(p_cuarto text, p_periodo date, p_fecha date,
                                                 p_metodo text default 'Transferencia', p_pago_id bigint default null)
returns public.pagos language plpgsql as $$
declare r public.pagos; n int;
begin
  if p_pago_id is null then
    select count(*) into n from public.pagos where cuarto = p_cuarto and periodo = p_periodo and fecha_pago is null;
    if n > 1 then
      raise exception 'El cuarto % tiene % cargos pendientes en %. Elige el cargo que se está pagando.',
        p_cuarto, n, to_char(p_periodo, 'YYYY-MM');
    end if;
    update public.pagos set fecha_pago = p_fecha, metodo = p_metodo
     where cuarto = p_cuarto and periodo = p_periodo and fecha_pago is null
     returning * into r;
  else
    update public.pagos set fecha_pago = p_fecha, metodo = p_metodo
     where id = p_pago_id and fecha_pago is null
     returning * into r;
  end if;
  if r.id is null then
    raise exception 'No hay un cargo pendiente para % en %.', p_cuarto, to_char(p_periodo, 'YYYY-MM');
  end if;
  return r;
end $$;

-- Estado actual de cada cuarto: una fila por cuarto (en el mes del relevo, el inquilino más reciente).
-- Se agrega fin_estancia al final: fecha de salida si el inquilino ya avisó/salió pero su último mes aún corre.
create or replace view public.v_vigencia_actual with (security_invoker = true) as
select c.codigo as cuarto, c.medidor, v.id as id_vigencia, i.nombre as inquilino, i.telefono,
       e.inicio as inicio_estancia, e.deposito, v.renta_base, v.refrigerador, v.internet_adicional, v.total,
       case when v.id is null then 'Desactivo' else 'Activo' end as estado,
       e.fin as fin_estancia
from public.cuartos c
left join lateral (
  select vv.* from public.vigencias vv
  where vv.cuarto = c.codigo
    and vv.desde <= date_trunc('month', current_date)::date
    and (vv.hasta is null or vv.hasta >= date_trunc('month', current_date)::date)
  order by vv.desde desc, vv.id desc limit 1
) v on true
left join public.estancias e on e.id = v.estancia_id
left join public.inquilinos i on i.id = e.inquilino_id
where c.activo
order by c.codigo;

-- Cobranza: el teléfono y el nombre son del inquilino DEL CARGO (no del inquilino actual del cuarto).
-- Se agrega pago_id al final para poder pagar el cargo exacto.
create or replace view public.v_cobranza with (security_invoker = true) as
select p.cuarto, p.inquilino_nombre as inquilino, i.telefono, p.periodo, p.dias,
       case when p.dias >= public.param('dias_gracia', p.periodo)::int then 'Vencido' else 'En gracia' end as estado,
       p.renta, p.recargo_actual as recargo, p.total_actual as total_a_cobrar,
       case when p.dias < public.param('dias_gracia', p.periodo)::int
              then public.param('dias_gracia', p.periodo)::int - p.dias
            else 7 - ((p.dias - public.param('dias_gracia', p.periodo)::int) % 7) end as proximo_recargo_en_dias,
       p.id as pago_id
from public.v_pagos p
join public.pagos pg on pg.id = p.id
left join public.estancias e on e.id = pg.estancia_id
left join public.inquilinos i on i.id = e.inquilino_id
where p.fecha_pago is null and p.periodo <= date_trunc('month', current_date)::date
order by p.dias desc, p.periodo, p.cuarto;

-- Pronto Pago: cada inquilino cuenta solo SUS pagos (no los de otro inquilino del mismo cuarto)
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
    select e.id as estancia_id, e.cuarto, i.nombre, e.inicio, e.pronto_pago_previo,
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
    left join public.pagos p on p.cuarto = b.cuarto and p.periodo = mm.mes and p.estancia_id = b.estancia_id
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


-- ---------------------------------------------------------------
-- B. INQUILINOS, ESTANCIAS Y VIGENCIAS
-- Estas funciones se ejecutan con permisos del dueño de la base (security definer) porque las vigencias
-- solo las puede escribir el propietario por RLS; cada función revisa el rol de quien la llama.
--   alta_inquilino   → propietario y administrador
--   registrar_salida → propietario y administrador
--   cambiar_renta    → solo propietario (cambia dinero)
-- ---------------------------------------------------------------

-- Columna nueva en pagos: marca los cargos cuyo importe NO es la renta completa de la vigencia
-- (prorrateo de ingreso o ajuste por salida). Los cargos marcados no se señalan como error en Revisión.
alter table public.pagos add column if not exists ajuste text;
comment on column public.pagos.ajuste is 'NULL = cargo normal (renta completa de la vigencia). Con texto = importe ajustado a propósito (Prorrateo de ingreso, Ajuste por salida).';

-- La verificación contra la vigencia acepta los cargos ajustados (y se agrega la columna ajuste al final).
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
       when p.ajuste is not null then '✅'
       when p.renta = v.total then '✅' else '⚠ Difiere' end as verif_vigencia,
  p.cerrado, p.nota,
  p.ajuste, p.estancia_id
from public.pagos p
left join public.vigencias v on v.id = p.vigencia_id;

-- Prorrateo de ingreso: la renta se cobra por mes corriente (por adelantado); quien llega a mitad de mes
-- paga solo los días que le quedan del mes, contando el día de llegada, redondeado al peso.
-- Ejemplo: renta 3,000, llega el 20 de diciembre → 12 de 31 días → 1,161. Llega el día 1 → renta completa.
create or replace function public.fn_prorrateo_ingreso(p_total numeric, p_inicio date)
returns numeric language sql immutable as $$
  select case
    when extract(day from p_inicio) = 1 then p_total
    else round(p_total * ((date_trunc('month', p_inicio) + interval '1 month - 1 day')::date - p_inicio + 1)
               / extract(day from (date_trunc('month', p_inicio) + interval '1 month - 1 day'))::numeric, 0)
  end
$$;

-- Alta: crea inquilino + estancia + primera vigencia + el PRIMER cargo, todo en un solo paso (todo o nada).
--  · Primer cargo: si llega después del día 1, es el prorrateo del mes (o el monto que se indique en
--    p_monto_primer_mes) y SIN recargo. Si llega el día 1, o el primer mes indicado es posterior al mes de
--    ingreso, es la renta completa con las reglas normales de recargo.
--  · Los meses siguientes se generan con "Generar cargos".
--  · Relevo en el mismo mes: si el inquilino anterior sale y este llega el mismo mes, cada uno tiene su propio cargo
--    ese mes (el anterior según el monto capturado en su salida; este, el prorrateo de ingreso).
drop function if exists public.alta_inquilino(text, text, text, date, numeric, numeric, numeric, numeric, date, boolean, text);
create or replace function public.alta_inquilino(
  p_cuarto text, p_nombre text, p_telefono text, p_inicio date,
  p_renta_base numeric, p_refrigerador numeric default 0, p_internet_adicional numeric default 0,
  p_deposito numeric default null, p_primer_mes date default null, p_monto_primer_mes numeric default null,
  p_pronto_pago_previo boolean default null, p_notas text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_mes date; v_inq bigint; v_est bigint; v_vig public.vigencias; v_monto numeric; v_ajuste text; v_cargo bigint;
begin
  if not public.es_administrador() then raise exception 'No tienes permiso para dar de alta inquilinos.'; end if;
  if btrim(coalesce(p_nombre, '')) = '' then raise exception 'El nombre es obligatorio.'; end if;
  if p_inicio is null then raise exception 'La fecha de ingreso es obligatoria.'; end if;
  if p_renta_base is null or p_renta_base <= 0 then raise exception 'La renta base debe ser mayor a cero.'; end if;
  if p_monto_primer_mes is not null and p_monto_primer_mes < 0 then raise exception 'El monto del primer mes no puede ser negativo.'; end if;
  if not exists (select 1 from public.cuartos where codigo = p_cuarto and activo) then
    raise exception 'El cuarto % no existe o no está activo.', p_cuarto;
  end if;
  if exists (select 1 from public.estancias where cuarto = p_cuarto and fin is null) then
    raise exception 'El cuarto % ya está ocupado. Registra primero la salida del inquilino actual.', p_cuarto;
  end if;

  v_mes := date_trunc('month', coalesce(p_primer_mes, p_inicio))::date;
  if v_mes < date_trunc('month', p_inicio)::date then
    raise exception 'El primer mes de cobro no puede ser anterior al mes de ingreso.';
  end if;

  insert into public.inquilinos (nombre, telefono) values (btrim(p_nombre), p_telefono)
    returning id into v_inq;
  insert into public.estancias (cuarto, inquilino_id, inicio, deposito, pronto_pago_previo, notas)
    values (p_cuarto, v_inq, p_inicio, p_deposito, p_pronto_pago_previo, p_notas)
    returning id into v_est;
  insert into public.vigencias (estancia_id, cuarto, desde, renta_base, refrigerador, internet_adicional, motivo)
    values (v_est, p_cuarto, v_mes, p_renta_base, coalesce(p_refrigerador, 0), coalesce(p_internet_adicional, 0), 'Alta')
    returning * into v_vig;

  -- Primer cargo (solo desde el primer periodo del sistema)
  if v_mes >= (select primer_periodo from public.app_config where id = 1) then
    if v_mes = date_trunc('month', p_inicio)::date and extract(day from p_inicio) > 1 then
      v_monto := coalesce(p_monto_primer_mes, public.fn_prorrateo_ingreso(v_vig.total, p_inicio));
      v_ajuste := 'Prorrateo de ingreso';
    else
      v_monto := coalesce(p_monto_primer_mes, v_vig.total);
      v_ajuste := case when v_monto <> v_vig.total then 'Prorrateo de ingreso' end;
    end if;
    insert into public.pagos (cuarto, periodo, vigencia_id, inquilino_nombre, renta, ajuste, recargo_manual, recargo)
      values (p_cuarto, v_mes, v_vig.id, btrim(p_nombre), v_monto, v_ajuste,
              v_ajuste is not null, case when v_ajuste is not null then 0 end)
      returning id into v_cargo;
  end if;

  return jsonb_build_object('inquilino_id', v_inq, 'estancia_id', v_est, 'vigencia_id', v_vig.id,
                            'primer_mes', v_mes, 'cargo_id', v_cargo, 'monto_primer_cargo', v_monto);
end $$;

-- Salida: cierra la estancia y la vigencia abierta. El monto del último mes a cobrar SE CAPTURA SIEMPRE
-- (la renta completa u otro importe; 0 = ese mes no se cobra y el último mes cobrado es el anterior).
-- Si el cargo de ese mes ya está pagado, el monto no se aplica.
--  · Cargos pendientes posteriores al último mes: se eliminan.
--  · Si ya hay pagos registrados después del último mes: se rechaza (no se pierde dinero cobrado).
--  · Deudas de meses anteriores: permanecen en cobranza.
drop function if exists public.registrar_salida(text, date, date);
create or replace function public.registrar_salida(p_cuarto text, p_fecha_salida date, p_monto_ultimo_mes numeric, p_ultimo_mes date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.estancias; v public.vigencias; v_hasta date; v_borrados int := 0; pg public.pagos;
        v_pagado boolean := false; v_ajuste text;
begin
  if not public.es_administrador() then raise exception 'No tienes permiso para registrar salidas.'; end if;
  if p_fecha_salida is null then raise exception 'La fecha de salida es obligatoria.'; end if;
  if p_monto_ultimo_mes is null or p_monto_ultimo_mes < 0 then
    raise exception 'Indica el monto a cobrar del último mes (puede ser 0).';
  end if;
  select * into e from public.estancias where cuarto = p_cuarto and fin is null;
  if e.id is null then raise exception 'El cuarto % no tiene un inquilino vigente.', p_cuarto; end if;
  if e.inicio is not null and p_fecha_salida < e.inicio then
    raise exception 'La fecha de salida no puede ser anterior al ingreso (%).', e.inicio;
  end if;

  v_hasta := date_trunc('month', coalesce(p_ultimo_mes, p_fecha_salida))::date;
  select * into v from public.vigencias where estancia_id = e.id and hasta is null;
  if v.id is not null and v_hasta < v.desde then
    raise exception 'El último mes a cobrar (%) no puede ser anterior al inicio de la vigencia (%).',
      to_char(v_hasta, 'YYYY-MM'), to_char(v.desde, 'YYYY-MM');
  end if;

  -- ¿El cargo de ese mes ya está pagado? Entonces el monto capturado no se aplica (el dinero cobrado no se toca).
  select * into pg from public.pagos where cuarto = p_cuarto and periodo = v_hasta and estancia_id = e.id;
  v_pagado := pg.id is not null and (pg.fecha_pago is not null or pg.cerrado);

  -- Monto 0 = el mes de salida NO se cobra: el último mes cobrado pasa a ser el anterior
  -- (así el cuarto queda libre ese mes y puede entrar otro inquilino).
  if p_monto_ultimo_mes = 0 and not v_pagado then
    v_hasta := (v_hasta - interval '1 month')::date;
    if v.id is not null and v_hasta < v.desde then
      raise exception 'No se puede registrar una salida sin cobrar ni el primer mes. Si el inquilino nunca ocupó el cuarto, pide al propietario corregir el alta.';
    end if;
  end if;

  if exists (select 1 from public.pagos where cuarto = p_cuarto and periodo > v_hasta and estancia_id = e.id
             and (fecha_pago is not null or cerrado)) then
    raise exception 'Ya hay pagos registrados después de %. Elige un último mes a cobrar posterior.', to_char(v_hasta, 'YYYY-MM');
  end if;

  delete from public.pagos where cuarto = p_cuarto and periodo > v_hasta and estancia_id = e.id and fecha_pago is null and not cerrado;
  get diagnostics v_borrados = row_count;

  -- Cargo del último mes (solo si hay un monto a cobrar y el cargo no está pagado)
  if p_monto_ultimo_mes > 0 and not v_pagado then
    v_ajuste := case when v.id is not null and p_monto_ultimo_mes <> v.total then 'Ajuste por salida' end;
    if pg.id is not null then
      update public.pagos set renta = p_monto_ultimo_mes, ajuste = v_ajuste where id = pg.id;
    elsif v.id is not null and v_hasta >= (select primer_periodo from public.app_config where id = 1) then
      insert into public.pagos (cuarto, periodo, vigencia_id, inquilino_nombre, renta, ajuste)
        select p_cuarto, v_hasta, v.id, i.nombre, p_monto_ultimo_mes, v_ajuste
        from public.inquilinos i where i.id = e.inquilino_id;
    end if;
  end if;

  if v.id is not null then
    update public.vigencias set hasta = v_hasta where id = v.id;
  end if;
  update public.estancias set fin = p_fecha_salida where id = e.id;

  return jsonb_build_object('estancia_id', e.id, 'ultimo_mes_cobrado', v_hasta,
                            'monto_ultimo_mes', p_monto_ultimo_mes, 'ultimo_mes_ya_pagado', v_pagado,
                            'cargos_eliminados', v_borrados);
end $$;

-- Cambio de renta (o de refrigerador / internet) desde un mes: cierra la vigencia actual y abre una nueva.
-- Los cargos pendientes desde ese mes se actualizan con la nueva renta; si hay pagos ya registrados desde
-- ese mes se rechaza (el historial pagado no se toca).
create or replace function public.cambiar_renta(
  p_cuarto text, p_desde date, p_renta_base numeric,
  p_refrigerador numeric default null, p_internet_adicional numeric default null,
  p_motivo text default 'Cambio de renta')
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.vigencias; v_desde date; n public.vigencias; v_actualizados int := 0;
begin
  if not public.es_propietario() then raise exception 'Solo el propietario puede cambiar la renta.'; end if;
  if p_desde is null then raise exception 'Indica desde qué mes aplica el cambio.'; end if;
  if p_renta_base is null or p_renta_base <= 0 then raise exception 'La renta base debe ser mayor a cero.'; end if;
  v_desde := date_trunc('month', p_desde)::date;

  select * into v from public.vigencias where cuarto = p_cuarto and hasta is null;
  if v.id is null then raise exception 'El cuarto % no tiene una vigencia abierta (¿está vacío?).', p_cuarto; end if;
  if v_desde <= v.desde then
    raise exception 'El cambio debe iniciar después del primer mes de la vigencia actual (%).', to_char(v.desde, 'YYYY-MM');
  end if;
  if exists (select 1 from public.pagos where cuarto = p_cuarto and periodo >= v_desde and estancia_id = v.estancia_id
             and (fecha_pago is not null or cerrado)) then
    raise exception 'Ya hay pagos registrados desde %. Elige un mes posterior.', to_char(v_desde, 'YYYY-MM');
  end if;

  update public.vigencias set hasta = (v_desde - interval '1 month')::date where id = v.id;
  insert into public.vigencias (estancia_id, cuarto, desde, renta_base, refrigerador, internet_adicional, motivo)
    values (v.estancia_id, p_cuarto, v_desde, p_renta_base,
            coalesce(p_refrigerador, v.refrigerador), coalesce(p_internet_adicional, v.internet_adicional),
            coalesce(nullif(btrim(p_motivo), ''), 'Cambio de renta'))
    returning * into n;

  update public.pagos set vigencia_id = n.id, renta = n.total
   where cuarto = p_cuarto and periodo >= v_desde and estancia_id = v.estancia_id and fecha_pago is null and not cerrado and ajuste is null;
  get diagnostics v_actualizados = row_count;

  return jsonb_build_object('vigencia_anterior', v.id, 'vigencia_nueva', n.id, 'total_nuevo', n.total,
                            'cargos_actualizados', v_actualizados);
end $$;

-- Historial de estancias (quién vivió en cada cuarto y cuánto tiempo)
create or replace view public.v_estancias with (security_invoker = true) as
select e.id as estancia_id, e.cuarto, i.id as inquilino_id, i.nombre as inquilino, i.telefono,
       e.inicio, e.fin, e.deposito, e.pronto_pago_previo, e.notas,
       case when e.fin is null then 'Vigente' else 'Terminada' end as estado,
       case when e.inicio is null then null
            else greatest(0, (extract(year from age(coalesce(e.fin, current_date), e.inicio)) * 12
                + extract(month from age(coalesce(e.fin, current_date), e.inicio)))::int) end as meses_estancia
from public.estancias e
join public.inquilinos i on i.id = e.inquilino_id
order by e.cuarto, e.inicio desc nulls last;


-- ---------------------------------------------------------------
-- C. GASTOS
-- La captura se hace directo en la tabla gastos (solo propietario, por RLS). Aquí van la lista y el aviso.
-- ---------------------------------------------------------------
create or replace view public.v_gastos with (security_invoker = true) as
select g.id, g.fecha, g.periodo_inicio, coalesce(g.periodo_fin, g.periodo_inicio) as periodo_fin,
       public.fn_meses(g.periodo_inicio, g.periodo_fin) as meses,
       g.categoria, c.tipo, g.concepto, g.medidor, g.cuarto, g.proveedor, g.metodo,
       g.monto, g.monto / public.fn_meses(g.periodo_inicio, g.periodo_fin) as monto_mensual,
       g.consumo, g.comprobante,
       a.promedio_previo, a.variacion, coalesce(a.alerta, false) as alerta
from public.gastos g
join public.categorias_gasto c on c.nombre = g.categoria
left join public.v_gastos_alertas a on a.id = g.id
order by g.fecha desc, g.id desc;

-- ¿Ya existe un gasto parecido? (misma categoría, medidor y mes de inicio). Devuelve su id o NULL.
create or replace function public.fn_gasto_duplicado(p_categoria text, p_medidor text, p_periodo_inicio date)
returns bigint language sql stable as $$
  select id from public.gastos
  where categoria = p_categoria and medidor is not distinct from p_medidor
    and periodo_inicio = date_trunc('month', p_periodo_inicio)::date
  order by id desc limit 1
$$;


-- ---------------------------------------------------------------
-- D. CONSUMO POR MEDIDOR (luz por medidor; agua e internet generales)
-- Una fila por mes, categoría y medidor, con comparativo contra el promedio de los meses anteriores.
-- ---------------------------------------------------------------
create or replace view public.v_consumo_medidor with (security_invoker = true) as
with base as (
  select m.mes, m.categoria, coalesce(m.medidor, 'General') as medidor,
         sum(m.monto_mensual) as monto, sum(m.consumo_mensual) as consumo
  from public.v_gastos_mensual m
  where m.categoria in ('Luz', 'Agua', 'Internet')
  group by m.mes, m.categoria, coalesce(m.medidor, 'General')
)
select b.mes, b.categoria, b.medidor, b.monto, b.consumo,
       case when b.consumo > 0 then round(b.monto / b.consumo, 2) end as costo_unitario,
       case when b.categoria = 'Luz'
            then (select count(*) from public.cuartos c where c.activo and c.medidor = b.medidor)::int end as cuartos_atendidos,
       avg(b.monto) over w as promedio_previo,
       case when avg(b.monto) over w > 0 then round(b.monto / (avg(b.monto) over w) - 1, 4) end as variacion
from base b
window w as (partition by b.categoria, b.medidor order by b.mes rows between unbounded preceding and 1 preceding)
order by b.mes desc, b.categoria, b.medidor;


-- ---------------------------------------------------------------
-- E. CIERRE DE MES: estado de cada mes
-- La PWA muestra esta lista y llama a cerrar_mes(periodo) / reabrir_mes(periodo) (solo propietario).
-- recomendado_cerrar = mes ya terminado con pagos cobrados que aún no están congelados.
-- ---------------------------------------------------------------
create or replace view public.v_estado_meses with (security_invoker = true) as
select p.periodo,
       count(*)::int as cargos,
       (count(*) filter (where p.fecha_pago is not null))::int as pagados,
       (count(*) filter (where p.fecha_pago is null))::int as pendientes,
       (count(*) filter (where p.fecha_pago is not null and not p.cerrado))::int as pagos_sin_cerrar,
       (c.periodo is not null) as cerrado,
       c.cerrado_en,
       (p.periodo < date_trunc('month', current_date)::date
        and count(*) filter (where p.fecha_pago is not null and not p.cerrado) > 0) as recomendado_cerrar
from public.pagos p
left join public.cierres_mes c on c.periodo = p.periodo
group by p.periodo, c.periodo, c.cerrado_en
order by p.periodo desc;


-- ---------------------------------------------------------------
-- F. PRONTO PAGO: resumen del panel
-- Cuenta los cuartos por estado y calcula el descuento confirmado (Elegible) y el potencial
-- (si los Incompleto terminan pagando a tiempo). Sin parámetro evalúa el próximo enero.
-- ---------------------------------------------------------------
create or replace function public.fn_pronto_pago_resumen(p_anio integer default null)
returns table (anio integer, elegibles integer, perdieron integer, incompletos integer, no_aplica integer,
               monto_confirmado numeric, monto_potencial numeric)
language sql stable as $$
  with a as (
    select coalesce(p_anio, extract(year from current_date)::int
           + case when extract(month from current_date) > coalesce(public.param('mes_descuento'), 1) then 1 else 0 end) as anio
  ), f as (
    select * from public.fn_pronto_pago((select anio from a))
  )
  select (select anio from a),
         (count(*) filter (where f.estado = 'Elegible'))::int,
         (count(*) filter (where f.estado = 'Perdió'))::int,
         (count(*) filter (where f.estado = 'Incompleto'))::int,
         (count(*) filter (where f.estado like 'No aplica%'))::int,
         coalesce(sum(f.descuento), 0),
         coalesce(sum(f.descuento), 0)
           + (count(*) filter (where f.estado = 'Incompleto')) * coalesce(public.param('descuento_pronto_pago'), 0)
  from f
$$;


-- ---------------------------------------------------------------
-- G. MÉTRICAS MENSUALES PARA GRÁFICAS
-- Una fila por mes desde el primer periodo hasta el mes actual.
--   utilidad_operativa = renta cobrada + recargos cobrados − gastos operativos (las inversiones no restan).
-- Gastos y utilidad solo se muestran al propietario (el administrador ve NULL).
-- ---------------------------------------------------------------
create or replace view public.v_metricas_mensuales with (security_invoker = true) as
with meses as (
  select gs::date as mes
  from public.app_config a,
       generate_series(a.primer_periodo, date_trunc('month', current_date)::date, interval '1 month') as gs
  where a.id = 1
), cuartos_tot as (
  select count(*)::int as n from public.cuartos where activo
)
select m.mes,
       (select count(distinct v.cuarto) from public.vigencias v where v.desde <= m.mes and (v.hasta is null or v.hasta >= m.mes))::int as cuartos_ocupados,
       (select n from cuartos_tot) as cuartos_totales,
       round((select count(distinct v.cuarto) from public.vigencias v where v.desde <= m.mes and (v.hasta is null or v.hasta >= m.mes))::numeric
             / nullif((select n from cuartos_tot), 0), 4) as ocupacion_pct,
       coalesce(rc.renta_facturada, 0) as renta_facturada,
       coalesce(rc.renta_cobrada, 0) as renta_cobrada,
       coalesce(rc.recargos_cobrados, 0) as recargos_cobrados,
       rc.pct_cobranza,
       coalesce(rc.vencido, 0) as vencido,
       case when public.es_propietario() then coalesce(rg.gastos_operativos, 0) end as gastos_operativos,
       case when public.es_propietario() then coalesce(rg.inversiones, 0) end as inversiones,
       case when public.es_propietario()
            then coalesce(rc.renta_cobrada, 0) + coalesce(rc.recargos_cobrados, 0) - coalesce(rg.gastos_operativos, 0) end as utilidad_operativa
from meses m
left join public.v_resumen_cobranza rc on rc.periodo = m.mes
left join public.v_resumen_gastos rg on rg.mes = m.mes
order by m.mes;


-- ---------------------------------------------------------------
-- H. RESPALDO
-- respaldos_log guarda cuándo se exportó un respaldo (para el recordatorio mensual de la PWA).
-- exportar_respaldo() ahora también deja registro y se puede llamar desde el SQL Editor (rol postgres).
-- ---------------------------------------------------------------
create table if not exists public.respaldos_log (
  id bigint generated always as identity primary key,
  fecha timestamptz not null default now(),
  usuario uuid
);
comment on table public.respaldos_log is 'Registro de cada vez que se exportó un respaldo completo (para recordar el respaldo mensual).';
comment on column public.respaldos_log.id is 'Identificador del evento.';
comment on column public.respaldos_log.fecha is 'Cuándo se exportó el respaldo.';
comment on column public.respaldos_log.usuario is 'Usuario (Supabase Auth) que lo exportó. NULL si fue desde el SQL Editor.';
alter table public.respaldos_log enable row level security;
drop policy if exists respaldos_esc on public.respaldos_log;
create policy respaldos_esc on public.respaldos_log for all to authenticated
  using (public.es_propietario()) with check (public.es_propietario());

create or replace function public.exportar_respaldo()
returns jsonb language plpgsql as $$
begin
  if not (public.es_propietario() or current_user in ('postgres', 'supabase_admin')) then
    raise exception 'Solo el propietario puede exportar el respaldo.';
  end if;
  insert into public.respaldos_log (usuario) values (auth.uid());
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

-- Último respaldo: {fecha, dias}. El administrador (sin acceso a la tabla) recibe fecha nula.
create or replace function public.ultimo_respaldo()
returns jsonb language sql stable as $$
  select jsonb_build_object('fecha', max(fecha), 'dias', extract(day from now() - max(fecha))::int)
  from public.respaldos_log
$$;


-- ---------------------------------------------------------------
-- COMENTARIOS (aparecen en Table Editor / documentación)
-- ---------------------------------------------------------------
comment on function public.registrar_pago(text, date, date, text, bigint) is 'Registra el pago de un cargo pendiente. Con relevo de inquilinos (dos cargos del mismo cuarto y mes) se indica p_pago_id.';
comment on function public.generar_cargos(date) is 'Crea el cargo del mes para cada vigencia que lo cubre y aún no lo tiene (sin duplicar).';
comment on function public.fn_normaliza_telefono(text) is 'Normaliza un teléfono a 10 dígitos (acepta prefijo 52, espacios y guiones). Vacío = NULL; otra longitud = error.';
comment on function public.alta_inquilino(text, text, text, date, numeric, numeric, numeric, numeric, date, numeric, boolean, text) is 'Alta de inquilino: crea inquilino + estancia + primera vigencia + primer cargo (prorrateado y sin recargo si llega después del día 1). Propietario y administrador.';
comment on function public.fn_prorrateo_ingreso(numeric, date) is 'Monto del primer mes por prorrateo: días restantes del mes (contando el de llegada) sobre los días del mes, redondeado al peso. Llega el día 1 = renta completa.';
comment on function public.registrar_salida(text, date, numeric, date) is 'Registra la salida: cierra estancia y vigencia, fija el monto del último mes (obligatorio, puede ser 0) y elimina cargos pendientes posteriores. Propietario y administrador.';
comment on function public.cambiar_renta(text, date, numeric, numeric, numeric, text) is 'Cambio de renta desde un mes: cierra la vigencia actual y abre otra; actualiza cargos pendientes. Solo propietario.';
comment on function public.fn_gasto_duplicado(text, text, date) is 'Devuelve el id de un gasto con la misma categoría, medidor y mes de inicio (para avisar de posibles duplicados), o NULL.';
comment on function public.fn_pronto_pago_resumen(integer) is 'Resumen del panel de Pronto Pago: cuartos por estado, descuento confirmado y potencial.';
comment on function public.ultimo_respaldo() is 'Fecha y días desde el último respaldo exportado.';
comment on view public.v_estancias is 'Historial de estancias: quién vivió en cada cuarto, desde cuándo, depósito y meses de estancia.';
comment on view public.v_gastos is 'Lista de gastos con tipo, monto mensual, meses que cubre y alerta de consumo. Solo propietario.';
comment on view public.v_consumo_medidor is 'Monto y consumo por mes, categoría (Luz, Agua, Internet) y medidor, con variación contra el promedio de meses anteriores.';
comment on view public.v_estado_meses is 'Estado de cada mes: cargos, pagados, pendientes, si está cerrado y si se recomienda cerrarlo.';
comment on view public.v_metricas_mensuales is 'Métricas por mes para las gráficas: ocupación, renta facturada y cobrada, recargos, cobranza, gastos y utilidad operativa (gastos y utilidad solo propietario).';


-- ---------------------------------------------------------------
-- I. PERMISOS DE LO NUEVO (mismas reglas que 03: sin acceso anónimo, ejecutar solo con sesión)
-- ---------------------------------------------------------------
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
