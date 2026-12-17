# HabitaERP · Diccionario de datos (base PostgreSQL en Supabase)

Todas las tablas están en el esquema `public`. Las mismas descripciones están guardadas en la base (`COMMENT ON`) y se ven en Supabase → Table Editor.

## Índice de tablas

| Tabla | Qué guarda | Equivale en el Excel a |
|---|---|---|
| [`app_config`](#app_config) | Configuración general de una sola fila (siempre id = 1). | Configuración → PrimerPeriodo |
| [`metodos_pago`](#metodos_pago) | Catálogo de métodos de pago permitidos. | Configuración → columna Métodos de Pago |
| [`medidores`](#medidores) | Medidores de luz. Cada medidor alimenta un grupo de 5 cuartos. | Configuración → tabla de medidores (columnas D:G) |
| [`cuartos`](#cuartos) | Inventario de cuartos del inmueble, por edificio y piso (el total sale de `v_edificios_pisos`). | Inquilinos → columna Cuarto |
| [`inquilinos`](#inquilinos) | Personas que rentan (o rentaron) un cuarto. Una fila por persona. | Inquilinos → Nombre, Teléfono |
| [`estancias`](#estancias) | Estancia de un inquilino en un cuarto: desde que llega hasta que se va. Guarda depósito y antigüedad. | Inquilinos → Fecha Inicio, Depósito, Pronto Pago antes del ERP; Vigencias → Inicio Estancia |
| [`vigencias`](#vigencias) | Condiciones económicas de un cuarto durante un periodo (renta, refrigerador, internet). Una fila por cada cambio. Las vigencias cerradas no se editan. | Hoja Vigencias |
| [`pagos`](#pagos) | Un cargo mensual por cuarto y, cuando se paga, su pago. Cuando fecha_pago es NULL el cargo está pendiente (Debe). | Hoja Pagos |
| [`cierres_mes`](#cierres_mes) | Bitácora de cierres de mes. Al cerrar un mes, sus pagos ya pagados quedan bloqueados. | Proceso manual "copiar y pegar como valores" al cerrar el mes |
| [`parametros`](#parametros) | Parámetros de negocio con fecha de vigencia (recargo, días de gracia, descuento, etc.). Cada pago usa el valor vigente en su fecha. | Hoja Configuración (columnas A:B) |
| [`categorias_gasto`](#categorias_gasto) | Categorías de gasto y su tipo (Operativo o Inversión). | Configuración → Categoría de Gasto / Tipo |
| [`gastos`](#gastos) | Gastos del negocio (luz, agua, internet, mantenimiento…). Un recibo puede cubrir varios meses. | Hoja Gastos |
| [`perfiles`](#perfiles) | Rol de cada usuario de la app: propietario o administrador. | — |
| [`bitacora`](#bitacora) | Registro automático de quién cambió qué y cuándo (altas, cambios y borrados de las tablas principales). | —  (el Excel no lo tenía) |

## app_config

Configuración general de una sola fila (siempre id = 1).

- **Acceso:** Lectura: propietario y administrador · Escritura: propietario
- **Equivale en el Excel a:** Configuración → PrimerPeriodo

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `id` | `smallint` | Sí | 1 | primary key check (id = 1) | Identificador fijo de la única fila de configuración (siempre 1). | — |
| `primer_periodo` | `date` | Sí | — | check (extract(day from primer_periodo) = 1) | Primer mes con datos en el ERP (día 1). Los meses anteriores a esta fecha se evalúan con el dato pronto_pago_previo de la estancia. | Configuración → PrimerPeriodo |

## metodos_pago

Catálogo de métodos de pago permitidos.

- **Acceso:** Lectura: propietario y administrador · Escritura: propietario
- **Equivale en el Excel a:** Configuración → columna Métodos de Pago

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `nombre` | `text` | Sí | — | primary key | Nombre del método de pago (Transferencia, Deposito Efectivo, Efectivo, Tarjeta…). | Configuración → Métodos de Pago |

## medidores

Medidores de luz. Cada medidor alimenta un grupo de 5 cuartos.

- **Acceso:** Lectura: propietario y administrador · Escritura: propietario
- **Equivale en el Excel a:** Configuración → tabla de medidores (columnas D:G)

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `codigo` | `text` | Sí | — | primary key | Etiqueta del medidor tal como la usas (por ejemplo '645 (Rvp)'). | Configuración → Medidor / Grupo |
| `edificio` | `text` | Sí | — | references public.edificios (codigo) (desde `13_fase4_medidores.sql`) | Edificio donde está el medidor (debe existir en edificios). | Configuración → Edificio |
| `cuarto_desde` | `text` | Sí | — | — | Primer cuarto del grupo que alimenta (por ejemplo A01). | Configuración → Cuarto Desde |
| `cuarto_hasta` | `text` | Sí | — | — | Último cuarto del grupo que alimenta (por ejemplo A05). | Configuración → Cuarto Hasta |

## cuartos

Inventario de cuartos del inmueble, por edificio y piso. El total de cuartos sale de `v_edificios_pisos` (o de `v_vigencia_actual`); no es un número fijo.

- **Acceso:** Lectura: propietario y administrador · Escritura: propietario
- **Equivale en el Excel a:** Inquilinos → columna Cuarto

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `codigo` | `text` | Sí | — | primary key check (codigo ~ '^[A-Z][0-9]{2}$') | Código del cuarto: letra del edificio + 2 dígitos (por ejemplo A01). No lleva el piso. | Inquilinos → Cuarto |
| `edificio` | `text` | Calculada | — | references public.edificios (codigo) (desde `11_fase4_actividad_y_edificios.sql`) | Letra del edificio (A, B, C …). Se calcula solo con la primera letra del código. | Calculado en Graficas / Pagos ("A*", "B*") |
| `medidor` | `text` | No | — | references public.medidores (codigo) | Medidor de luz que alimenta el cuarto. | Inquilinos → Medidor |
| `activo` | `boolean` | Sí | true | — | false si el cuarto sale del inventario. No es lo mismo que vacío: la ocupación sale de las vigencias. | — |
| `notas` | `text` | No | — | — | Notas libres sobre el cuarto. | — |

## inquilinos

Personas que rentan (o rentaron) un cuarto. Una fila por persona.

- **Acceso:** Lectura y alta/edición: propietario y administrador · Borrado: propietario
- **Equivale en el Excel a:** Inquilinos → Nombre, Teléfono

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `id` | `bigint` | Automática | — | primary key | Identificador interno del inquilino. | — |
| `codigo_excel` | `text` | No | — | unique | Id del Excel (I01…I20); solo para inquilinos actuales al importar. Sirve para trazabilidad. | Inquilinos → IdInquilino |
| `nombre` | `text` | Sí | — | — | Nombre completo del inquilino (o de los inquilinos del cuarto). | Inquilinos → Nombre |
| `telefono` | `text` | No | — | — | Teléfono a 10 dígitos, sin lada de país (se usa para el enlace de WhatsApp). | Inquilinos → Teléfono (10 dígitos) |
| `notas` | `text` | No | — | — | Notas libres. | — |
| `creado_en` | `timestamptz` | Sí | now() | — | Fecha y hora de alta del registro. | — |

## estancias

Estancia de un inquilino en un cuarto: desde que llega hasta que se va. Guarda depósito y antigüedad.

- **Acceso:** Lectura y alta/edición: propietario y administrador · Borrado: propietario
- **Equivale en el Excel a:** Inquilinos → Fecha Inicio, Depósito, Pronto Pago antes del ERP; Vigencias → Inicio Estancia
- **Reglas de la tabla:** `check (fin is null or inicio is null or fin >= inicio)`

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `id` | `bigint` | Automática | — | primary key | Identificador interno de la estancia. | — |
| `cuarto` | `text` | Sí | — | references public.cuartos (codigo) | Cuarto que ocupa. | Inquilinos → Cuarto |
| `inquilino_id` | `bigint` | Sí | — | references public.inquilinos (id) | Inquilino que ocupa el cuarto. | Inquilinos → Nombre |
| `inicio` | `date` | No | — | — | Fecha real de ingreso. Es la base de la antigüedad para el Pronto Pago. NULL si se desconoce. | Inquilinos → Fecha Inicio / Vigencias → Inicio Estancia |
| `fin` | `date` | No | — | — | Fecha en que el inquilino dejó el cuarto. NULL = sigue viviendo (estancia abierta). | Vigencias → Hasta (al cerrar la última vigencia) |
| `deposito` | `numeric(10,2)` | No | — | check (deposito is null or deposito >= 0) | Depósito en garantía recibido. NULL = sin registrar. | Inquilinos → Depósito |
| `pronto_pago_previo` | `boolean` | No | — | — | ¿Pagó a tiempo (hasta el día límite) en los meses anteriores al ERP? true/false; NULL = sin capturar. | Inquilinos → Pronto Pago antes del ERP (Sí/No) |
| `notas` | `text` | No | — | — | Notas libres. | — |
| `creado_en` | `timestamptz` | Sí | now() | — | Fecha y hora de alta del registro. | — |

## vigencias

Condiciones económicas de un cuarto durante un periodo (renta, refrigerador, internet). Una fila por cada cambio. Las vigencias cerradas no se editan.

- **Acceso:** Lectura: propietario y administrador · Escritura: solo propietario
- **Equivale en el Excel a:** Hoja Vigencias
- **Reglas de la tabla:** `exclude using gist (cuarto with =, daterange(desde, coalesce(hasta, date '9999-12-01'), '[]') with &&)`

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `id` | `bigint` | Automática | — | primary key | Identificador de la vigencia (IdVigencia del Excel). | Vigencias → IdVigencia |
| `estancia_id` | `bigint` | Sí | — | references public.estancias (id) | Estancia (inquilino + cuarto) a la que pertenecen estas condiciones. | Vigencias → Cuarto / Inquilino |
| `cuarto` | `text` | Sí | — | references public.cuartos (codigo) | Cuarto (repetido de la estancia para poder impedir traslapes entre vigencias). | Vigencias → Cuarto |
| `desde` | `date` | Sí | — | check (extract(day from desde) = 1) | Primer mes en que aplican estas condiciones (siempre día 1). | Vigencias → Desde |
| `hasta` | `date` | No | — | check (hasta is null or (extract(day from hasta) = 1 and hasta >= desde)) | Último mes con estas condiciones (día 1, incluido). NULL = vigencia abierta (la actual). | Vigencias → Hasta (último mes) |
| `renta_base` | `numeric(10,2)` | Sí | — | check (renta_base >= 0) | Renta base mensual del cuarto. | Vigencias → Renta Base |
| `refrigerador` | `numeric(10,2)` | Sí | 0 | check (refrigerador >= 0) | Monto mensual por refrigerador (0 si no aplica). Se guarda tal cual: no cambia si luego cambian las tarifas. | Vigencias → Refrigerador ($) |
| `internet_adicional` | `numeric(10,2)` | Sí | 0 | check (internet_adicional >= 0) | Monto mensual por conexiones de internet adicionales (0 si no aplica). | Vigencias → Internet Adicional ($) |
| `total` | `numeric(10,2)` | Calculada | — | — | Total mensual a cobrar. Se calcula solo. | Vigencias → Total Mensual |
| `motivo` | `text` | No | — | — | Motivo del registro: Alta, Cambio de renta, Cambio de inquilino, Baja… | Vigencias → Motivo |
| `nota` | `text` | No | — | — | Nota libre (por ejemplo: total histórico sin desglose). | Vigencias → Nota |
| `creado_en` | `timestamptz` | Sí | now() | — | Fecha y hora de alta del registro. | — |

## pagos

Un cargo mensual por cuarto y, cuando se paga, su pago. Cuando fecha_pago es NULL el cargo está pendiente (Debe).

- **Acceso:** Lectura y alta/edición: propietario y administrador · Borrado: propietario
- **Equivale en el Excel a:** Hoja Pagos
- **Reglas de la tabla:** `unique (cuarto, periodo)`

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `id` | `bigint` | Automática | — | primary key | Identificador interno del pago. | — |
| `codigo_excel` | `text` | No | — | unique | IdPago del Excel (PAG0001…); solo para pagos importados. Trazabilidad. | Pagos → IdPago |
| `cuarto` | `text` | Sí | — | references public.cuartos (codigo) | Cuarto al que corresponde el cargo. | Pagos → Cuarto |
| `periodo` | `date` | Sí | — | check (extract(day from periodo) = 1) | Mes que se paga (siempre día 1). | Pagos → PeriodoFecha |
| `vigencia_id` | `bigint` | No | — | references public.vigencias (id) | Vigencia con la que se calculó la renta de este cargo. | Pagos → IdVigencia |
| `inquilino_nombre` | `text` | No | — | — | Foto del nombre del inquilino al crear el cargo (el historial no cambia si luego se edita el nombre). | Pagos → Nombre |
| `renta` | `numeric(10,2)` | Sí | — | check (renta >= 0) | Foto de la renta total del mes al crear el cargo (viene de la vigencia). | Pagos → Renta |
| `fecha_pago` | `date` | No | — | — | Fecha en que se recibió el pago. NULL = pendiente (Debe). No puede ser futura. | Pagos → FechaPago |
| `metodo` | `text` | No | — | references public.metodos_pago (nombre) | Método de pago. | Pagos → Metodo |
| `recargo` | `numeric(10,2)` | No | — | check (recargo is null or recargo >= 0) | Recargo por atraso fijado al registrar el pago. NULL mientras está pendiente (la vista v_pagos lo calcula en vivo). | Pagos → Recargo |
| `recargo_manual` | `boolean` | Sí | false | — | true si el recargo se capturó a mano y no debe recalcularse. | — |
| `descuento` | `numeric(10,2)` | Sí | 0 | check (descuento >= 0) | Descuento de Pronto Pago aplicado al registrar el pago. | Pagos → Descuento Pronto Pago |
| `total` | `numeric(10,2)` | Calculada | — | — | Total pagado = renta + recargo − descuento. Para cargos pendientes use v_pagos.total_actual. | Pagos → Total |
| `cerrado` | `boolean` | Sí | false | — | true cuando el mes se cerró: la fila ya no se puede editar ni borrar. | Pagos → Estado Registro = ✅ Historial fijo |
| `nota` | `text` | No | — | — | Nota libre sobre el pago. | — |
| `creado_en` | `timestamptz` | Sí | now() | — | Fecha y hora de alta del registro. | — |
| `actualizado_en` | `timestamptz` | Sí | now() | — | Fecha y hora de la última modificación. | — |

## cierres_mes

Bitácora de cierres de mes. Al cerrar un mes, sus pagos ya pagados quedan bloqueados.

- **Acceso:** Lectura: propietario y administrador · Se escribe con cerrar_mes() (solo propietario)
- **Equivale en el Excel a:** Proceso manual "copiar y pegar como valores" al cerrar el mes

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `periodo` | `date` | Sí | — | primary key check (extract(day from periodo) = 1) | Mes cerrado (día 1). | — |
| `cerrado_por` | `uuid` | No | — | references auth.users (id) | Usuario (Supabase Auth) que cerró el mes. | — |
| `cerrado_en` | `timestamptz` | Sí | now() | — | Fecha y hora del cierre. | — |
| `pagos_cerrados` | `integer` | Sí | — | — | Cantidad de pagos bloqueados en el cierre. | — |
| `pagos_pendientes` | `integer` | Sí | — | — | Cantidad de cargos del mes que seguían sin pagar al cerrar. | — |

## parametros

Parámetros de negocio con fecha de vigencia (recargo, días de gracia, descuento, etc.). Cada pago usa el valor vigente en su fecha.

- **Acceso:** Lectura: propietario y administrador · Escritura: propietario
- **Equivale en el Excel a:** Hoja Configuración (columnas A:B)
- **Reglas de la tabla:** `primary key (clave, vigente_desde)`

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `clave` | `text` | Sí | — | — | Nombre del parámetro (dias_gracia, recargo_semanal, descuento_pronto_pago…). | Configuración → Parámetro |
| `vigente_desde` | `date` | Sí | — | — | Fecha desde la que aplica este valor. Para cambiar un valor se agrega otra fila con fecha nueva. | — |
| `valor` | `numeric` | Sí | — | — | Valor numérico del parámetro. | Configuración → Valor |
| `descripcion` | `text` | No | — | — | Qué significa el parámetro. | Configuración → Descripción |

## categorias_gasto

Categorías de gasto y su tipo (Operativo o Inversión).

- **Acceso:** Lectura y escritura: solo propietario
- **Equivale en el Excel a:** Configuración → Categoría de Gasto / Tipo

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `nombre` | `text` | Sí | — | primary key | Nombre de la categoría (Luz, Agua, Internet, Basura…). | Configuración → Categoría de Gasto |
| `tipo` | `text` | Sí | — | check (tipo in ('Operativo','Inversión')) | Operativo (resta a la utilidad del mes) o Inversión (no resta). | Configuración → Tipo |

## gastos

Gastos del negocio (luz, agua, internet, mantenimiento…). Un recibo puede cubrir varios meses.

- **Acceso:** Lectura y escritura: solo propietario
- **Equivale en el Excel a:** Hoja Gastos
- **Reglas de la tabla:** `check (categoria <> 'Luz' or medidor is not null)`

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `id` | `bigint` | Automática | — | primary key | Identificador interno del gasto. | — |
| `codigo_excel` | `text` | No | — | unique | IdGasto del Excel (GAS0001…); trazabilidad de la importación. | Gastos → IdGasto |
| `fecha` | `date` | Sí | — | — | Fecha en que se pagó el gasto. | Gastos → Fecha |
| `periodo_inicio` | `date` | Sí | — | check (extract(day from periodo_inicio) = 1) | Primer mes que cubre el gasto (día 1). | Gastos → Periodo Inicio |
| `periodo_fin` | `date` | No | — | check (periodo_fin is null or (extract(day from periodo_fin) = 1 and periodo_fin >= periodo_inicio)) | Último mes que cubre (día 1). NULL = solo el mes de inicio. El monto se reparte entre los meses cubiertos. | Gastos → Periodo Fin (opcional) |
| `categoria` | `text` | Sí | — | references public.categorias_gasto (nombre) | Categoría del gasto. | Gastos → Categoría |
| `concepto` | `text` | No | — | — | Descripción corta del gasto. | Gastos → Concepto |
| `medidor` | `text` | No | — | references public.medidores (codigo) | Medidor de luz al que corresponde. NULL = gasto general (agua, internet, comunes). | Gastos → Medidor / Grupo (General = NULL) |
| `cuarto` | `text` | No | — | references public.cuartos (codigo) | Cuarto, si el gasto es de un cuarto específico. | Gastos → Cuarto (opcional) |
| `proveedor` | `text` | No | — | — | Quién cobró el gasto. | Gastos → Proveedor |
| `monto` | `numeric(12,2)` | Sí | — | check (monto > 0) | Monto total pagado. | Gastos → Monto |
| `metodo` | `text` | No | — | references public.metodos_pago (nombre) | Método de pago. | Gastos → Método |
| `consumo` | `numeric(12,2)` | No | — | — | Consumo del recibo en kWh (luz) o m³ (agua), si aplica. | Gastos → Consumo (kWh / m³) |
| `comprobante` | `boolean` | No | — | — | true si se tiene comprobante, false si no; NULL = sin capturar. | Gastos → Comprobante (Sí/No) |
| `creado_en` | `timestamptz` | Sí | now() | — | Fecha y hora de alta del registro. | — |

## perfiles

Rol de cada usuario de la app: propietario o administrador.

- **Acceso:** Cada usuario ve su propio perfil · Propietario administra todos
- **Equivale en el Excel a:** —

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `user_id` | `uuid` | Sí | — | primary key references auth.users (id) on delete cascade | Usuario de Supabase Auth. | — |
| `rol` | `text` | Sí | — | check (rol in ('propietario','administrador')) | propietario (acceso total) o administrador (opera pagos y cobranza). | — |
| `nombre` | `text` | No | — | — | Nombre para mostrar. | — |
| `activo` | `boolean` | Sí | true | — | false desactiva el acceso del usuario sin borrarlo. | — |

## bitacora

Registro automático de quién cambió qué y cuándo (altas, cambios y borrados de las tablas principales).

- **Acceso:** Lectura: solo propietario · Se escribe sola por triggers
- **Equivale en el Excel a:** —  (el Excel no lo tenía)

| Columna | Tipo de dato | ¿Obligatoria? | Valor por defecto | Restricciones | Descripción | Equivalente en el Excel |
|---|---|---|---|---|---|---|
| `id` | `bigint` | Automática | — | primary key | Identificador del evento. | — |
| `fecha` | `timestamptz` | Sí | now() | — | Cuándo ocurrió el cambio. | — |
| `usuario` | `uuid` | No | — | — | Usuario (Supabase Auth) que hizo el cambio. NULL si fue desde el editor SQL. | — |
| `tabla` | `text` | Sí | — | — | Tabla modificada. | — |
| `operacion` | `text` | Sí | — | — | INSERT, UPDATE o DELETE. | — |
| `registro_id` | `text` | No | — | — | Identificador del registro modificado. | — |
| `antes` | `jsonb` | No | — | — | Contenido de la fila antes del cambio (UPDATE y DELETE). | — |
| `despues` | `jsonb` | No | — | — | Contenido de la fila después del cambio (INSERT y UPDATE). | — |

## Funciones y vistas (las reglas del negocio)

| Objeto | Tipo | Qué hace | Equivale en el Excel a |
|---|---|---|---|
| `param(clave, fecha)` | Función | Devuelve el valor de un parámetro vigente en una fecha. | Configuración |
| `fn_recargo(periodo, fecha)` | Función | Recargo por atraso: $ por semana a partir del día de gracia (regla del día 15). | Pagos → Recargo (G) |
| `fn_vigencia_id(cuarto, periodo)` | Función | Busca la vigencia que cubre un cuarto en un mes. | Pagos → IdVigencia (O) |
| `fn_pronto_pago(año)` | Función | Estado de Pronto Pago por cuarto: 12 meses ✔/✘/?, estado, mes en que perdió y descuento. | Hoja ProntoPago |
| `fn_descuento(cuarto, periodo)` | Función | Descuento de Pronto Pago que le toca a un cuarto en un mes (solo en el mes de descuento). | Pagos → Descuento Pronto Pago (N) |
| `fn_meses(inicio, fin)` | Función | Cantidad de meses entre dos fechas, ambos incluidos. | Gastos → Meses (Q) |
| `rol_actual() / es_propietario() / es_administrador()` | Función | Rol del usuario autenticado. | — |
| `generar_cargos(periodo)` | Función | Crea el cargo del mes para todos los cuartos con vigencia que aún no lo tengan. | Crear las filas del mes a mano en Pagos |
| `registrar_pago(cuarto, periodo, fecha, método)` | Función | Marca un cargo como pagado y calcula recargo y descuento. | Capturar FechaPago en Pagos |
| `cerrar_mes(periodo) / reabrir_mes(periodo)` | Función | Bloquea (o desbloquea) los pagos ya pagados de un mes. Solo propietario. | Copiar → Pegar como valores |
| `exportar_respaldo()` | Función | Devuelve todos los datos en un JSON para respaldo. Solo propietario. | — |
| `v_pagos` | Vista | Pagos con días, recargo y descuento en vivo, total actual, pronto pago y estado del registro. | Hoja Pagos |
| `v_cobranza` | Vista | Pendientes de cobro ordenados por urgencia, con teléfono y días para el próximo recargo. | Hoja Cobranza |
| `v_vigencia_actual` | Vista | Estado actual de cada cuarto: inquilino, renta, servicios, depósito, Activo/Desactivo. | Hoja Inquilinos |
| `v_gastos_mensual` | Vista | Gastos repartidos por mes (un recibo bimestral cuenta mitad en cada mes). | Gastos → Monto Mensual (R) |
| `v_gastos_alertas` | Vista | Variación de cada recibo contra el promedio de los anteriores de su categoría y medidor. | Gastos → Var. vs Prom. Previo (T) |
| `v_resumen_cobranza` | Vista | Resumen por mes: facturado, cobrado, recargos, por vencer, vencido, % cobranza y puntualidad. | Graficas → Cobranza mensual |
| `v_resumen_gastos` | Vista | Gastos por mes: operativos, inversiones, luz, agua e internet. | Graficas → Gastos y utilidad |
| `v_revision` | Vista | Controles automáticos con resultado y estado. Desde `10_revision_ligera.sql` solo 3: renta contra vigencia (últimos 3 meses), cuartos sin cargo el mes anterior y este mes. | Hoja Revisión (Excel); en la app: Cobranza y Cierre de mes |
| `fn_cuartos_sin_cargo(mes)` | Función | Cuartos con vigencia en un mes que aún no tienen su cargo en pagos. | Cobranza → aviso de cuartos sin cargo / Cierre de mes |

## Tipos de dato usados

| Tipo | Uso |
|---|---|
| `text` | Texto libre (códigos, nombres, notas) |
| `date` | Fecha sin hora (periodos, fechas de pago) |
| `timestamptz` | Fecha y hora con zona horaria (auditoría) |
| `numeric(10,2)` | Dinero con 2 decimales (exacto, sin errores de redondeo) |
| `boolean` | Sí / No (true / false) |
| `bigint` / `integer` / `smallint` | Números enteros (identificadores y conteos) |
| `uuid` | Identificador de usuario de Supabase Auth |
| `jsonb` | Datos estructurados (bitácora de cambios) |

*Generada automáticamente a partir de la misma definición que produce `01_esquema.sql`, así que ambos coinciden.*

---

# Fase 2 · Objetos agregados por `06_fase2.sql`

## Tabla nueva: `respaldos_log`
Registro de cada respaldo exportado (para el recordatorio mensual). Solo el propietario la ve.

| Columna | Tipo | Obligatoria | Valor por defecto | Descripción |
|---|---|---|---|---|
| `id` | bigint | Sí | Automática | Identificador del evento. |
| `fecha` | timestamptz | Sí | `now()` | Cuándo se exportó el respaldo. |
| `usuario` | uuid | No | — | Usuario que lo exportó; NULL si fue desde el SQL Editor. |

## Tablas nuevas de reglas (Gastos, Cierre, Pronto Pago)
### `pronto_pago_aprobados`
Descuentos de Pronto Pago confirmados por el propietario. Los lee propietario y administrador; solo se escribe con `aprobar_pronto_pago()` y `retirar_pronto_pago()`.

| Columna | Tipo | Obligatoria | Descripción |
|---|---|---|---|
| `anio` | integer | Sí | Año del mes de descuento (el enero que recibe el descuento). Llave junto con `estancia_id`. |
| `estancia_id` | bigint | Sí | Estancia (inquilino en su cuarto) que recibe el descuento. |
| `cuarto` | text | Sí | Cuarto de la estancia. |
| `monto` | numeric(12,2) | Sí | Monto del descuento al momento de aprobar (mayor a 0). |
| `aprobado_por` | uuid | No | Usuario que confirmó la lista. |
| `aprobado_en` | timestamptz | Sí | Cuándo se confirmó. |

### `cierres_mes_fin`
Foto financiera de cada mes cerrado. Solo la ve el propietario. Se regenera al volver a cerrar y se borra al reabrir el mes (llave foránea con borrado en cascada hacia `cierres_mes`).

| Columna | Tipo | Descripción |
|---|---|---|
| `periodo` | date | Mes cerrado (día 1). |
| `renta_facturada` | numeric(12,2) | Renta facturada del mes al cerrar (menos descuentos). |
| `renta_cobrada` | numeric(12,2) | Renta cobrada al cerrar. |
| `recargos_cobrados` | numeric(12,2) | Recargos cobrados al cerrar. |
| `gastos_operativos` | numeric(12,2) | Gastos operativos del mes (un recibo de varios meses cuenta su parte). |
| `inversiones` | numeric(12,2) | Inversiones del mes (no restan). |
| `utilidad_operativa` | numeric(12,2) | Renta cobrada + recargos cobrados − gastos operativos. |

## Funciones nuevas
| Objeto | Quién puede | Qué hace |
|---|---|---|
| `fn_normaliza_telefono(texto)` | (interna) | Convierte un teléfono a 10 dígitos (acepta prefijo 52, espacios, guiones). Vacío = NULL; otra longitud = error. |
| `alta_inquilino(cuarto, nombre, teléfono, inicio, renta_base, refrigerador, internet_adicional, depósito, primer_mes, monto_primer_mes, pronto_pago_previo, notas)` | Propietario, administrador | Crea inquilino + estancia + primera vigencia + primer cargo. Si llega después del día 1, el primer cargo es el prorrateo del mes y no lleva recargo. Devuelve los ids creados. |
| `registrar_salida(cuarto, fecha_salida, monto_ultimo_mes, ultimo_mes)` | Propietario, administrador | Cierra la estancia y la vigencia abierta. El monto del último mes es obligatorio (0 = ese mes no se cobra). Si ese cargo ya está pagado no se modifica. Elimina cargos pendientes posteriores; rechaza si ya hay pagos posteriores. |
| `fn_prorrateo_ingreso(total, inicio)` | (interna / vista previa) | Monto del primer mes: días restantes del mes (contando el de llegada) entre los días del mes, redondeado al peso. Llega el día 1 = renta completa. |
| `cambiar_renta(cuarto, desde, renta_base, refrigerador, internet_adicional, motivo)` | Solo propietario | Cierra la vigencia actual y abre otra desde el mes indicado; actualiza los cargos pendientes desde ese mes. Rechaza si ya hay pagos desde ese mes. |
| `fn_gasto_duplicado(categoría, medidor, periodo_inicio)` | Propietario, administrador | Id de un gasto con la misma categoría, medidor y mes (aviso de posible duplicado) o NULL. |
| `fn_pronto_pago_resumen(año)` | Propietario, administrador | Cuartos por estado de Pronto Pago, descuento calculado y potencial, más cuántos descuentos están aprobados y su monto. |
| `fn_pronto_pago_panel(año)` | Propietario, administrador | Una fila por cuarto con su estado de Pronto Pago y si el propietario ya lo aprobó. |
| `aprobar_pronto_pago(año)` | Solo propietario | Aprueba a todos los Elegibles del año. Devuelve resumen y los cuartos que pagaron enero antes de la aprobación (sin descuento). |
| `retirar_pronto_pago(año, cuarto)` | Solo propietario | Quita el descuento aprobado de un cuarto si su cargo de enero no se ha cobrado con descuento. |
| `fn_descuento(cuarto, periodo, estancia)` | (interna) | Descuento de un cargo: solo existe si fue aprobado para esa estancia y el cargo es del mes de descuento. Reemplaza al cálculo automático. |
| `cerrar_mes(periodo)` | Solo propietario | Además de bloquear los pagos cobrados, guarda la foto financiera en `cierres_mes_fin`. |
| `exportar_respaldo()` | Solo propietario (o SQL Editor) | Ahora también registra el respaldo en `respaldos_log` e incluye `cierres_mes_fin` y `pronto_pago_aprobados`. |
| `ultimo_respaldo()` | Propietario | Fecha, días desde el último respaldo y `recordar` (true si nunca o si pasaron los días del parámetro `dias_recordatorio_respaldo`, 30). |

## Vistas nuevas
| Vista | Qué muestra |
|---|---|
| `v_estancias` | Historial de estancias: cuarto, inquilino, ingreso, salida, depósito, estado y meses de estancia. |
| `v_gastos` | Lista de gastos con tipo, meses que cubre, monto mensual y alerta de consumo. Solo propietario. |
| `v_consumo_medidor` | Monto y consumo por mes, categoría (Luz, Agua, Internet) y medidor, con variación contra el promedio previo. |
| `v_cierres` | Cierres de mes con su foto financiera (el dinero solo lo ve el propietario). |
| `v_gasto_por_categoria` | Monto mensual por mes y categoría de gasto, para la gráfica de gasto por categoría. Solo propietario. |
| `v_estado_meses` | Por mes: cargos, pagados, pendientes, si está cerrado y si se recomienda cerrarlo. |
| `v_metricas_mensuales` | Por mes: ocupación, renta facturada y cobrada, recargos, % cobranza, gastos y utilidad operativa (gastos y utilidad solo propietario). |

## Reglas automáticas nuevas (triggers)
- **Gastos** (`gastos_guard`): no se crea, edita ni borra un gasto que cubra un mes cerrado; Luz (por medidor), Agua e Internet no se duplican (misma categoría, medidor y mes de inicio). Otras categorías pueden repetirse y los traslapes de meses no se bloquean.
- **Categorías** (`categorias_guard`): Luz, Agua e Internet no se renombran ni se borran; no se renombra ni cambia de tipo una categoría con gastos en meses cerrados. `gastos.categoria` ahora sigue los renombres (ON UPDATE CASCADE).
- **Pagos** (`pagos_guard`): además, no se crean cargos en un mes cerrado, y el descuento se toma por estancia y solo si fue aprobado.
- **Bitácora:** ahora también registra categorías de gasto, cierres y reaperturas de mes y aprobaciones de Pronto Pago.
- **Parámetros nuevos:** `alerta_consumo_pct` pasa a 0.30 (fila nueva con fecha 2026-12-01); `dias_recordatorio_respaldo` = 30.

## Comportamiento nuevo en tablas existentes
- `pagos.estancia_id` (bigint, nuevo): estancia (inquilino) a la que pertenece el cargo. La unicidad pasa de (cuarto, periodo) a **(cuarto, periodo, estancia)**, así un cuarto puede tener dos cargos en un mismo mes cuando hay relevo de inquilinos. Se llena solo a partir de la vigencia.
- `vigencias`: la restricción automática de traslape se reemplaza por una regla que permite compartir **un solo mes** entre dos inquilinos distintos (una vigencia termina el mes en que la otra empieza). Cualquier otro traslape se rechaza.
- `registrar_pago(cuarto, periodo, fecha, método, pago_id)`: `pago_id` es opcional; con dos cargos pendientes en el mismo cuarto y mes debe indicarse.
- `v_cobranza`: nueva columna `pago_id`; el teléfono y el nombre son del inquilino del cargo (no del inquilino actual del cuarto).
- `v_vigencia_actual`: una fila por cuarto (en el mes del relevo, el inquilino más reciente); nueva columna `fin_estancia`.
- `v_pagos`: nueva columna `estancia_id`.
- `pagos.ajuste` (texto, nuevo): NULL = cargo normal; con texto = importe ajustado a propósito (`Prorrateo de ingreso`, `Ajuste por salida`). Los cargos ajustados no se marcan como error en Revisión. `v_pagos` expone esta columna.
- `inquilinos.telefono`: se valida y normaliza a 10 dígitos al capturarlo o cambiarlo.


---

# Fase 3 · Objetos agregados por `07_fase3.sql`

## Tabla nueva: `depositos`
Depósito en garantía por **persona** (se mueve con el inquilino si cambia de cuarto). La leen propietario y administrador; solo se escribe con `registrar_deposito()`, `liquidar_deposito()` y `reabrir_deposito()` (y, por compatibilidad, al capturar `estancias.deposito`). Los depósitos ya capturados en las estancias se copiaron al instalar.

| Columna | Tipo | Obligatoria | Descripción |
|---|---|---|---|
| `id` | bigint | Sí | Identificador del depósito. |
| `inquilino_id` | bigint | Sí | Persona dueña del depósito. Única: un depósito por persona. |
| `monto_recibido` | numeric(12,2) | Sí | Monto recibido al ingresar (varía por inquilino). |
| `fecha_recibido` | date | No | Fecha en que se recibió (por omisión, la de ingreso). |
| `estado` | text | Sí | `Retenido` (en guarda) · `Devuelto` (se devolvió todo o parte) · `Aplicado` (se quedó completo por deducciones). |
| `fecha_liquidacion` | date | No | Fecha de la liquidación; vacía mientras esté Retenido. |
| `devuelto` | numeric(12,2) | Sí | Monto devuelto (0 por omisión). |
| `retenido` | numeric(12,2) | Sí | Monto retenido; cuenta como ingreso del mes de la liquidación (0 por omisión). |
| `metodo_devolucion` | text | No | Método de pago de la devolución (obligatorio si se devolvió algo). |
| `concepto_retencion` | text | No | Motivo de la retención (obligatorio si se retuvo algo). |
| `notas` | text | No | Notas libres. |
| `creado_en` | timestamptz | Sí | Fecha de alta. |

Reglas de la tabla: `devuelto + retenido = monto_recibido` al liquidar; `Aplicado` = nada devuelto; no se liquida con retención en un mes cerrado.

## Funciones nuevas
| Objeto | Quién puede | Qué hace |
|---|---|---|
| `cambiar_cuarto(origen, destino, fecha, monto_ultimo_mes, renta_base, refrigerador, internet_adicional, monto_primer_mes, notas)` | Propietario, administrador | Mueve al inquilino de cuarto: salida del cuarto actual (monto del último mes capturado), estancia nueva de la misma persona con su vigencia y primer cargo prorrateado sin recargo. Conserva depósito, antigüedad, Pronto Pago y descuento aprobado. Todo o nada. |
| `registrar_deposito(inquilino_id, monto, fecha)` | Propietario, administrador | Registra o corrige el depósito recibido mientras esté Retenido. |
| `liquidar_deposito(inquilino_id, fecha, devuelto, retenido, método, concepto, notas)` | Solo propietario | Liquida el depósito de quien ya salió. Devuelto + retenido = recibido. |
| `reabrir_deposito(inquilino_id)` | Solo propietario | Deshace una liquidación. |
| `fn_pronto_pago(año)` | Propietario, administrador | Ahora cuenta **por persona**: antigüedad desde su primer ingreso y pagos de todos sus cuartos. |
| `cerrar_mes(periodo)` | Solo propietario | La foto financiera incluye las retenciones de depósito. |

## Vistas nuevas y cambios
| Vista | Qué muestra |
|---|---|
| `v_depositos` | Depósito de cada inquilino con su último cuarto, estado y `pendiente_liquidar` (ya salió y sigue Retenido). |
| `v_metricas_mensuales` | Nueva columna `retenciones_deposito` (solo propietario). `utilidad_operativa = renta cobrada + recargos cobrados + retenciones de depósito − gastos operativos`. |
| `v_cierres` / `cierres_mes_fin` | Nueva columna `retenciones_deposito`. |
| `exportar_respaldo()` | Incluye la tabla `depositos`. |

Orden de ejecución: `01`, `02`, `03`, (`04`), `06`, `07`, `08`, `09`. Si vuelves a ejecutar uno de `06` a `08`, ejecuta `09` otra vez después.

# Fase 3 · Seguimiento de cobranza (`08_cobranza_seguimiento.sql`)

## Tabla `cobranza_seguimiento`
Contactos de cobranza por cargo. Solo se escribe con `registrar_contacto()` y `borrar_contacto()`; la leen propietario y administrador.
| Columna | Tipo | Obligatorio | Descripción |
|---|---|---|---|
| `id` | bigint | Sí | Identificador del contacto. |
| `pago_id` | bigint | Sí | Cargo (`pagos.id`). Si el cargo se borra, se borran sus contactos. |
| `fecha_contacto` | date | Sí | Día del contacto. |
| `medio` | text | Sí | `WhatsApp`, `Llamada` o `Presencial`. |
| `nota` | text | Condicional | Qué se habló. Obligatoria si no hay promesa. |
| `promesa_fecha` | date | No | Fecha en que el inquilino prometió pagar. |
| `creado_por` / `creado_por_nombre` | uuid / text | Auto | Quién lo anotó. |
| `creado_en` | timestamptz | Auto | Fecha y hora del registro. |

## Funciones, vistas y parámetros
| Objeto | Quién | Qué hace |
|---|---|---|
| `registrar_contacto(pago_id, medio, nota, promesa, fecha)` | Propietario, administrador | Anota un contacto sobre un cargo pendiente. Valida medio, fechas y que haya nota o promesa. |
| `borrar_contacto(id)` | Propietario (cualquiera); administrador (suyo, últimas 24 h) | Borra un contacto anotado por error. |
| `fn_mensaje_cobranza(pago_id, tipo)` | Propietario, administrador | Texto de WhatsApp (`recordatorio`, `vencido`, `promesa`) y teléfono con código de país. |
| `v_seguimiento_cobranza` | Propietario, administrador | `v_cobranza` + último contacto, promesa, `promesa_vencida`, `requiere_seguimiento`. |
| `v_contactos_cobranza` | Propietario, administrador | Historial de contactos por cargo. |
| `v_seguimiento_resumen` | Propietario, administrador | Una fila: vencidos, requieren seguimiento, promesas vencidas y vigentes, montos. |
| `v_consumo_medidor` | Propietario | Nuevas columnas `alerta` y `umbral_alerta` (parámetro `alerta_consumo_pct`). |
| `exportar_respaldo()` | Propietario | Incluye `cobranza_seguimiento`. |
Parámetros nuevos: `dias_entre_contactos` (7), `dias_max_promesa` (30), `codigo_pais_whatsapp` (52).

# Fase 3 · Cierre de año (`09_cierre_anio.sql`)

## Tabla `cierres_anio` (solo propietario)
| Columna | Tipo | Obligatorio | Descripción |
|---|---|---|---|
| `id` | bigint | Sí | Identificador interno. |
| `anio` | integer | Sí | Año cerrado (único). |
| `cerrado_en` | timestamptz | Auto | Fecha y hora del cierre. |
| `cerrado_por` | uuid | Auto | Quién cerró el año. |
| `resumen` | jsonb | Sí | Foto del año al cerrar (misma estructura que `fn_resumen_anio`). |

## Funciones y vistas
| Objeto | Quién | Qué hace |
|---|---|---|
| `fn_resumen_anio(anio)` | Propietario | Resumen del año: meses, totales, gasto por categoría, cargos pendientes, verificación para cerrar y Pronto Pago del año siguiente. Si el año está cerrado devuelve su foto y avisa si se cobró algo después. |
| `cerrar_anio(anio)` | Propietario | Cierra el año si ya terminó, todos sus meses están cerrados y el año anterior ya está cerrado. |
| `reabrir_anio(anio)` | Propietario | Reabre el año cerrado más reciente. |
| `v_estado_anios` | Propietario | Años del sistema: cerrado o no, meses cerrados y totales de la foto. |
| `exportar_respaldo()` | Propietario | Incluye `cierres_anio`. |
Regla: en un año cerrado no se modifican cargos ni cobros ya registrados; sí se puede cobrar un cargo que seguía pendiente y volver a cerrar el mes.

# Fase 3 · Revisión ligera (`10_revision_ligera.sql`)
> Actualización (diciembre 2026): la pantalla Revisión de la app se eliminó. `v_revision` no cambió; ahora la fila 4 alimenta el aviso y el botón Generar cargos en Cobranza, y las filas 1 y 2 se muestran como advertencias en Cierre de mes (solo propietario).
`v_revision` pasó de 9 a 3 controles, con los mismos números para que la pantalla no cambie: **1** renta contra vigencia (solo el mes en curso y los 2 anteriores), **2** cuartos sin cargo el mes anterior y **4** cuartos sin cargo este mes (de él sale el botón Generar cargos). Se quitaron 3, 5, 6, 7, 8 y 9 porque otras pantallas ya los cubren. Si se vuelve a ejecutar `02_funciones_y_vistas.sql`, ejecutar `10` otra vez después.

# Operación protegida · OP01 (`OP01_restaurar_respaldo.sql`)
`restaurar_respaldo(p_respaldo jsonb, p_confirmar text default null)` devuelve un informe (sección, concepto, respaldo, base, resultado). **Solo para proyectos de prueba.** Solo el dueño de la base (`postgres`) puede ejecutarla; se niega a correr si la base ya tiene cuartos, inquilinos o pagos, salvo con la confirmación `'VACIAR Y RESTAURAR'`. Vacía y carga las 17 tablas del respaldo en orden de dependencias, omite las columnas calculadas (`cuartos.edificio`, `pagos.total`, `vigencias.total`) para que la base las recalcule, apaga los disparadores de usuario solo durante la carga, reajusta los contadores de id, deja vacías las referencias a usuarios que no existen (`cerrado_por`, `aprobado_por`) y anota una sola fila `respaldo / RESTAURAR` en la bitácora. No restaura cuentas de acceso, `perfiles`, `bitacora` ni `respaldos_log`. Si se agregan tablas al respaldo, hay que agregarlas a la lista de `restaurar_respaldo`.

# Operación protegida · OP02 (`OP02_registro_scripts.sql`)
- **`scripts_aplicados`** (`id`, `script`, `aplicado_en`, `nota`): registro de los scripts ejecutados en el proyecto. RLS: solo el propietario lee; se escribe únicamente desde el SQL Editor con `registrar_script(p_script, p_nota)`; `registrar_scripts_previos()` anota 01 a 10 una sola vez en el proyecto real. No va en el respaldo JSON.
- **`verificar_instalacion()`** devuelve (`control`, `resultado`, `detalle`): respaldo con las 17 tablas, RLS en todas las tablas, `anon` sin permisos, ningún disparador apagado, funciones principales presentes, `v_revision` con 3 controles y `v_consumo_medidor` con `alerta`. Solo el dueño de la base (postgres) puede ejecutarla.

# Pruebas repetibles (carpeta `pruebas/`)
No agregan tablas ni funciones al proyecto real. En la base de prueba local crean un esquema `pruebas` (tabla `pruebas.resultados` y funciones de ayuda) y simulan `auth.users` y los roles de Supabase. Las bases `habitaerp_pruebas` y `habitaerp_pruebas_destino` solo existen en tu PostgreSQL local. Ver `pruebas/LEEME.md`.

# OP07 · Recibo de pago por WhatsApp
No agrega tablas ni columnas.
## Funciones nuevas
| Función | Quién | Qué hace |
|---|---|---|
| `fn_mensaje_recibo(p_pago_id bigint)` → jsonb | propietario, administrador | Para un cargo **pagado** devuelve `{telefono, telefono_wa, mensaje}`. El mensaje trae cuarto, mes, renta, recargo (solo si hubo), descuento Pronto Pago (solo si hubo), total, fecha y método. Primer mes con prorrateo: "Renta del mes (proporcional)"; último mes con monto de salida: "Monto del último mes". Con un cargo pendiente da error. Sin folio. |
| `_dinero_recibo(numeric)` → text | interna | Formato de dinero del recibo ($2,500 o $2,500.50). |
