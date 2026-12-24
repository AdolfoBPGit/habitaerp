# HabitaERP · contexto del proyecto para Claude Code

PWA de control de rentas de cuartos para estudiantes, en uno o más edificios con pisos (crece con el tiempo: el número de cuartos y edificios sale de la base, nunca es un dato fijo en la app). La usan el propietario (Adolfo) y, a futuro, un administrador. Idioma de la app, mensajes y comentarios: **español de México**.

## Arquitectura
- **Frontend:** HTML + CSS + JavaScript **sin framework y sin paso de compilación** (archivos estáticos en la raíz). Se publica en **GitHub Pages**, en un repositorio **público**.
- **Backend:** Supabase (PostgreSQL + Auth). Cliente `@supabase/supabase-js` 2.45.4 desde CDN (jsdelivr). Credenciales públicas en `config.js` (URL y publishable key).
- **Los scripts SQL viven en otra carpeta (`habitaerp-fase0/sql`) y los ejecuta el propietario a mano en el SQL Editor de Supabase.** Este repositorio NO los contiene.

## Reglas de oro (no romperlas)
1. **La lógica de negocio vive en la base de datos** (vistas y funciones). La app solo muestra y captura. No recalcules recargos, descuentos, vigencias ni cierres en JavaScript.
2. **Todo dato que venga de la base se escapa con `esc()` antes de ponerlo en HTML.** Nunca uses `innerHTML` con texto sin escapar.
3. **Fechas como texto `YYYY-MM-DD`.** No uses `new Date('YYYY-MM-DD')` para mostrar fechas (corre un día por la zona horaria). Usa las utilidades de `app.js` (`mesAnio`, `fechaCorta`, `hoyISO`).
4. **Nunca** pongas en el repositorio llaves `secret` / `service_role`, datos reales de inquilinos, ni scripts `*_PRIVADO.sql`, respaldos `.json` o `.xlsx`.
5. **Código comentado en español** en las partes importantes: qué hace, de dónde salen los datos y qué regla aplica. Mantén ese estilo.
6. Si cambias `app.js`, `styles.css`, `index.html` o `ayuda.js`, **sube `VERSION` en `sw.js`** para que los celulares tomen la versión nueva.
7. Mobile-first (se usa en Android y laptop), con tema claro/oscuro. Botones de al menos 44 px de alto.
8. Si falta una vista, función o permiso en la base, **no lo simules en la app**: dilo y pide al propietario el script SQL (se diseña en el chat de Claude).
9. **Límite de 1,000 filas por consulta** (ajuste "Max rows" de la API de Supabase; corta sin avisar). Toda consulta nueva debe **filtrar** (por mes, año, cuarto, cargo…) **o leer una vista de una fila por periodo** (`v_estado_meses`, `v_metricas_mensuales`…); nunca leer una tabla o vista completa que crezca con los cargos. Toda consulta que lea una lista se envuelve en `conLimite(consulta, "etiqueta")` de `app.js`: si llegan 1,000 filas avisa en pantalla y deja el detalle en la consola. No se sube el límite de la API ni se usa plan de pago; `.range()` solo si no queda otra opción.
   - Aplicado en diciembre 2026: Pagos lee sus meses de `v_estado_meses`; Gastos ofrece "Últimos 24 meses" en lugar del historial completo; Consumo trae solo los últimos 24 meses (promedio previo y alerta no cambian: la vista los calcula sobre todo el historial antes del filtro). Inquilinos (`v_estancias`) y Depósitos (`v_depositos`) siguen sin filtro (≈45 filas por año) y quedan vigilados por `conLimite`.
10. **Sin push ni merge por cuenta propia:** se trabaja en una rama, se prueba con datos simulados y se entrega la lista de archivos, las pruebas y el mensaje de commit. El commit, el push y la unión a `main` solo con permiso explícito del propietario. Los `Prompt_*.md` nunca se suben. No se toca `config.js` ni llaves; sin dependencias nuevas; el repositorio es público: sin datos personales.

## Presentación (acordado en diciembre 2026)
- Los periodos se muestran con **mes completo** y "de" antes del año ("diciembre de 2026") en Cobranza, Registrar pago, Pagos, Cierre de mes, Adelantar pago y Pronto Pago. Se arma solo con `mesCompleto()` de `app.js` (no escribas el mes a mano). Las gráficas y las tablas anchas conservan el mes abreviado por espacio ("dic 2026", `mesAnio()`).
- **Singular y plural:** todo texto con un número usa `plural(n, singular, plural)` de `app.js` (1 → singular; 0, 2 o más → plural), con la concordancia del sustantivo, el adjetivo o el verbo: `${n} ${plural(n, "cuarto ocupado", "cuartos ocupados")}`. **Nunca** escribas "(s)" ni "(es)" en textos nuevos.
- "Registrar pago" abre con el método **Transferencia** preseleccionado (el 97 % de los pagos); se puede cambiar. Al editar un pago ya guardado se conserva su método.
- La tarjeta "Pendientes" de Cobranza muestra la cantidad de cargos y el monto total a la fecha de hoy con recargo incluido (suma de lo que muestra cada tarjeta).

## Archivos
`index.html` (estructura) · `app.js` (login, consultas, captura) · `ayuda.js` (textos de la pantalla Ayuda) · `styles.css` · `config.js` · `sw.js` y `manifest.webmanifest` (instalación y arranque) · `icons/` · `docs/`: `HabitaERP_Reglas_de_Negocio.docx` y `HabitaERP Guia del administrador.pdf` (los actualiza y sube el propietario) · `README.md` y `DICCIONARIO_DE_DATOS.md`.

## Roles
- **propietario:** todo (gastos, cambio de renta, cierres, respaldo, parámetros, bitácora). Entra con verificación en dos pasos obligatoria (ver "Seguridad").
- **administrador:** cobranza, pagos, adelantar pago, alta de inquilinos, salidas, cambio de cuarto y depósitos (sin liquidar). No ve gastos ni utilidad, ni las pantallas Actividad, Parámetros y Administrar cuartos (cuartos y medidores), que son solo del propietario.
La app obtiene el rol con `rpc("rol_actual")` y debe ocultar lo que el rol no puede usar (la base lo impide de todos modos).

## Contrato con la base de datos (Fase 1 · ya en uso)
Vistas: `v_cobranza` (desde Fase 3 la pantalla usa `v_seguimiento_cobranza`), `v_pagos`, `v_vigencia_actual`, `v_resumen_cobranza`, `v_revision` (3 controles desde `10_revision_ligera.sql`; se muestran en Cobranza y Cierre de mes, ya no hay pantalla Revisión). Tabla: `metodos_pago`.
Funciones: `rol_actual()`, `registrar_pago(p_cuarto, p_periodo, p_fecha, p_metodo, p_pago_id)` (`p_pago_id` opcional; obligatorio en la práctica si hay relevo de inquilinos, ver Fase 2), `generar_cargos(p_periodo)`.
Nota: `v_cobranza` tiene la columna nueva `pago_id` (al final) desde `06_fase2.sql`.

## Contrato con la base de datos (Fase 2 · requiere `06_fase2.sql` ya ejecutado)

