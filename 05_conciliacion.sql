-- =====================================================================
-- HabitaERP · Fase 0 · 05 Conciliación contra el Excel (HabitaERP_v0_6)
-- Ejecutar DESPUÉS de 04 (y de 01, 02 y 03). Compara la base contra lo que calculaba el Excel.
-- Todas las filas del resultado deben decir OK. Si alguna dice DIFERENCIA, no sigas: avísame cuál es.
-- Nota: la sección 3 depende de la fecha. Los valores esperados son los del Excel el 3-4 de diciembre de 2026;
-- si la corres después del día 8, algún cuarto con pago pendiente de diciembre puede cambiar a "Perdió".
-- =====================================================================

-- 1) Conteos de registros importados
with esperado(tabla, esperado) as (values
  ('cuartos', 20), ('inquilinos', 22), ('estancias', 22), ('vigencias', 26), ('pagos', 118), ('gastos', 20)),
real(tabla, real) as (
  select 'cuartos', count(*) from public.cuartos union all
  select 'inquilinos', count(*) from public.inquilinos union all
  select 'estancias', count(*) from public.estancias union all
  select 'vigencias', count(*) from public.vigencias union all
  select 'pagos', count(*) from public.pagos union all
  select 'gastos', count(*) from public.gastos)
select '1) conteo' as control, e.tabla as detalle, e.esperado::text as esperado, r.real::text as obtenido,
       case when e.esperado = r.real then 'OK' else 'DIFERENCIA' end as resultado
from esperado e join real r using (tabla)
order by e.tabla;

-- 2) Totales por mes contra el Excel (renta facturada/cobrada, recargos cobrados, cuartos facturados/cobrados)
with esperado(periodo, facturada, cobrada, recargos, cuartos, cobrados) as (values
  ('2026-07-01', 24920.00, 24920.00, 250.00, 19, 19),
  ('2026-08-01', 24650.00, 24650.00, 0.00, 19, 19),
  ('2026-09-01', 24860.00, 24860.00, 0.00, 19, 19),
  ('2026-10-01', 26310.00, 26310.00, 50.00, 20, 20),
  ('2026-11-01', 26360.00, 25110.00, 100.00, 20, 19),
  ('2026-12-01', 26290.00, 7490.00, 0.00, 20, 6),
  ('2027-01-01', 1200.00, 1200.00, 0.00, 1, 1))
select '2) mes ' || to_char(e.periodo::date, 'YYYY-MM') as control, 'facturada / cobrada / recargos / cuartos / cobrados' as detalle,
       e.facturada || ' / ' || e.cobrada || ' / ' || e.recargos || ' / ' || e.cuartos || ' / ' || e.cobrados as esperado,
       coalesce(v.renta_facturada, 0) || ' / ' || coalesce(v.renta_cobrada, 0) || ' / ' || coalesce(v.recargos_cobrados, 0) || ' / '
         || coalesce(v.cuartos_facturados, 0) || ' / ' || coalesce(v.cuartos_cobrados, 0) as obtenido,
       case when v.periodo is not null
             and abs(v.renta_facturada - e.facturada) < 0.01 and abs(v.renta_cobrada - e.cobrada) < 0.01
             and abs(v.recargos_cobrados - e.recargos) < 0.01
             and v.cuartos_facturados = e.cuartos and v.cuartos_cobrados = e.cobrados
            then 'OK' else 'DIFERENCIA' end as resultado
from esperado e
left join public.v_resumen_cobranza v on v.periodo = e.periodo::date
order by e.periodo;

-- 3) Pronto Pago del descuento de enero de 2027 (estado de cada cuarto vs. la hoja ProntoPago del Excel)
with esperado(cuarto, estado) as (values
  ('A01','No aplica (antigüedad)'), ('A02','Elegible'), ('A03','No aplica (antigüedad)'), ('A04','No aplica (antigüedad)'),
  ('A05','Perdió'), ('A06','Perdió'), ('A07','Perdió'), ('A08','Perdió'), ('A09','Perdió'), ('A10','No aplica (antigüedad)'),
  ('B01','Elegible'), ('B02','Perdió'), ('B03','Perdió'), ('B04','Perdió'), ('B05','No aplica (antigüedad)'),
  ('B06','Perdió'), ('B07','Elegible'), ('B08','No aplica (antigüedad)'), ('B09','No aplica (antigüedad)'), ('B10','No aplica (antigüedad)'))
select '3) pronto pago 2027' as control, e.cuarto as detalle, e.estado as esperado, f.estado as obtenido,
       case when e.estado = f.estado then 'OK' else 'DIFERENCIA' end as resultado
from esperado e
left join public.fn_pronto_pago(2027) f on f.cuarto = e.cuarto
order by e.cuarto;

-- 4) Integridad: cada pago debe coincidir con su vigencia (equivale a "Verif. Vigencia" del Excel)
select '4) verificación vigencias' as control, verif_vigencia as detalle, '118 pagos con ✅' as esperado, count(*)::text as obtenido,
       case when verif_vigencia = '✅' and count(*) = 118 then 'OK'
            when verif_vigencia <> '✅' then 'DIFERENCIA' else 'DIFERENCIA' end as resultado
from public.v_pagos group by verif_vigencia;

-- 5) Hoja Revisión (informativo): compárala con lo que ves en el Excel
select * from public.v_revision;
