# HabitaERP · PWA Fase 1

HTML + CSS + JavaScript sin framework. Se conecta a tu base de datos en Supabase.

## Qué incluye
- **Acceso** con correo y contraseña (roles propietario / administrador).
- **Cobranza**: lo vencido y lo que está en gracia, % de cobranza del mes, botón de WhatsApp y registrar pago.
- **Pagos**: consulta por mes, con búsqueda por cuarto o nombre.
- **Cuartos**: ocupación, renta mensual, detalle del inquilino e historial de pagos.
- **Generar cargos del mes**: aviso y botón dentro de Cobranza. Los controles de renta contra vigencia y cargos faltantes del mes anterior se ven en Cierre de mes (propietario).

## Antes de publicar
1. Authentication → Users: crea el usuario del administrador (invitación) y, con el propietario, inserta su fila en `perfiles` con rol `administrador`.
2. Authentication → Providers → Email: desactiva "Allow new users to sign up".
3. `config.js` ya trae tu URL y tu publishable key. Esa llave es pública; nunca pongas la `secret` / `service_role`.

## Publicar en GitHub Pages
1. Crea un repositorio nuevo en GitHub (ej. `habitaerp`). En el plan gratuito debe ser **público**; por eso el repositorio **no** debe llevar datos personales (el `.gitignore` ya excluye los `*_PRIVADO.sql`, `*.json` y `*.xlsx`).
2. Sube el contenido de esta carpeta a la raíz del repositorio (desde VS Code: Source Control → Commit → Push).
3. En GitHub: Settings → Pages → Source: "Deploy from a branch" → Branch `main` / carpeta `/ (root)` → Save.
4. En 1–2 minutos tendrás la dirección `https://TU-USUARIO.github.io/habitaerp/`.
5. En Supabase: Authentication → URL Configuration → pon esa dirección en **Site URL**.
6. Abre la dirección en el celular o la laptop e instala la app (menú del navegador → "Instalar app").

## Actualizar la app
Cambia los archivos, haz commit y push. Si el celular sigue mostrando la versión anterior, cierra y abre la app dos veces. Si cambias `app.js`, `styles.css` o `index.html`, sube también el número `VERSION` en `sw.js`.

## Archivos
| Archivo | Para qué sirve |
|---|---|
| `index.html` | Estructura de la pantalla |
| `app.js` | Lógica: login, consultas y captura de pagos |
| `styles.css` | Estilos (claro y oscuro) |
| `config.js` | URL y llave pública de Supabase |
| `sw.js` y `manifest.webmanifest` | Instalación y arranque rápido |
| `icons/` | Íconos de la app |