### Inquilinos y cuartos
| Uso | Llamada | Quién | Notas |
|---|---|---|---|
| Alta de inquilino | `rpc("alta_inquilino", {p_cuarto, p_nombre, p_telefono, p_inicio, p_renta_base, p_refrigerador, p_internet_adicional, p_deposito, p_primer_mes, p_monto_primer_mes, p_pronto_pago_previo, p_notas})` | prop. y admin | Crea inquilino + estancia + vigencia **+ el primer cargo**. Si `p_inicio` es después del día 1, el primer cargo es el **prorrateo** de los días que quedan del mes (contando el de llegada) y **sin recargo**; `p_monto_primer_mes` permite sobrescribir el monto. Si llega el día 1, o `p_primer_mes` es un mes posterior, el primer cargo es la renta completa con recargo normal. Obligatorios: los 5 primeros. Devuelve `{inquilino_id, estancia_id, vigencia_id, primer_mes, cargo_id, monto_primer_cargo}`. Los meses siguientes se generan con "Generar cargos". |
| Vista previa del prorrateo | `rpc("fn_prorrateo_ingreso", {p_total, p_inicio})` → número | prop. y admin | Úsala para mostrar "Primer cargo: $X" en el formulario antes de guardar (p_total = renta + refrigerador + internet). No lo calcules en JS. |
| Salida de inquilino | `rpc("registrar_salida", {p_cuarto, p_fecha_salida, p_monto_ultimo_mes, p_ultimo_mes})` | prop. y admin | **`p_monto_ultimo_mes` es obligatorio** (el formulario debe pedirlo siempre): importe a cobrar del mes de salida. `0` = ese mes no se cobra (el último mes cobrado pasa a ser el anterior y el cuarto queda libre ese mes). Si el cargo de ese mes ya está pagado, el monto no se aplica. Devuelve `{estancia_id, ultimo_mes_cobrado, monto_ultimo_mes, ultimo_mes_ya_pagado, cargos_eliminados}`; si `ultimo_mes_ya_pagado` es true, avisar al usuario. Pedir confirmación antes. |
| Cambio de renta | `rpc("cambiar_renta", {p_cuarto, p_desde, p_renta_base, p_refrigerador, p_internet_adicional, p_motivo})` | solo propietario | `p_desde` = primer mes con la nueva renta (se normaliza al día 1). Refrigerador/internet en `null` conservan el valor actual. |
| Historial de estancias | `from("v_estancias")` | prop. y admin | Columnas: `estancia_id, cuarto, inquilino_id, inquilino, telefono, inicio, fin, deposito, pronto_pago_previo, notas, estado ('Vigente'/'Terminada'), meses_estancia`. |
| Editar teléfono, notas, depósito | `update` directo a `inquilinos` / `estancias` | prop. y admin | El teléfono se valida a 10 dígitos en la base (acepta 52, espacios y guiones). |
Los errores de estas funciones traen mensajes claros en español: muéstralos tal cual con `falla(error)`.
**Relevo en el mismo mes (frecuente):** un cuarto puede tener dos inquilinos en un mismo mes (sale uno el 15, entra otro el 20). Cada uno tiene su propia estancia y **su propio cargo** ese mes. Consecuencias para la app:
- `v_cobranza` puede traer **dos filas del mismo cuarto y periodo**, cada una con su nombre, teléfono y `pago_id`. Mostrarlas como cargos separados.
- Para pagar, **siempre** llamar `rpc("registrar_pago", {p_cuarto, p_periodo, p_fecha, p_metodo, p_pago_id})` con el `pago_id` del cargo (en `v_pagos` es la columna `id`). Sin `p_pago_id` solo funciona si hay un único cargo pendiente en ese cuarto y mes; si hay dos, la base responde con un error pidiendo elegir.
- Nunca identificar un cargo solo por `cuarto + periodo`; usar `pago_id` / `id`.
- `v_vigencia_actual` sigue teniendo una fila por cuarto (el inquilino más reciente). Su columna nueva `fin_estancia` trae la fecha de salida cuando el inquilino ya salió pero su último mes aún corre: mostrar "Salió el …".
- `v_pagos` trae `estancia_id` (al final).
- El alta sobre un cuarto cuyo inquilino anterior sale el mismo mes **funciona**: no hay que cambiar el primer mes de cobro.
`v_pagos` tiene ahora la columna `ajuste` (`null` = cargo normal; con texto = importe ajustado a propósito: `Prorrateo de ingreso` o `Ajuste por salida`). Mostrar una etiqueta cuando tenga valor.

### Gastos (solo propietario)
| Uso | Llamada |
|---|---|
| Lista | `from("v_gastos")` → `id, fecha, periodo_inicio, periodo_fin, meses, categoria, tipo, concepto, medidor, cuarto, proveedor, metodo, monto, monto_mensual, consumo, comprobante, promedio_previo, variacion, alerta` |
| Alta / edición / borrado | `insert` / `update` / `delete` directo a `gastos` (campos: `fecha, periodo_inicio, periodo_fin, categoria, concepto, medidor, cuarto, proveedor, monto, metodo, consumo, comprobante`) |
| Aviso previo de duplicado | `rpc("fn_gasto_duplicado", {p_categoria, p_medidor, p_periodo_inicio})` → id o `null` |
| Catálogos | `from("categorias_gasto")` (`nombre, tipo`), `from("medidores")` (`codigo, edificio`) |
| Categorías | `insert` / `update` / `delete` directo a `categorias_gasto` (solo propietario) |
Reglas (las hace cumplir la base; la app solo avisa antes y muestra el mensaje de error con `falla(error)`):
- `periodo_inicio` y `periodo_fin` son día 1; `periodo_fin` `null` = solo ese mes; `monto > 0`. Un recibo de varios meses se reparte en partes iguales, para **cualquier** categoría: el formulario pide "mes inicial" y "mes final".
- `Luz` exige medidor. Pedir `consumo` en kWh (opcional) para calcular el costo por kWh.
- **Duplicados bloqueados** solo para `Luz` (mismo medidor), `Agua` e `Internet`: un gasto por categoría, medidor y `periodo_inicio`. Antes de guardar, llama a `fn_gasto_duplicado`; si devuelve id, avisa y ofrece **editar el existente** (no hay opción de continuar). Las demás categorías pueden repetirse. Los traslapes de meses NO se bloquean.
- **Mes cerrado:** un gasto no se crea, edita ni borra si alguno de los meses que cubre está cerrado. Para evitar el error, la app puede deshabilitar editar/borrar cuando `v_estado_meses.cerrado` sea true para esos meses; la base lo impide de todos modos.
- `cuarto` opcional (gasto de un cuarto específico). `comprobante` es solo una casilla de sí/no, **decisión definitiva: no habrá fotos de comprobantes**.
- **Categorías:** el propietario puede crear y editar nombre y tipo (`Operativo` resta a la utilidad; `Inversión` no). `Luz`, `Agua` e `Internet` son de sistema: no se renombran ni se borran. No se borra una categoría con gastos. No se renombra ni cambia de tipo una categoría con gastos en meses cerrados. Al renombrar, los gastos la siguen solos. Deshabilita esas acciones en la interfaz cuando se pueda y muestra el mensaje de la base si falla.
- El umbral de alerta de consumo es el parámetro `alerta_consumo_pct` (**30 %**); la app usa la columna `alerta` de `v_gastos`, no recalcula.

