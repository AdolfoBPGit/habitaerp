# HabitaERP · Fase 0 (base de datos en Supabase)

## Orden de ejecución (Supabase → SQL Editor → New query; pega cada archivo completo y pulsa Run)

| # | Archivo | Qué hace | ¿Va a GitHub? |
|---|---|---|---|
| 1 | `sql/01_esquema.sql` | Crea las 14 tablas con columnas, tipos, restricciones y descripciones | Sí |
| 2 | `sql/02_funciones_y_vistas.sql` | Reglas del negocio: recargo, Pronto Pago, vigencias, cierre de mes, vistas | Sí |
| 3 | `sql/03_seguridad_rls.sql` | Seguridad: quién ve y modifica qué | Sí |
| – | Paso manual | Crea tu usuario en Authentication → Users y registra tu perfil de propietario (instrucciones al final de 03) | — |
| 4 | `sql/04_importacion_PRIVADO.sql` | Carga tus datos del Excel (**contiene nombres y teléfonos**) | **NO** |
| 5 | `sql/05_conciliacion.sql` | Compara la base contra el Excel; todo debe decir OK | Sí |

Si un script falla, copia el mensaje de error completo y avísame: no sigas con el siguiente.
El archivo `DICCIONARIO_DE_DATOS.md` describe cada tabla y columna (tipo, restricciones, descripción y su equivalente en el Excel).

## Antes de usar datos reales
- Authentication → desactiva el registro abierto (invitación solamente) y activa verificación en dos pasos en GitHub y Supabase.
- Nunca pongas la llave `service_role` en el código de la PWA; solo la `anon`.
- Plan gratuito de Supabase: sin respaldos automáticos y el proyecto se pausa tras 1 semana sin uso. Exporta tus datos con `select public.exportar_respaldo();` (desde la PWA como propietario) o con el CLI.
