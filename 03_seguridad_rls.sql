-- =====================================================================
-- HabitaERP · Fase 0 · 03 Seguridad (RLS: quién puede ver y modificar qué)
-- Ejecutar DESPUÉS de 02_funciones_y_vistas.sql.
-- =====================================================================

-- Sin sesión (rol anon) no se ve nada
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
alter default privileges in schema public revoke all on tables from anon;

-- Activar RLS en todas las tablas
alter table public.app_config       enable row level security;
alter table public.metodos_pago     enable row level security;
alter table public.medidores        enable row level security;
alter table public.cuartos          enable row level security;
alter table public.inquilinos       enable row level security;
alter table public.estancias        enable row level security;
alter table public.vigencias        enable row level security;
alter table public.pagos            enable row level security;
alter table public.cierres_mes      enable row level security;
alter table public.parametros       enable row level security;
alter table public.categorias_gasto enable row level security;
alter table public.gastos           enable row level security;
alter table public.perfiles         enable row level security;
alter table public.bitacora         enable row level security;

-- Perfiles: cada quien ve el suyo; el propietario administra todos
create policy perfiles_ver     on public.perfiles for select to authenticated using (user_id = auth.uid() or public.es_propietario());
create policy perfiles_admin   on public.perfiles for all    to authenticated using (public.es_propietario()) with check (public.es_propietario());

-- Catálogos y configuración: leen propietario y administrador; escribe solo el propietario
create policy app_config_ver   on public.app_config   for select to authenticated using (public.es_administrador());
create policy app_config_esc   on public.app_config   for all    to authenticated using (public.es_propietario()) with check (public.es_propietario());
create policy metodos_ver      on public.metodos_pago  for select to authenticated using (public.es_administrador());
create policy metodos_esc      on public.metodos_pago  for all    to authenticated using (public.es_propietario()) with check (public.es_propietario());
create policy medidores_ver    on public.medidores     for select to authenticated using (public.es_administrador());
create policy medidores_esc    on public.medidores     for all    to authenticated using (public.es_propietario()) with check (public.es_propietario());
create policy cuartos_ver      on public.cuartos       for select to authenticated using (public.es_administrador());
create policy cuartos_esc      on public.cuartos       for all    to authenticated using (public.es_propietario()) with check (public.es_propietario());
create policy parametros_ver   on public.parametros    for select to authenticated using (public.es_administrador());
create policy parametros_esc   on public.parametros    for all    to authenticated using (public.es_propietario()) with check (public.es_propietario());

-- Inquilinos, estancias y pagos: el administrador opera; borrar solo el propietario
create policy inquilinos_ver   on public.inquilinos    for select to authenticated using (public.es_administrador());
create policy inquilinos_ins   on public.inquilinos    for insert to authenticated with check (public.es_administrador());
create policy inquilinos_upd   on public.inquilinos    for update to authenticated using (public.es_administrador()) with check (public.es_administrador());
create policy inquilinos_del   on public.inquilinos    for delete to authenticated using (public.es_propietario());
create policy estancias_ver    on public.estancias     for select to authenticated using (public.es_administrador());
create policy estancias_ins    on public.estancias     for insert to authenticated with check (public.es_administrador());
create policy estancias_upd    on public.estancias     for update to authenticated using (public.es_administrador()) with check (public.es_administrador());
create policy estancias_del    on public.estancias     for delete to authenticated using (public.es_propietario());
create policy pagos_ver        on public.pagos         for select to authenticated using (public.es_administrador());
create policy pagos_ins        on public.pagos         for insert to authenticated with check (public.es_administrador());
create policy pagos_upd        on public.pagos         for update to authenticated using (public.es_administrador()) with check (public.es_administrador());
create policy pagos_del        on public.pagos         for delete to authenticated using (public.es_propietario());

-- Vigencias: el administrador consulta; solo el propietario crea o cierra
create policy vigencias_ver    on public.vigencias     for select to authenticated using (public.es_administrador());
create policy vigencias_esc    on public.vigencias     for all    to authenticated using (public.es_propietario()) with check (public.es_propietario());

-- Cierres de mes: lectura para ambos; se escribe solo con cerrar_mes() / reabrir_mes()
create policy cierres_ver      on public.cierres_mes   for select to authenticated using (public.es_administrador());

-- Finanzas y auditoría: solo el propietario
create policy categorias_esc   on public.categorias_gasto for all to authenticated using (public.es_propietario()) with check (public.es_propietario());
create policy gastos_esc       on public.gastos           for all to authenticated using (public.es_propietario()) with check (public.es_propietario());
create policy bitacora_ver     on public.bitacora         for select to authenticated using (public.es_propietario());

-- =====================================================================
-- PASO MANUAL (después de crear tu usuario en Authentication → Users):
-- 1) Copia el UUID de tu usuario.
-- 2) Ejecuta (cambia el UUID y el nombre):
--
--   insert into public.perfiles (user_id, rol, nombre)
--   values ('00000000-0000-0000-0000-000000000000', 'propietario', 'Tu nombre');
--
-- Importante: en Authentication → Providers desactiva el registro abierto ("Allow new users to sign up")
-- y crea los usuarios solo por invitación.
-- =====================================================================