### Medidores y consumo
`from("v_consumo_medidor")` → `mes, categoria ('Luz','Agua','Internet'), medidor ('General' para agua e internet), monto, consumo, costo_unitario, cuartos_atendidos (solo luz), promedio_previo, variacion, alerta, umbral_alerta` (las dos últimas desde `08_cobranza_seguimiento.sql`). `promedio_previo` y `variacion` se calculan **solo sobre el monto en pesos**. Marcar en rojo cuando `alerta` sea true; **no** comparar contra un porcentaje fijo en JS: el umbral es el parámetro `alerta_consumo_pct` y llega en `umbral_alerta`. No hay captura de lecturas de medidor: solo el recibo con su consumo.

### Cierre y reapertura de mes (solo propietario)
- `from("v_estado_meses")` → `periodo, cargos, pagados, pendientes, pagos_sin_cerrar, cerrado, cerrado_en, recomendado_cerrar`.
- `from("v_cierres")` → `periodo, cerrado_en, cerrado_por, pagos_cerrados, pagos_pendientes, renta_facturada, renta_cobrada, recargos_cobrados, gastos_operativos, inversiones, utilidad_operativa, retenciones_deposito` (la "foto financiera" del cierre; solo el propietario ve el dinero).
- `rpc("cerrar_mes", {p_periodo})` y `rpc("reabrir_mes", {p_periodo})`. Siempre con confirmación. **El cierre es manual:** mostrar un recordatorio cuando haya meses terminados con `recomendado_cerrar` true; no ofrecer cerrar el mes en curso sin advertir que aún no termina. Reabrir debe advertir que es para corregir y volver a cerrar; al reabrir se borra la foto y al cerrar de nuevo se regenera.
- En un mes cerrado: no se crean cargos nuevos, no se editan ni borran los pagos ya cobrados, no se crean/editan/borran gastos que cubran ese mes. **Un cargo pendiente de un mes cerrado sí se puede cobrar** (registrar_pago); después `recomendado_cerrar` vuelve a ser true y el propietario vuelve a cerrar.
- Comparar en pantalla la foto contra los números actuales ayuda a detectar cambios posteriores al cierre.

### Pronto Pago (el propietario confirma la lista)
El descuento **ya no se aplica solo**: solo lo reciben los inquilinos aprobados por el propietario.
- `rpc("fn_pronto_pago_panel", {p_anio})` (sin parámetro = próximo enero) → una fila por cuarto: `cuarto, inquilino, inicio, cumple_antiguedad, ventana_inicio, meses (12 símbolos), a_tiempo, tarde, por_completar, estado, perdio_en, descuento, aprobado, aprobado_en, monto_aprobado`. Es la fuente de la pantalla.
- Símbolos de `meses`: ✔ a tiempo · ✘ tarde · ? sin registro · … pendiente a tiempo · · futuro · — antes de llegar.
- Estados: `Elegible`, `Perdió`, `Incompleto`, `No aplica (antigüedad)`.
- `rpc("fn_pronto_pago_resumen", {p_anio})` → `{anio, elegibles, perdieron, incompletos, no_aplica, monto_confirmado, monto_potencial, aprobados, monto_aprobado}`.
- **Confirmar:** `rpc("aprobar_pronto_pago", {p_anio})` (solo propietario) aprueba a todos los `Elegible`. Devuelve `{anio, nuevos, total_aprobados, monto_total, ya_pagados}`. Si `ya_pagados` no está vacío, mostrar esos cuartos: pagaron enero **antes** de aprobarse y ese pago ya salió sin descuento (compensar a mano). Pedir confirmación antes de aprobar.
- **Retirar:** `rpc("retirar_pronto_pago", {p_anio, p_cuarto})` (solo propietario). Falla si el cargo de enero ya se cobró con descuento. Aviso para el usuario: si se vuelve a confirmar la lista, los Elegibles retirados regresan.
- El descuento aprobado aparece en `v_pagos.descuento_actual` / `total_actual` del cargo de enero (cobranza lo muestra) y queda fijo al registrar el pago. Tabla de lectura: `pronto_pago_aprobados` (`anio, estancia_id, cuarto, monto, aprobado_por, aprobado_en`; la leen propietario y administrador; solo se escribe con las dos funciones).
- **Regla:** un cambio de cuarto **NO reinicia la antigüedad** y los pagos de la persona en todos sus cuartos cuentan para el Pronto Pago. La base ya lo cumple (`fn_pronto_pago` cuenta por persona). En el mes del cambio cuenta el cargo del cuarto que tenía al empezar el mes; el prorrateo del cuarto nuevo no cuenta. Un descuento ya aprobado sigue a la persona al cuarto nuevo. Para cambiar de cuarto usa **solo** `cambiar_cuarto` (ver abajo); nunca simules el cambio con salida + alta.

### Cambio de cuarto (propietario y administrador · Fase 3)
`rpc("cambiar_cuarto", {p_cuarto_origen, p_cuarto_destino, p_fecha_cambio, p_monto_ultimo_mes, p_renta_base, p_refrigerador, p_internet_adicional, p_monto_primer_mes, p_notas})` → `{inquilino_id, estancia_origen, estancia_destino, vigencia_id, primer_mes, cargo_id, monto_primer_cargo, ultimo_mes_cobrado_origen, ultimo_mes_ya_pagado, cargos_eliminados}`.
- Obligatorios: `p_cuarto_origen`, `p_cuarto_destino` (debe estar libre y activo), `p_fecha_cambio`, `p_monto_ultimo_mes` (**siempre se pide**: lo que se cobra del último mes en el cuarto que deja, como en una salida; `0` = ese mes no se cobra) y `p_renta_base` del cuarto nuevo. Opcionales: `p_refrigerador`, `p_internet_adicional` (0 por omisión), `p_monto_primer_mes`, `p_notas`.
- Formulario: el cuarto nuevo trae **su propia renta, refrigerador e internet** (no se copian del anterior). Vista previa "Primer cargo en el cuarto nuevo: $X" con `fn_prorrateo_ingreso({p_total: renta+refrigerador+internet, p_inicio: fecha})`; `p_monto_primer_mes` permite sobrescribirlo. No lo calcules en JavaScript.
- Si `ultimo_mes_ya_pagado` es `true`, avisar: el cargo del cuarto anterior ya estaba pagado completo y no se tocó; **no hay saldos a favor**, el ajuste lo hace el usuario a mano (por ejemplo bajando `p_monto_primer_mes`). Pedir confirmación antes de guardar.
- Es todo o nada: si algo falla no se cambia nada. Muestra el mensaje de la base.
- Sigue a la persona: depósito, antigüedad, historial de Pronto Pago y descuento ya aprobado. En el mes del cambio, Cobranza muestra dos cargos de la misma persona (cuarto anterior y cuarto nuevo): son correctos.
- Acción en la pestaña Cuartos del cuarto ocupado: "Cambiar de cuarto".

