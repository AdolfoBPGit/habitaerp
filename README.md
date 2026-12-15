# HabitaERP · PWA

Control de rentas de cuartos para estudiantes. HTML + CSS + JavaScript sin framework y sin paso de compilación; se conecta a una base de datos en Supabase y se publica en GitHub Pages. Funciona en el celular (Android) y en la laptop, con tema claro y oscuro, y se puede instalar como app.

La lógica del negocio (recargos, descuentos, prorrateos, cierres) vive en la base de datos. La app solo muestra y captura.

## Qué incluye

**Pestañas principales** (propietario y administrador)
- **Cobranza**: lo vencido y lo que está en gracia, seguimiento (contactos y promesas de pago), mensaje de WhatsApp y registrar pago. Avisa si faltan cargos del mes y permite generarlos.
- **Pagos**: consulta por mes con búsqueda por cuarto o nombre, y botón **Enviar recibo** por WhatsApp en los cargos pagados.
- **Cuartos**: ocupación, renta mensual, detalle del inquilino, historial de pagos y cambio de cuarto.

**Menú Más**
| Módulo | Quién |
|---|---|
| Inquilinos: alta, salida, edición e historial de estancias (cambio de renta solo el propietario) | Ambos |
| Depósitos: en guarda, pendientes de liquidar y liquidaciones (liquidar solo el propietario) | Ambos |
| Pronto Pago: quién gana el descuento de enero (confirmar la lista solo el propietario) | Ambos |
| Gráficas: ocupación y cobranza; ingresos, luz y gastos solo el propietario | Ambos |
| Ayuda: guía de uso según el rol | Ambos |
| Gastos y Consumo (luz por medidor, agua e internet) | Propietario |
| Cierre de mes y Resumen del año (cierre de año) | Propietario |
| Respaldo (JSON y Excel) | Propietario |
| Mi cuenta: verificación en dos pasos | Propietario |

El propietario entra con **verificación en dos pasos** obligatoria (código de una app autenticadora). El administrador entra con correo y contraseña.

## Antes de publicar
1. Authentication → Users: crea el usuario del administrador (invitación) y registra su perfil con rol `administrador`.
2. Authentication → Providers → Email: desactiva "Allow new users to sign up".
3. `config.js` trae la URL y la publishable key de Supabase. Esa llave es pública; **nunca** pongas la `secret` / `service_role`.
4. Los scripts SQL de la base viven fuera de este repositorio y se ejecutan a mano en el SQL Editor de Supabase.

## Publicar en GitHub Pages
1. El repositorio es **público** (plan gratuito): no debe llevar datos personales. El `.gitignore` excluye los `*_PRIVADO.sql`, `*.json`, `*.xlsx` y la carpeta `respaldo/`.
2. En GitHub: Settings → Pages → Source: "Deploy from a branch" → Branch `main` / carpeta `/ (root)` → Save.
3. En 1–2 minutos queda la dirección `https://TU-USUARIO.github.io/habitaerp/`.
4. En Supabase: Authentication → URL Configuration → pon esa dirección en **Site URL**.
5. Abre la dirección en el celular o la laptop e instala la app (menú del navegador → "Instalar app").

## Actualizar la app
Cambia los archivos, haz commit y push. Si cambias `app.js`, `styles.css` o `index.html`, sube también el número `VERSION` en `sw.js`. Después abre la app dos veces en el celular para que tome la versión nueva.

## Archivos
| Archivo | Para qué sirve |
|---|---|
| `index.html` | Estructura de la pantalla |
| `app.js` | Lógica: login, verificación en dos pasos, consultas y captura |
| `ayuda.js` | Textos de la pantalla Ayuda |
| `styles.css` | Estilos (claro y oscuro) |
| `config.js` | URL y llave pública de Supabase |
| `sw.js` y `manifest.webmanifest` | Instalación, arranque rápido y uso sin conexión |
| `icons/` | Íconos de la app |
| `docs/` | Reglas de negocio y guía del administrador |
| `DICCIONARIO_DE_DATOS.md` | Tablas, vistas y funciones de la base |
| `CLAUDE.md` | Contexto y reglas para desarrollar con Claude Code |