### Depósitos (Fase 3)
El depósito es de la **persona** (se mueve con ella). Ya no se maneja solo como número en la estancia.
| Uso | Llamada | Quién |
|---|---|---|
| Lista | `from("v_depositos")` → `deposito_id, inquilino_id, inquilino, telefono, cuarto, inicio, fecha_salida, ya_salio, monto_recibido, fecha_recibido, estado, fecha_liquidacion, devuelto, retenido, metodo_devolucion, concepto_retencion, notas, pendiente_liquidar` | prop. y admin |
| Registrar o corregir lo recibido | `rpc("registrar_deposito", {p_inquilino_id, p_monto, p_fecha})` | prop. y admin (solo mientras esté `Retenido`) |
| Liquidar al salir | `rpc("liquidar_deposito", {p_inquilino_id, p_fecha, p_devuelto, p_retenido, p_metodo, p_concepto, p_notas})` | **solo propietario** |
| Deshacer liquidación | `rpc("reabrir_deposito", {p_inquilino_id})` | solo propietario |
Reglas (las aplica la base; muestra sus mensajes):
- Estados: `Retenido` (en guarda), `Devuelto` (se devolvió todo o parte, con o sin deducciones) y `Aplicado` (se quedó completo por deducciones).
- `p_devuelto + p_retenido` debe ser igual al monto recibido. Si hay retención, el **concepto es obligatorio**; si hay devolución, el **método** (nombres de `metodos_pago`).
- Solo se liquida si el inquilino ya salió. El monto de depósito varía por inquilino (no asumas un mes de renta).
- El depósito **no suma a la utilidad**. Lo retenido entra como ingreso del mes de la liquidación (columna `retenciones_deposito`); por eso no se liquida con retención en un mes cerrado.
- Pantalla sugerida: sección "Depósitos" con filtro "Pendientes de liquidar" (`pendiente_liquidar`). En el formulario de alta y en la edición de la estancia, el depósito puede seguir capturándose con `p_deposito` / `update estancias.deposito`: la base lo sincroniza con la tabla de depósitos.
- La utilidad (gráficas y cierre) ahora es: `renta_cobrada + recargos_cobrados + retenciones_deposito − gastos_operativos`.

### Seguimiento de cobranza (propietario y administrador · Fase 3 · requiere `08_cobranza_seguimiento.sql`)
El seguimiento se anota sobre el **cargo** (`pago_id`), no sobre el cuarto: en un relevo cada inquilino tiene el suyo.
| Uso | Llamada |
|---|---|
| Lista de Cobranza con seguimiento | `from("v_seguimiento_cobranza")`: **todas** las columnas de `v_cobranza` + `contactos, ultimo_contacto, ultimo_medio, ultima_nota, promesa_fecha, promesa_vencida, dias_desde_contacto, requiere_seguimiento`. La pantalla Cobranza debe leer esta vista en lugar de `v_cobranza`. |
| Encabezado | `from("v_seguimiento_resumen")` (una fila): `vencidos, requieren_seguimiento, promesas_vencidas, promesas_vigentes, monto_vencido, monto_requiere_seguimiento` |
| Historial de un cargo | `from("v_contactos_cobranza").eq("pago_id", id)` → `id, pago_id, cuarto, periodo, inquilino, fecha_contacto, medio, nota, promesa_fecha, registrado_por, creado_en, cargo_pagado` |
| Anotar contacto | `rpc("registrar_contacto", {p_pago_id, p_medio, p_nota, p_promesa, p_fecha})` (`p_medio`: `WhatsApp`, `Llamada` o `Presencial`; `p_fecha` por omisión hoy) |
| Borrar contacto | `rpc("borrar_contacto", {p_id})` |
| Mensaje de WhatsApp | `rpc("fn_mensaje_cobranza", {p_pago_id, p_tipo})` → `{tipo, telefono, telefono_wa, mensaje}` (`p_tipo` opcional: `recordatorio`, `vencido`, `promesa`; sin tipo la base elige) |
Reglas (las aplica la base; muestra sus mensajes con `falla(error)`):
- Un contacto necesita **nota o fecha de promesa**. La fecha no puede ser futura ni anterior al mes del cargo; la promesa no puede ser anterior al contacto ni pasar de 30 días (`dias_max_promesa`). Solo cargos pendientes de mes en curso o anterior.
- **La promesa vigente es la del último contacto**: si el último contacto no trae promesa, no hay promesa. `promesa_vencida` = la promesa ya pasó y el cargo sigue sin pagar.
- `requiere_seguimiento` lo calcula la base: cargo `Vencido` y (promesa vencida, o sin promesa vigente y sin contacto en los últimos 7 días, `dias_entre_contactos`). Con promesa de hoy o futura no requiere. Marca estas filas y ordénalas arriba; **no recalcules** esto en JavaScript.
- Cobranza muestra por cargo: medio y fecha del último contacto, "Promesa: dd mmm" y una etiqueta roja "Promesa vencida". Detalle del cargo: historial + botón "Anotar contacto" + botón "WhatsApp".
- **WhatsApp:** abre `https://wa.me/${telefono_wa}?text=${encodeURIComponent(mensaje)}`. Si `telefono_wa` es `null`, avisa que falta un teléfono válido y deja copiar el mensaje. Permite elegir el tipo de mensaje y **editar el texto antes de abrir WhatsApp**. Tras abrirlo, ofrece "Anotar contacto" con medio WhatsApp ya elegido. La app nunca envía nada sola.
- Borrar: el propietario cualquier contacto; el administrador solo uno suyo de las últimas 24 horas (oculta el botón cuando no aplique, la base lo impide).
- Un cargo pagado sale de la lista; su historial se conserva y sigue visible en `v_contactos_cobranza` (`cargo_pagado`).
- El respaldo incluye la tabla `cobranza_seguimiento`.

### Recibo de pago por WhatsApp (propietario y administrador · requiere `OP07_recibo_whatsapp.sql`)
`rpc("fn_mensaje_recibo", {p_pago_id})` → `{mensaje, telefono, telefono_wa}`. Solo cargos **ya pagados** (si no, la base responde con un error en español: muéstralo con `falla(error)`).
- **El texto lo arma la base:** la app no lo construye, no lo edita, no lo guarda en `localStorage` ni lo escribe en consola. Sin folio ni numeración propia.
- **Panel "Pago registrado"** (`panelPagoRegistrado` en `app.js`): aparece al guardar con éxito en **Registrar pago**, venga de Cobranza o de Pagos (los dos usan `modalPago`; no hay otro lugar donde se registren pagos). Muestra cuarto, mes y **total pagado** (`total` de la fila que devuelve `registrar_pago`, con su `id`, `fecha_pago` y `metodo`), más los botones "Enviar recibo por WhatsApp" y "Cerrar". **No se cierra solo**: ni al refrescarse la lista por detrás ni con Esc; solo con "Cerrar". El aviso "Pago de … registrado" sigue igual.
  - Al abrir el panel se llama `fn_mensaje_recibo` con el `id` del pago: si `telefono_wa` es `null`, el panel avisa "Este inquilino no tiene un teléfono válido registrado" y deja solo "Cerrar"; si la base da error, muestra su mensaje.
- **Reenviar desde Pagos:** botón "Enviar recibo" (clase `btn wa`) solo en cargos **pagados de meses no cerrados** (`v_pagos.cerrado = false`). En pendientes y en meses cerrados no aparece.
- Abre `wa.me` con el ayudante `abrirWhatsApp(telefono_wa, mensaje)` de `app.js` (el mismo de los mensajes de cobro). Si `telefono_wa` es `null`, no abre WhatsApp y avisa que falta un teléfono válido.

### Resumen de la Fase 4 (vigente desde diciembre 2026 · scripts 11 a 15 y OP07)
Funciones de la base que usa la app y quién puede llamarlas (los errores se muestran tal cual):
| Función | Quién | Para qué |
|---|---|---|
| `fn_actividad`, `fn_actividad_usuarios` | solo propietario | Pantalla Actividad (bitácora en frases, 50 por página) y su filtro de usuario |
| `fn_siguiente_codigo_cuarto`, `crear_cuartos`, `editar_cuarto`, `eliminar_cuarto` | solo propietario | Administrar cuartos: alta de uno o varios, edición solo de lo que cambió, borrar sin historia |
| `crear_medidor`, `editar_medidor`, `eliminar_medidor`, `asignar_medidor` | solo propietario | Administrar cuartos › Medidores |
| `registrar_pago_adelantado` | propietario y administrador | Adelantar pago (solo el mes siguiente) |
| `fn_mensaje_recibo` | propietario y administrador | Recibo de pago por WhatsApp (el texto lo arma la base) |
| `ultimo_respaldo` | propietario (al administrador le llega `recordar = false`) | Único recordatorio de respaldo: el mensual |

Vistas de la Fase 4: `v_edificios_pisos`, `v_cuartos_gestion`, `v_medidores_gestion`, `v_pagos_adelantables`, `v_resumen_cobranza_ed`, `v_metricas_mensuales_ed` y `v_gastos_mensual_ed` (solo propietario). Las vistas de listas traen `edificio` y `piso` al final: `v_pagos`, `v_cobranza`, `v_estancias`, `v_depositos`, `v_vigencia_actual` (más `existe_desde`); `v_gastos` y `v_consumo_medidor` solo `edificio` (vacío = gasto general) y `v_gastos.piso` cuando el gasto es de un cuarto. `v_seguimiento_cobranza` **no** las trae.

Reglas que la app respeta:
- El filtro de edificio y piso **siempre abre en "Todos"**, vuelve a Todos al cambiar de pantalla y no se guarda en el navegador.
- Con filtro activo **no se muestran utilidad ni gastos generales** (no se reparten por edificio); los **porcentajes se recalculan con las sumas** (nunca se promedian).
- Los cuartos **"Por abrir"** (`existe_desde` futura) no salen en ningún selector. **El código del cuarto no lleva el piso** (letra del edificio + dos dígitos).
- El edificio y el número de cuartos salen de la base: nunca un total fijo ni una lista fija de edificios en la app.
- El recordatorio de respaldo es **solo el mensual** y sale de `ultimo_respaldo().recordar`, sin plazo en el código.
- Pantallas solo del propietario: **Actividad**, **Parámetros** (script 16) y **Administrar cuartos** (cuartos y medidores). **Adelantar pago** lo usan ambos roles.

### Actividad y edificios (Fase 4 · 4.1 y 4.2 · requiere `11_fase4_actividad_y_edificios.sql`)
- **Actividad** (menú Más, **solo propietario**; `vistaActividad` en `app.js`, con la misma guarda de rol que las demás pantallas del propietario): la bitácora en frases. **No se lee la tabla `bitacora` directamente.**
  - `rpc("fn_actividad", {p_desde, p_hasta, p_usuario, p_tabla, p_limite, p_desplazar})` → `fecha, fecha_texto (ya en hora de México), usuario_id, usuario_nombre, rol, tabla, operacion, descripcion, cuarto, inquilino, eventos, total_lineas`. Fechas `YYYY-MM-DD` de México, ambas incluidas. `p_limite` siempre **50**; "Cargar más" pide `p_desplazar` = filas ya cargadas y las agrega. Si la base responde "Solo el propietario…", se muestra tal cual.
  - `rpc("fn_actividad_usuarios")` → `usuario_id, nombre, rol` para el filtro Usuario.
  - Filtros: Desde/Hasta (últimos 30 días por omisión), Usuario, Qué (`p_tabla`: pagos, vigencias, gastos, inquilinos, estancias, cuartos, edificios, categorias_gasto, cierres_mes, pronto_pago_aprobados, depositos, cobranza_seguimiento, cierres_anio, parametros). Solo lectura. `descripcion`, `cuarto`, `inquilino` y `usuario_nombre` son texto escrito por personas: siempre con `esc()`.
- **Edificios y pisos** (Cuartos, ambos roles, solo consulta): bloque leído de `from("v_edificios_pisos")` → `edificio, edificio_nombre, piso, piso_nombre, cuartos, ocupados, vacios, por_abrir, abre_el, primer_cuarto, ultimo_cuarto` (en el orden de la vista; "Por abrir" solo si es mayor que 0). `v_vigencia_actual` trae además `edificio, piso, existe_desde`; la lista de cuartos muestra el piso ("PB" / "Piso N"). Sin formularios de alta o edición de edificios ni cuartos (módulo 4.3).
- **Administrar cuartos** (Fase 4 · 4.3 · requiere `12_fase4_alta_cuartos.sql`; **solo propietario**; botón "Administrar cuartos" en Cuartos → `vistaGestionCuartos`, con la misma guarda de rol). Lista de `from("v_cuartos_gestion")` (`codigo, edificio, edificio_nombre, piso, piso_nombre, medidor, existe_desde, activo, notas, estado ('Ocupado','Vacío','Por abrir','Inactivo'), inquilino, tiene_historial`) agrupada por edificio y piso, con filtros de edificio y estado. Catálogos: `from("edificios")` (`codigo, nombre, activo, existe_desde`) y `from("medidores")`.
  - **Toda escritura por funciones** (nunca `insert`/`update`/`delete` directos a `cuartos`): `rpc("fn_siguiente_codigo_cuarto", {p_edificio})` → `'A11'` (precarga el número inicial); `rpc("crear_cuartos", {p_edificio, p_piso, p_numero_desde, p_numero_hasta, p_existe_desde, p_medidor, p_notas})` (todo o nada; `p_numero_hasta` null = uno; máximo 30 por lote; números 1 a 99; `p_existe_desde` obligatoria); `rpc("editar_cuarto", {p_codigo, p_cambios})` con **solo** las llaves que cambiaron (`piso`, `existe_desde`, `medidor`, `notas`, `activo`; sin cambios no se llama a la base); `rpc("eliminar_cuarto", {p_codigo})` solo si `tiene_historial` es false.
  - El código del cuarto es letra del edificio + dos dígitos y **no lleva el piso**. Medidor: solo los del mismo edificio o "Sin medidor" (crear medidores es el módulo 4.4). Los errores de la base se muestran tal cual dentro del formulario.
- **Medidores de luz** (Fase 4 · 4.4 · requiere `13_fase4_medidores.sql`; **solo propietario**; subpestaña "Medidores" de Administrar cuartos → `vistaGestionMedidores`, sección 6d de `app.js`). Lista de `from("v_medidores_gestion")` (`codigo, edificio, edificio_nombre, notas, cuartos` como "B11, B12", `num_cuartos, tiene_gastos, se_puede_eliminar`) agrupada por edificio, con aviso "Hay N cuartos sin medidor" (cuartos activos de `v_cuartos_gestion` con `medidor` nulo) que lleva a la lista de cuartos filtrada.
  - **Toda escritura por funciones** (nunca directo a `medidores` ni a `cuartos.medidor`): `rpc("crear_medidor", {p_codigo, p_edificio, p_notas})` (funciona aunque el edificio no tenga cuartos); `rpc("editar_medidor", {p_codigo, p_cambios})` con solo `edificio` y/o `notas` que cambiaron (edificio solo sin cuartos ni gastos); `rpc("eliminar_medidor", {p_codigo})` solo si `se_puede_eliminar`; `rpc("asignar_medidor", {p_medidor, p_cuartos})` (todo o nada; `p_medidor` null = quitar).
  - Asignar cuartos: casillas con los cuartos del mismo edificio por piso; deshabilitados los que tienen otro medidor y `tiene_historial`. Al guardar, primero `asignar_medidor(medidor, nuevos)` y, solo si salió bien, `asignar_medidor(null, desmarcados)`.
  - `cuarto_desde` / `cuarto_hasta` de `medidores` son solo referencia de los medidores originales: la app no los usa. Tras crear, editar o borrar medidores o cuartos se vacía `estado.catGastos` para que el formulario de gastos lea la tabla otra vez.
- **Vistas por edificio y piso** (Fase 4 · 4.5 · requiere `14_fase4_vistas_edificio.sql`; ambos roles en sus pantallas). Componente único en `app.js` sección 3c: `catalogoEdificios()` (tabla `edificios` activos con cuartos + pisos con `cuartos > 0` de `v_edificios_pisos`), `filtroEdHTML(cat, {soloEdificio})`, `activarFiltroEd(tab)`, `aplicarFiltroEd(consulta, {soloEdificio})` y `estado.filtroEd`.
  - Siempre abre en Todos; `irA` lo regresa a Todos al cambiar de pantalla (recargar la misma lo conserva); no se guarda en `localStorage`. Cambiar de edificio regresa el piso a Todos. Se oculta con un solo edificio y un solo piso. Con filtro activo muestra "Filtro: Edificio A · Piso 1" y "Quitar filtro".
  - Se filtra **en la consulta** (`.eq("edificio")`, `.eq("piso")`): `v_pagos`, `v_estancias`, `v_depositos`, `v_vigencia_actual`, `v_edificios_pisos`, `v_gastos` y `v_consumo_medidor` (las dos últimas solo por edificio; vacío = gasto general o medidor "General", solo con Todos). **`v_seguimiento_cobranza` no trae edificio ni piso** (se creó con `c.*` antes del script 14): Cobranza filtra con `.in("cuarto", …)` usando los códigos de la tabla `cuartos` del edificio/piso.
  - Con filtro, las tarjetas suman filas y recalculan los % con las sumas (`sumarResumenEd`): Cobranza del mes desde `v_resumen_cobranza_ed`; Vencidos, Requieren seguimiento y Promesas desde las filas filtradas (mismas definiciones que `v_seguimiento_resumen`). Gráficas usan `v_metricas_mensuales_ed` sumada por mes: ingresos (propietario), ocupación, cobranza y "Luz del edificio" (`v_gastos_mensual_ed`, solo propietario y solo sin piso); sin utilidad ni gastos generales y con la nota "Los gastos generales (agua, internet, etc.) son de todo el inmueble y no se reparten por edificio." Sin filtro todo es exactamente lo de antes. Nunca se promedian porcentajes.
  - Selectores de cuartos y medidores agrupados por edificio y piso (`opcionesCuartosAgrupadas`, `opcionesMedidoresAgrupadas`); los cuartos "Por abrir" (`existe_desde` futura) no aparecen en ningún selector.
- **Adelantar pago** (Fase 4 · 4.7 · requiere `15_fase4_pagos_adelantados.sql`; propietario y administrador). Pantalla `vistaAdelantos` (ruta `adelantos`, marca la pestaña Pagos; se abre con el botón "⏩ Adelantar pago" de Pagos y desde Más). Lista de `from("v_pagos_adelantables")` (`cuarto, edificio, piso, inquilino, telefono, estancia_id, periodo, renta, mes_actual_pagado, ya_adelantado, fecha_pago, pago_id, puede, motivo`) con el filtro de edificio y piso del 4.5, agrupada por edificio y piso, ordenada por cuarto, con buscador y resumen "N pueden adelantar · M ya adelantaron".
  - Estado por fila: `ya_adelantado` → "Pagado el …" (verde); `puede` → botón "Registrar pago adelantado"; si no → etiqueta gris con `motivo` tal cual. **La app no decide** mes, descuento ni si se puede: todo viene de la vista. Solo un mes por delante.
  - Hoja `modalAdelanto`: renta (de la lista), fecha (hoy por omisión; mínimo hoy − 31 días, máximo hoy) y método (mismo selector que el pago normal, Transferencia por omisión); en enero, nota "Si tiene Pronto Pago confirmado, el descuento se aplica al registrar". Confirmación con mes, cuarto, inquilino, renta, fecha y método. `rpc("registrar_pago_adelantado", {p_cuarto, p_fecha, p_metodo, p_estancia_id})` (`p_estancia_id` solo si el cuarto trae dos filas). Error → la hoja se queda abierta con el mensaje de la base. Éxito → aviso "Pago adelantado registrado", recarga y el mismo `panelPagoRegistrado` (recibo por WhatsApp con el `id` devuelto).
  - El adelanto queda pagado en el mes siguiente: no cambia Cobranza, Pagos ni métricas del mes en curso. Actividad lo muestra como "Registró el pago adelantado de …" (lo arma la base).
- El respaldo ya trae la tabla `edificios` (18 tablas). La pantalla Respaldo no enumera tablas a mano: arma el Excel con las claves que devuelve `exportar_respaldo()`.

### Cierre de año (solo propietario · Fase 3 · requiere `09_cierre_anio.sql`)
| Uso | Llamada |
|---|---|
| Lista de años | `from("v_estado_anios")` → `anio, cerrado, cerrado_en, meses_cerrados, ingresos, gastos_operativos, utilidad_operativa` |
| Resumen del año | `rpc("fn_resumen_anio", {p_anio})` → jsonb: `anio, cerrado, cerrado_en, meses[], totales{}, gasto_por_categoria[], cargos_pendientes{cargos, monto}, verificacion{}, pronto_pago_siguiente{}, depositos_pendientes, generado_en` (si está cerrado además `cobrado_despues_del_cierre` y `foto_desactualizada`) |
| Cerrar | `rpc("cerrar_anio", {p_anio})` → el mismo resumen ya cerrado + `respaldo` (`{fecha, dias, recordar}`) |
| Reabrir | `rpc("reabrir_anio", {p_anio})` (solo el año cerrado más reciente) |
- `meses[]`: `periodo, cerrado, cuartos_ocupados, cuartos_totales, ocupacion_pct, renta_facturada, renta_cobrada, recargos_cobrados, retenciones_deposito, pct_cobranza, gastos_operativos, inversiones, utilidad_operativa`. `totales`: `meses_con_datos, renta_facturada, renta_cobrada, recargos_cobrados, retenciones_deposito, ingresos, gastos_operativos, inversiones, utilidad_operativa, ocupacion_promedio, pct_cobranza`. `gasto_por_categoria[]`: `categoria, tipo, monto, pct_del_gasto`. `pronto_pago_siguiente` = `fn_pronto_pago_resumen(año+1)`.
- `verificacion`: `puede_cerrar`, `motivo` (texto listo para mostrar), `meses_faltantes[]`, `anio_terminado`, `anio_anterior_sin_cerrar`. **Solo se cierra cuando el año ya terminó** (desde el 1 de enero siguiente), **todos sus meses están cerrados** y el año anterior ya está cerrado. No lo recalcules en JavaScript: deshabilita "Cerrar año" cuando `puede_cerrar` sea false y muestra `motivo`.
- Pantalla "Resumen del año" (menú Más, solo propietario): selector de año, tarjetas con ingresos, gastos, utilidad, ocupación promedio y % de cobranza; tabla mes por mes; gasto por categoría; avisos de `cargos_pendientes` y `depositos_pendientes`. Botón "Descargar Excel del año": arma en el navegador con SheetJS (misma librería que el respaldo) un libro con hojas Resumen, Meses y Gasto por categoría a partir del jsonb; nunca al repositorio.
- Flujo "Cerrar año": confirmación → `cerrar_anio` → pantalla de éxito con 1) botón "Confirmar Pronto Pago de {año+1}" que lleva al panel de Pronto Pago (la base no lo aprueba sola), 2) ofrecer descargar el respaldo anual (JSON + Excel) y 3) aviso de depósitos pendientes si los hay.
- Un año cerrado no admite cambios en sus cargos ni cobros ya registrados (tampoco reabrir uno de sus meses). **Sí se puede cobrar un cargo que seguía pendiente** y volver a cerrar el mes; si pasa, `foto_desactualizada` es true: mostrar "Se cobraron $X después del cierre" y ofrecer reabrir el año y cerrarlo de nuevo para actualizar la foto.
- El respaldo incluye `cierres_anio`.

### Ayuda y guía del administrador (Fase 3)
- `ayuda.js` (raíz del repositorio) define `window.AYUDA = {version, secciones:[{id, titulo, icono, roles, bloques:[{tipo:"p"|"li"|"aviso", texto}]}]}`. Es **texto plano**: pintarlo siempre con `esc()`. No contiene datos reales.
- Pantalla "Ayuda" (menú Más, todos los roles): lista de secciones desplegables y un buscador que filtra por título y texto. Mostrar solo las secciones cuyo `roles` incluya el rol de `rol_actual()`. `p` = párrafo, `li` = viñeta, `aviso` = recuadro destacado con la etiqueta "Importante".
- `ayuda.js` se carga con `<script src="ayuda.js">` antes de `app.js` y se agrega a `SHELL` en `sw.js` para que funcione sin conexión.
- Si cambia una regla, el texto se actualiza en `ayuda.js` (y en el PDF `docs/HabitaERP Guia del administrador.pdf`); el contenido se pide en el chat de Claude, no se improvisa.

### Controles automáticos (antes pantalla "Revisión" · requiere `10_revision_ligera.sql`)
**La pantalla y la pestaña "Revisión" ya no existen.** Sus 3 controles se muestran donde se usan. La vista `v_revision` se conserva sin cambios y devuelve **solo 3 filas** (`n, control, hoja, tipo, resultado, estado`): `1` renta contra vigencia (mes en curso y 2 anteriores, tipo Error), `2` cuartos activos sin cargo el mes anterior (Error) y `4` cuartos activos sin cargo este mes (Aviso).
- **Cobranza (administrador y propietario):** si la fila `n = 4` tiene `resultado > 0`, mostrar arriba un aviso "N cuarto(s) sin cargo este mes" con el botón **Generar cargos** (`rpc("generar_cargos", {p_periodo})` con el primer día del mes en curso; pedir confirmación, refrescar la lista al terminar y no mostrar el aviso si `resultado = 0` o si la fila no existe). Consultar con `from("v_revision").select("*").eq("n", 4)`.
- **Cierre de mes (solo propietario):** arriba de la lista de meses, un bloque "Controles automáticos" con las filas `n = 1` y `n = 2` (`control`, `resultado`, `tipo`). Si `resultado > 0` se muestran como advertencia (Error en rojo); si es 0, ✅. **Son advertencias, no bloquean el cierre**: la base ya valida lo que debe impedir. Si el rol es administrador esta pantalla no existe, así que no se consultan.
- No agregues controles nuevos en JavaScript ni vuelvas a pedir vistas pesadas (`v_pagos` completa, `fn_pronto_pago`) para esto: fue lo que hacía lenta la antigua pantalla.
- Lo que se quitó antes vive en otras pantallas: meses sin cerrar → Cierre de mes (`recomendado_cerrar`); deudas antiguas → Cobranza (`requiere_seguimiento`); consumo anormal → Medidores (`alerta`); historial previo de Pronto Pago → panel de Pronto Pago (estado `Incompleto`); depósitos faltantes → Depósitos; cuartos vacíos → Cuartos. Si piden un aviso nuevo, hazlo en la pantalla correspondiente.
- Navegación: sin la pestaña Revisión quedan Cobranza, Pagos, Cuartos y Más. Una ruta o enlace antiguo a `revision` debe llevar a Cobranza.

### Alta de inquilinos
Los campos del formulario son los de `alta_inquilino` (arriba). **No agregar** contacto de emergencia, correo ni escuela. Para mover a un inquilino de cuarto usa `cambiar_cuarto` (siguiente sección).

### Gráficas
Cinco gráficas, últimos 12 meses (filtrar en la app; la lógica ya viene calculada):
1. Ingresos contra gastos y utilidad: `v_metricas_mensuales` (`renta_cobrada, recargos_cobrados, retenciones_deposito, gastos_operativos, utilidad_operativa`). Solo propietario.
2. Ocupación: `v_metricas_mensuales` (`cuartos_ocupados, cuartos_totales, ocupacion_pct`).
3. Cobranza: `v_metricas_mensuales` (`renta_facturada, renta_cobrada, pct_cobranza, vencido`).
4. Costo de luz por medidor y por kWh: `v_consumo_medidor` filtrando `categoria = 'Luz'` (`monto, consumo, costo_unitario`). Solo propietario.
5. Gasto por categoría: `from("v_gasto_por_categoria")` → `mes, categoria, tipo, monto`. Solo propietario.
`utilidad_operativa = renta_cobrada + recargos_cobrados + retenciones_deposito − gastos_operativos`. Para el administrador esas vistas de gastos llegan vacías o `null`: mostrar solo ocupación y cobranza (ocultar las otras tres).
Gráficas con SVG/canvas propios o una librería desde CDN con versión fija (cdnjs/jsdelivr), sin compilación.

### Respaldo (solo propietario)
- `rpc("exportar_respaldo")` → JSON con una clave por tabla (`app_config, metodos_pago, medidores, cuartos, parametros, categorias_gasto, inquilinos, estancias, vigencias, pagos, cierres_mes, cierres_mes_fin, gastos, pronto_pago_aprobados, depositos, cobranza_seguimiento, cierres_anio` y `generado_en`). Una sola llamada alimenta **dos descargas**:
  - `respaldo_AAAA-MM-DD.json` (Blob + enlace): es el que sirve para restaurar.
  - `respaldo_AAAA-MM-DD.xlsx`: un libro con una hoja por tabla, para abrir y consultar (no se usa para restaurar). Generarlo en el navegador con SheetJS (`xlsx`) desde CDN con versión fija (jsdelivr o cdnjs), sin compilación. Si la librería no carga, ofrecer al menos el JSON.
- `rpc("ultimo_respaldo")` → `{fecha, dias, recordar}`: mostrar el recordatorio al propietario cuando `recordar` es true (nunca respaldó o pasaron los días del parámetro `dias_recordatorio_respaldo`; la app no lleva ningún plazo). Para el administrador siempre llega `false`: no mostrar nada.
- **Solo hay recordatorio mensual** (4.6, diciembre 2026): el aviso al entrar, el punto en "Más" y la tarjeta "Respaldar ahora" salen únicamente de `ultimo_respaldo().recordar`. No hay recordatorio semanal ni se guardan fechas o contadores en el navegador; no pongas plazos en el código.
- Los archivos de respaldo tienen datos personales: nunca van al repositorio (el `.gitignore` ya excluye `*.json`, `*.xlsx` y `respaldo/`).

### Parámetros (solo propietario · requiere `16_parametros.sql`)
Pantalla "Parámetros" (menú Más, **solo propietario**; `vistaParametros` en `app.js`, sección 7a-quater, con la misma guarda de rol que Actividad). Cambia los parámetros de negocio sin scripts.
| Uso | Llamada |
|---|---|
| Lista | `from("v_parametros_gestion").order("orden")` → `orden, clave, nombre, grupo, unidad ('pesos','dias','porcentaje','numero'), minimo, maximo, solo_enteros, editable, aplica ('mes','hoy'), ayuda, valor, valor_texto, vigente_desde, valor_anterior, valor_anterior_texto, num_valores` |
| Cambiar | `rpc("cambiar_parametro", {p_clave, p_valor})` → `{nombre, anterior_texto, nuevo_texto, vigente_desde, aplica, aviso}` |
| Historial | `rpc("fn_historial_parametro", {p_clave})` → `vigente_desde, vigente_hasta, valor_texto, es_actual, cambiado_por, cambiado_en` |
| Texto con unidad | `rpc("fn_parametro_texto", {p_clave, p_valor})` → `"$60"`, `"14 días"`, `"30 %"` |
Tabla `parametros_catalogo` (nombre, grupo, unidad, rango, `editable`, `aplica`, `ayuda` de cada parámetro): la lee la vista; para pasar un parámetro a la pantalla o quitarlo basta un `UPDATE` a esa tabla, sin tocar la app.
- **Los parámetros delicados no se editan desde la app** (`editable = false`: mes del descuento, día límite y antigüedad del Pronto Pago, códigos de país, día de pago): se muestran con la etiqueta "Delicado: solo por script" y solo el botón Historial.
- Todo cambio rige **desde hoy** (no hay fechas futuras). `aplica = 'mes'` (recargo semanal, días de gracia): aplica a los cargos de los meses que empiezan desde hoy. `aplica = 'hoy'`: rige desde que se guarda.
- `porcentaje` se guarda como fracción (0.30): el usuario escribe 30 y la app manda 0.3; el rango se muestra en %. `solo_enteros` no admite decimales. Las validaciones en pantalla (vacío, fuera de rango, igual al actual) solo avisan antes: la base decide y su mensaje se muestra tal cual.
- Confirmación en un diálogo propio (no `confirm()`); tras guardar, aviso con el `aviso` de la base y se recarga solo la lista. Cada cambio aparece en Actividad (filtro "Parámetros", `p_tabla = 'parametros'`).

## Orden sugerido de la Fase 2 (acordado)
1. Gastos · 2. Medidores · 3. Cierre y reapertura de mes · 4. Pronto Pago · 5. Alta y edición de inquilinos y estancias · 6. Gráficas y métricas · 7. Respaldo.
Las reglas de cada módulo ya están decididas (ver arriba): no las reabras ni las cambies sin preguntar al propietario.
Una pestaña o sección por módulo; mantener las pestañas Cobranza, Pagos y Cuartos (la de Revisión se eliminó) y un menú "Más" para lo nuevo. Probar cada módulo antes de seguir con el siguiente.

## Seguridad · Verificación en dos pasos (solo propietario · diciembre 2026)
Código TOTP de una app autenticadora con la API de Supabase Auth que ya trae supabase-js 2.45.4 (`db.auth.mfa`: `enroll`, `challenge`, `verify`, `listFactors`, `unenroll`, `getAuthenticatorAssuranceLevel`). Sin librerías nuevas ni cambios en la base. Código en `app.js`, sección 3b, y pantalla "Mi cuenta".
- **Solo el propietario.** El administrador entra como siempre, sin pantallas nuevas.
- **Obligatoria:** el propietario debe tenerla activada; si no tiene factor verificado, la primera vez se le obliga a activarla antes de ver datos.
- **Puerta de entrada (solo en pantalla):** al iniciar sesión y al abrir la app con sesión guardada, si el rol es `propietario` y antes de cargar cualquier dato: sin factor verificado → pantalla "Activa la verificación en dos pasos"; con factor y sesión `aal2` → entra; con factor y sesión `aal1` → pantalla "Código de verificación". Mientras una de esas pantallas esté visible no se carga ningún dato ni se muestra el menú; solo hay "Cerrar sesión". La existencia del factor se confirma con `listFactors()` (dato del servidor) además de `getAuthenticatorAssuranceLevel()`, porque la sesión guardada puede seguir diciendo `aal2` después de borrar el factor.
- **La base de datos NO revisa el nivel de sesión** (`aal1`/`aal2`): las políticas RLS no cambian. Es una protección de la app, no de la base.
- Un solo factor TOTP (`friendlyName` `HabitaERP`). Antes de registrar uno nuevo se borran los factores sin verificar de intentos anteriores.
- **Mi cuenta** (menú Más, solo propietario): estado de la verificación y "Cambiar de teléfono" (pide el código actual, advierte, borra el factor con `unenroll` y lleva a la activación del teléfono nuevo).
- **Recuperación:** si el propietario pierde el teléfono, se borra el factor desde el panel de Supabase (Authentication › Users › el usuario › factores MFA); la próxima entrada pide activarla de nuevo. La app no tiene otra salida.
- Nunca guardes el código ni la clave en `localStorage` ni los escribas en la consola.

## Cómo probar sin tocar datos reales
Los datos reales están en Supabase. Para probar la interfaz sin conexión se puede sustituir `window.supabase` por un cliente simulado (ver el patrón de pruebas con Playwright: un `mock.js` con datos de ejemplo). No crees ni borres datos reales durante las pruebas.

## Despliegue
`git add . && git commit -m "…" && git push` → GitHub Pages publica solo (1–2 min). Tras publicar, abrir la app dos veces en el celular para tomar la versión nueva.
