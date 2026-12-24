"use strict";
/* =====================================================================
   HabitaERP · Fase 1 · PWA sin framework
   ---------------------------------------------------------------------
   PRINCIPIO DE DISEÑO: toda la lógica de negocio (recargos, descuentos de
   Pronto Pago, vigencias, cierres de mes) vive en la BASE DE DATOS
   (vistas y funciones SQL de Supabase). Esta app solo MUESTRA los datos y
   CAPTURA acciones. Así, una regla se cambia en un solo lugar y no se puede
   saltar desde el navegador.

   SEGURIDAD: la llave de config.js es pública; lo que protege los datos
   son las políticas RLS en la base. Sin sesión iniciada no se ve nada.

   SECCIONES DE ESTE ARCHIVO
     1. Conexión y estado      4. Cobranza del día
     2. Utilidades             5. Registrar pago
     3. Sesión y navegación    6. Pagos · Cuartos · Administrar cuartos y medidores (Fase 4, solo propietario)
        (3b. Verificación en dos pasos del propietario)
        (3c. Filtro por edificio y piso · Fase 4)
                               7. Menú "Más" · Gastos · Consumo · Cierre de mes · Pronto Pago
                                  · Inquilinos y estancias · Gráficas · Respaldo (Fase 2)
                                  · Actividad (Fase 4, solo propietario) · Parámetros (solo propietario) · Mi cuenta
   ===================================================================== */

// ---------- 1. Conexión y estado ----------
const { SUPABASE_URL, SUPABASE_KEY } = window.HABITA_CONFIG;
// persistSession: la sesión se guarda en el navegador para no pedir contraseña cada vez.
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

const $ = (s, el = document) => el.querySelector(s);
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MESES_LARGOS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MXN = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });

// Estado en memoria de la pantalla: rol del usuario, pestaña activa, catálogo de métodos de pago y filtros.
const estado = { rol: null, tab: "cobranza", metodos: [], filtroPagos: { periodo: "", cuarto: "" }, busquedaCuartos: "" };
// Gastos (solo propietario): filtro por mes cubierto y categoría, y catálogos que se cargan una sola vez.
estado.filtroGastos = { mes: null, categoria: "" };
estado.catGastos = null; // { categorias: [{nombre, tipo}], medidores: [{codigo, edificio}], cuartos: [{codigo, edificio, piso}] }
// Consumo (solo propietario): categoría elegida en el selector.
estado.filtroConsumo = { categoria: "Luz" };
// Pronto Pago: año del descuento elegido (null = el que decide la base: el próximo enero).
estado.ppAnio = null;
estado.ppAnioDef = null; // año que la base evalúa por omisión (se guarda la primera vez para el selector)
// Inquilinos: sub-vista ("cuartos" o "historial"), filtro de estado del historial y búsqueda.
estado.inq = { vista: "cuartos", filtro: "Vigente", q: "" };
// Gráficas: definiciones de las gráficas en pantalla (se vuelven a dibujar al cambiar el ancho).
estado.graficas = [];
estado.graficasCab = ""; // filtro por edificio y nota que van arriba de las gráficas (4.5)
// Actividad (solo propietario): filtros (null = valores por omisión: últimos 30 días) y usuarios para el filtro.
estado.filtroActividad = null;
estado.usuariosActividad = null;
// Administrar cuartos (solo propietario): filtros de la lista de gestión.
// vista: "cuartos" o "medidores" (4.4); sinMedidor: filtro que pone el aviso "Hay N cuartos sin medidor".
estado.gestCuartos = { edificio: "", estado: "", vista: "cuartos", sinMedidor: false };
// Respaldo: true si la base indica que toca respaldar (ultimo_respaldo.recordar; solo propietario).
estado.recordarRespaldo = false;
// Depósitos: filtro de la lista ("pendientes" = pendientes de liquidar) y búsqueda.
estado.dep = { filtro: "pendientes", q: "" };
// Resumen del año: año elegido en el selector (null = el que se sugiere al entrar).
estado.anioRes = null;
// Ayuda: texto del buscador.
estado.ayudaQ = "";
// Filtro por edificio y piso (Fase 4 · 4.5): "" = Todos. Vale solo para la pantalla abierta: irA lo regresa a
// Todos al cambiar de pantalla y NO se guarda en localStorage (siempre abre en Todos).
estado.filtroEd = { edificio: "", piso: "" };
estado.catEd = null; // { edificios: [{codigo, nombre}], pisos: {A: [{piso, nombre}]} } · se lee una vez por sesión
// Adelantar pago (Fase 4 · 4.7): texto del buscador por cuarto o nombre.
estado.adelQ = "";

// ---------- 2. Utilidades ----------
// esc(): convierte caracteres especiales a texto seguro. SE USA EN TODO dato que viene de la base
// (nombres, notas) antes de ponerlo en pantalla, para evitar inyección de código (XSS).
function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
const dinero = (n) => MXN.format(Number(n || 0));
// Las fechas se manejan como texto 'YYYY-MM-DD' y se cortan a mano: usar new Date() las movería
// un día por la zona horaria (p. ej. 1 de dic se vería como 30 de nov).
// 'YYYY-MM-DD' → 'jul 2026'
function mesAnio(f) { const [y, m] = String(f).split("-"); return `${MESES[+m - 1]} ${y}`; }
// 'YYYY-MM-DD' → 'julio de 2026'. Mes completo (con "de" antes del año, T2): Cobranza, Registrar pago, Pagos y Cierre de mes.
// Las gráficas, el Excel y las demás pantallas siguen con mesAnio (abreviado).
function mesCompleto(f) { const [y, m] = String(f).split("-"); return `${MESES_LARGOS[+m - 1]} de ${y}`; }
function fechaCorta(f) { if (!f) return "—"; const [y, m, d] = String(f).split("-"); return `${+d} ${MESES[+m - 1]} ${y}`; }
function hoyISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
// El "periodo" de un cargo siempre es el día 1 del mes (así lo exige la base).
function primerDiaMesISO() { return hoyISO().slice(0, 8) + "01"; }
// Suma n meses a un 'YYYY-MM-01' trabajando con el texto (sin Date, por la zona horaria).
function mesMas(iso, n) {
  let [y, m] = String(iso).split("-").map(Number);
  m += n;
  y += Math.floor((m - 1) / 12);
  m = (((m - 1) % 12) + 12) % 12 + 1;
  return `${y}-${String(m).padStart(2, "0")}-01`;
}
// Fecha de hace n días en hora local, como 'YYYY-MM-DD' (se arma con los componentes locales, sin parsear texto).
function diasAtrasISO(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
// 'YYYY-MM-DD' → '1 de junio de 2027' (texto largo; se corta a mano por la zona horaria).
function fechaLarga(f) { if (!f) return "—"; const [y, m, d] = String(f).split("-"); return `${+d} de ${MESES_LARGOS[+m - 1]} de ${y}`; }
// 'YYYY-MM-01' → 'enero de 2027' (mes con "de"; solo texto, sin parsear la fecha).
function mesDe(f) { const [y, m] = String(f).split("-"); return `${MESES_LARGOS[+m - 1]} de ${y}`; }
// 'YYYY-MM-DD' → '16/12/2026' (para la confirmación del pago adelantado).
function fechaNumerica(f) { const [y, m, d] = String(f).split("-"); return `${d}/${m}/${y}`; }
// Concordancia (T1): devuelve la forma singular si n es 1 y la plural con 0, 2 o más ("0 cuartos", "1 cuarto").
// n puede llegar como texto desde la base. Se usa con palabras sueltas o frases cortas (sustantivo + adjetivo/verbo).
function plural(n, singular, plural) { return Number(n) === 1 ? singular : plural; }

// <input type="month"> usa 'YYYY-MM'; la base guarda los periodos como 'YYYY-MM-01'.
const aMes = (iso) => (iso ? String(iso).slice(0, 7) : "");
const deMes = (v) => (v ? v + "-01" : null);

let tAviso;
function aviso(texto, malo = false) {
  const el = $("#aviso");
  el.textContent = texto;
  el.classList.toggle("mal", malo);
  el.classList.add("ver");
  // Duración según el largo del texto (revisión de diseño G7): 2 s + 45 ms por carácter, entre 2.8 y 7 s.
  // Los errores (malo = true, p. ej. los mensajes de la base que muestra falla()) duran al menos 5 s.
  // Un aviso nuevo cancela el temporizador anterior: nunca quedan dos vivos ni se corta el nuevo antes de tiempo.
  const ms = Math.min(7000, Math.max(malo ? 5000 : 2800, 2000 + 45 * String(texto ?? "").length));
  clearTimeout(tAviso);
  tAviso = setTimeout(() => el.classList.remove("ver"), ms);
}
function falla(e) { console.error(e); aviso(e?.message || "Ocurrió un error", true); }

// Límite de filas de Supabase: la API entrega como máximo LIMITE_FILAS por consulta ("Max rows") y NO avisa
// cuando corta el resultado. Toda consulta que lea una LISTA pasa por conLimite(): si llegan exactamente
// LIMITE_FILAS filas, avisa en pantalla y deja el detalle en la consola. No cambia la respuesta.
// Regla: cada consulta nueva debe filtrar (por mes, año, cuarto, cargo…) o leer una vista de una fila por periodo.
const LIMITE_FILAS = 1000;
async function conLimite(consulta, etiqueta) {
  const r = await consulta;
  if (Array.isArray(r?.data) && r.data.length >= LIMITE_FILAS) {
    console.warn(`[HabitaERP] La consulta "${etiqueta}" devolvió ${r.data.length} filas: es el límite de la API y pueden faltar datos.`);
    aviso(`Se alcanzó el límite de ${LIMITE_FILAS.toLocaleString("es-MX")} filas; algunos datos pueden faltar`, true);
  }
  return r;
}

// Teléfono → formato de WhatsApp: 10 dígitos de México se les antepone el 52. Si no es válido, no hay botón.
function telefonoWA(tel) {
  const d = String(tel || "").replace(/\D/g, "");
  if (d.length === 10) return "52" + d;
  if (d.length === 12 && d.startsWith("52")) return d;
  return d.length >= 10 ? d : "";
}
// Arma el enlace wa.me y abre WhatsApp en una pestaña nueva con el mensaje ya escrito.
// telefonoWa viene de la base con código de país (telefono_wa). La app nunca envía: el usuario toca Enviar.
// Lo usan los mensajes de cobro (modalWhatsApp) y el recibo de pago (enviarRecibo).
function abrirWhatsApp(telefonoWa, mensaje) {
  window.open(`https://wa.me/${encodeURIComponent(telefonoWa)}?text=${encodeURIComponent(mensaje || "")}`, "_blank", "noopener");
}

// Recibo de pago por WhatsApp (propietario y administrador). El texto completo lo arma la base
// (rpc fn_mensaje_recibo): la app no lo modifica, no lo guarda ni lo escribe en consola.
// Solo sirve para cargos ya pagados; si el cargo no está pagado, la base responde con un error en español.
async function enviarRecibo(pagoId, boton) {
  if (boton) boton.disabled = true; // evita pedir el recibo dos veces con doble toque
  const { data, error } = await db.rpc("fn_mensaje_recibo", { p_pago_id: pagoId });
  if (boton) boton.disabled = false;
  if (error) return falla(error);
  if (!data?.telefono_wa) return aviso("Este inquilino no tiene un teléfono válido registrado. Agrégalo en su ficha para poder enviar el recibo.", true);
  abrirWhatsApp(data.telefono_wa, data.mensaje);
}

// 'YYYY-MM-DD' → '5 dic' (para la fecha de promesa en la lista de Cobranza).
function diaMes(f) { if (!f) return "—"; const [, m, d] = String(f).split("-"); return `${+d} ${MESES[+m - 1]}`; }

// ---------- 3. Sesión y navegación ----------
// Arranque: registra el service worker (instalación/offline), revisa si ya hay sesión y decide la pantalla.
async function iniciar() {
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  const { data } = await db.auth.getSession();
  if (data.session) await entrarApp(); else mostrarLogin();
  db.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") mostrarLogin(); });
}
function mostrarLogin() {
  $("#vista-app").hidden = true;
  $("#vista-2fa").hidden = true;
  $("#caja-2fa").innerHTML = ""; // no deja en pantalla la clave ni el QR de la verificación
  $("#contenido").innerHTML = "";
  $("#vista-login").hidden = false;
  // Historial (G15): la entrada actual pasa a ser la de la pantalla de acceso y se invalidan las de la sesión
  // anterior (estado.ses = null): Atrás ya no regresa a sus pantallas, las salta hasta salir de la app.
  estado.ses = null; estado.hist = null;
  history.replaceState({ habita: true, ses: null }, "");
}
// Tras autenticarse se consulta el ROL en la tabla perfiles (función rol_actual).
// Un usuario que existe en Authentication pero NO tiene perfil activo no puede usar la app:
// se cierra su sesión. Así, el propietario controla quién entra.
// El PROPIETARIO pasa además por la puerta de verificación en dos pasos (sección 3b) ANTES de cargar
// cualquier dato. El administrador entra directo, como siempre.
async function entrarApp() {
  const { data, error } = await db.rpc("rol_actual");
  if (error) { await db.auth.signOut(); $("#login-error").textContent = error.message; mostrarLogin(); return; }
  if (!data) {
    await db.auth.signOut();
    $("#login-error").textContent = "Tu usuario no tiene un perfil activo. Pide acceso al propietario.";
    mostrarLogin();
    return;
  }
  estado.rol = data;
  $("#vista-login").hidden = true;
  if (data === "propietario" && !(await puerta2FA())) return; // se queda en la pantalla de código o de activación
  await abrirApp();
}
// Muestra la app y carga sus datos. Para el propietario solo se llega aquí con la verificación aprobada.
async function abrirApp() {
  $("#vista-2fa").hidden = true;
  $("#caja-2fa").innerHTML = "";
  // Usuario actual: el administrador solo puede borrar contactos de cobranza que anotó él (para ocultar el botón).
  const { data: ses } = await db.auth.getSession();
  estado.uid = ses?.session?.user?.id || null;
  $("#rol-etiqueta").textContent = estado.rol;
  $("#vista-login").hidden = true;
  $("#vista-app").hidden = false;
  // Catálogo de métodos de pago (se usa en la ventana de registrar pago)
  const { data: mp } = await conLimite(db.from("metodos_pago").select("nombre").order("nombre"), "Métodos de pago");
  estado.metodos = (mp || []).map((m) => m.nombre);
  // Historial (G15): la primera pantalla REEMPLAZA la entrada actual (no agrega): al abrir la app, Atrás desde la
  // primera pantalla sale de ella. Al recargar se conserva la "sesión de historial" (ses) que trae la entrada actual,
  // así Atrás sigue regresando a las pantallas de antes de recargar. Al entrar después de Salir, la entrada de la
  // pantalla de acceso trae ses null: se abre una sesión nueva y el listener de popstate salta las de la anterior.
  const previo = history.state;
  estado.ses = previo?.habita && previo.ses ? previo.ses : Date.now() + "-" + Math.random().toString(36).slice(2);
  estado.origen = null;
  irA(estado.tab, { reemplazar: true });
  revisarRespaldo(); // recordatorio de respaldo (solo propietario); no bloquea la entrada
}
$("#form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#login-error").textContent = "";
  const { error } = await db.auth.signInWithPassword({ email: $("#login-email").value.trim(), password: $("#login-pass").value });
  if (error) { $("#login-error").textContent = "Correo o contraseña incorrectos."; return; }
  $("#login-pass").value = "";
  await entrarApp();
});
$("#btn-salir").addEventListener("click", async () => { await db.auth.signOut(); });

// ---------- 3b. Verificación en dos pasos (solo propietario) ----------
// Código TOTP de una app autenticadora, con la API de Supabase Auth (db.auth.mfa) de supabase-js 2.45.4.
// Reglas acordadas:
//  · Solo el PROPIETARIO la usa y es OBLIGATORIA: si no la tiene activada, la activa antes de ver datos.
//    El administrador entra como siempre.
//  · Es una puerta "solo en pantalla": la base (RLS) no revisa el nivel de la sesión (aal1/aal2).
//  · Un solo factor TOTP. Si el propietario pierde el teléfono, la recuperación se hace en el panel de
//    Supabase (Authentication › Users › borrar el factor); la app no tiene otra salida.
//  · El código y la clave nunca se guardan (ni en localStorage) ni se escriben en la consola.
// Mientras la puerta está visible, la app (#vista-app) sigue oculta y no se consulta ningún dato.

const MFA_MSG_CODIGO = "El código no es correcto. Revisa la hora de tu teléfono e inténtalo de nuevo.";
// Traduce un error de Supabase Auth a un mensaje en español. esCodigo = el error salió de verify (el código).
function mensajeMFA(error, esCodigo = false) {
  const st = error?.status;
  if (error?.name === "AuthRetryableFetchError" || st === 0 || navigator.onLine === false) {
    return "No hay conexión con el servidor. Revisa tu internet e inténtalo de nuevo.";
  }
  if (st === 429) return "Demasiados intentos. Espera un minuto e inténtalo de nuevo.";
  if (esCodigo && (st === 400 || st === 422 || error?.code === "mfa_verification_failed")) return MFA_MSG_CODIGO;
  return "No se pudo completar la verificación. Inténtalo de nuevo; si sigue fallando, cierra sesión y vuelve a entrar.";
}

// Factores TOTP del usuario, leídos del servidor (listFactors consulta al usuario en Supabase, así que
// refleja un factor recién borrado). verificados = los que ya sirven para entrar.
async function factoresTOTP() {
  const { data, error } = await db.auth.mfa.listFactors();
  if (error) throw error;
  const todos = (data?.all || []).filter((f) => f.factor_type === "totp");
  return { verificados: todos.filter((f) => f.status === "verified"), pendientes: todos.filter((f) => f.status !== "verified") };
}

// Crea un desafío y lo confirma con el código. Devuelve null si salió bien o el mensaje de error.
// Al confirmar, Supabase sube la sesión a nivel 2 (aal2) y la guarda: se conserva al recargar.
async function confirmarCodigo(factorId, code) {
  const ch = await db.auth.mfa.challenge({ factorId });
  if (ch.error) return mensajeMFA(ch.error);
  const v = await db.auth.mfa.verify({ factorId, challengeId: ch.data.id, code });
  if (v.error) return mensajeMFA(v.error, true);
  return null;
}

// Campo de 6 dígitos (teclado numérico y autocompletado del código en el celular).
const campoCodigo = (id) => `<label>Código de 6 dígitos
  <input id="${id}" class="codigo-2fa" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6"
    pattern="[0-9]{6}" placeholder="000000" required></label>`;
// Deja solo dígitos mientras se escribe o se pega; devuelve el código o null si no son 6 dígitos.
function prepararCodigo(input) {
  input.addEventListener("input", () => { input.value = input.value.replace(/\D/g, "").slice(0, 6); });
  return () => (/^\d{6}$/.test(input.value) ? input.value : null);
}

// Pinta una pantalla de la puerta (oculta login y app) con el botón "Cerrar sesión" siempre al final.
function mostrarPuerta(html) {
  $("#vista-login").hidden = true;
  $("#vista-app").hidden = true;
  $("#contenido").innerHTML = ""; // por si venía de la app (cambio de teléfono)
  const caja = $("#caja-2fa");
  caja.innerHTML = `<h1>🏠 HabitaERP</h1>${html}
    <button class="btn" id="mfa-salir" type="button">Cerrar sesión</button>`;
  $("#vista-2fa").hidden = false;
  $("#mfa-salir").onclick = async () => {
    $("#mfa-salir").disabled = true;
    await db.auth.signOut();
    mostrarLogin(); // también si no hubo red: vuelve al inicio de sesión
  };
  return caja;
}
// Error al revisar la verificación: mensaje y "Reintentar" (nunca una pantalla en blanco).
function pantallaErrorPuerta(msg) {
  mostrarPuerta(`<h2 style="margin-top:12px">Verificación en dos pasos</h2>
    <p class="error" role="alert">${esc(msg)}</p>
    <button class="btn primario" id="mfa-reintentar" type="button">Reintentar</button>`);
  $("#mfa-reintentar").onclick = () => entrarApp();
}

// Puerta de entrada del propietario. Devuelve true si puede entrar ya; si no, deja visible la pantalla
// que corresponde y devuelve false.
//  · Sin factor verificado (nextLevel = aal1)            → "Activa la verificación en dos pasos".
//  · Con factor y sesión nivel 2 (currentLevel = aal2)   → entra.
//  · Con factor y sesión nivel 1 (aal1 → aal2)           → "Código de verificación".
// Si el factor se borró después de entrar (cambio de teléfono a medias), la sesión guardada aún dice aal2:
// por eso la existencia del factor se confirma también con listFactors (dato del servidor) y, sin factor,
// siempre se pide activarla.
async function puerta2FA() {
  try {
    const { data: nivel, error } = await db.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error) throw error;
    const { verificados } = await factoresTOTP();
    if (nivel.nextLevel !== "aal2" || !verificados.length) { pantallaActivar(); return false; }
    if (nivel.currentLevel === "aal2") return true;
    pantallaCodigo();
    return false;
  } catch (err) {
    pantallaErrorPuerta(mensajeMFA(err));
    return false;
  }
}

// Pantalla "Código de verificación": el propietario ya tiene factor y su sesión es nivel 1.
function pantallaCodigo() {
  mostrarPuerta(`<form id="mfa-form" novalidate>
      <h2 style="margin-top:12px">Código de verificación</h2>
      <p class="suave">Abre tu app autenticadora y escribe el código de 6 dígitos de HabitaERP.</p>
      ${campoCodigo("mfa-codigo")}
      <button class="btn primario" id="mfa-ok" type="submit">Verificar</button>
      <p class="error" id="mfa-error" role="alert"></p>
    </form>`);
  const input = $("#mfa-codigo"), leer = prepararCodigo(input), err = $("#mfa-error"), ok = $("#mfa-ok");
  input.focus();
  $("#mfa-form").onsubmit = async (e) => {
    e.preventDefault(); // Enter también envía
    err.textContent = "";
    const code = leer();
    if (!code) { err.textContent = "Escribe los 6 dígitos del código."; input.focus(); return; }
    ok.disabled = true;
    let msg;
    try {
      const { verificados } = await factoresTOTP();
      // Si el factor se borró desde el panel de Supabase, hay que activarla de nuevo.
      if (!verificados.length) { pantallaActivar(); return; }
      msg = await confirmarCodigo(verificados[0].id, code);
    } catch (ex) { msg = mensajeMFA(ex); }
    ok.disabled = false;
    if (msg) { err.textContent = msg; input.value = ""; input.focus(); return; }
    await abrirApp(); // sesión nivel 2: entra como si acabara de iniciar sesión
  };
}

// Pantalla "Activa la verificación en dos pasos" (obligatoria si no hay factor verificado).
// 1) borra factores sin verificar de intentos anteriores (si no, Supabase rechaza el nuevo registro),
// 2) registra el factor (enroll) y muestra el QR y la clave, 3) confirma con el primer código.
// La clave solo vive en esta pantalla: se borra del DOM al salir de ella.
async function pantallaActivar() {
  mostrarPuerta(`<h2 style="margin-top:12px">Activa la verificación en dos pasos</h2>
    <p class="suave">Además de tu contraseña, para entrar pediremos un código que cambia cada 30 segundos en una
      app autenticadora (Google Authenticator, Microsoft Authenticator u otra). Así nadie entra solo con tu contraseña.</p>
    <ol class="pasos-2fa">
      <li>Abre la app autenticadora en tu teléfono.</li>
      <li>Agrega una cuenta nueva.</li>
      <li>Escanea el código QR o, si usas HabitaERP en el mismo teléfono, copia la clave.</li>
      <li>Escribe el código de 6 dígitos que aparece para confirmar.</li>
    </ol>
    <div id="mfa-alta"><p class="suave">Preparando…</p></div>`);
  const alta = $("#mfa-alta");
  let en;
  try {
    const { pendientes } = await factoresTOTP();
    for (const f of pendientes) {
      const { error } = await db.auth.mfa.unenroll({ factorId: f.id });
      if (error) throw error;
    }
    // issuer: nombre que muestra la app autenticadora (sin él, Supabase pone el dominio). Lo acepta supabase-js 2.45.4.
    const r = await db.auth.mfa.enroll({ factorType: "totp", friendlyName: "HabitaERP", issuer: "HabitaERP" });
    if (r.error) throw r.error;
    en = r.data;
  } catch (ex) {
    alta.innerHTML = `<p class="error" role="alert">${esc(mensajeMFA(ex))}</p>
      <button class="btn primario" id="mfa-reintentar" type="button">Reintentar</button>`;
    $("#mfa-reintentar").onclick = () => pantallaActivar();
    return;
  }
  const secreto = String(en.totp?.secret || "");
  alta.innerHTML = `<div class="qr-2fa"><img id="mfa-qr" alt="Código QR para agregar HabitaERP a la app autenticadora" width="180" height="180"></div>
    <p class="suave" style="margin:10px 0 0">Clave (si no puedes escanear):</p>
    <p class="clave-2fa">${esc(secreto.match(/.{1,4}/g)?.join(" ") || "")}</p>
    <button class="btn" id="mfa-copiar" type="button">Copiar clave</button>
    <form id="mfa-form" novalidate>
      ${campoCodigo("mfa-codigo")}
      <button class="btn primario" id="mfa-ok" type="submit">Activar</button>
      <p class="error" id="mfa-error" role="alert"></p>
    </form>`;
  $("#mfa-qr").src = en.totp?.qr_code || ""; // imagen SVG en data URL (se asigna como propiedad, no como HTML)
  $("#mfa-copiar").onclick = async () => {
    try { await navigator.clipboard.writeText(secreto); aviso("Clave copiada"); }
    catch {
      const sel = window.getSelection(), rango = document.createRange();
      rango.selectNodeContents($(".clave-2fa")); sel.removeAllRanges(); sel.addRange(rango);
      aviso("Mantén presionada la clave seleccionada para copiarla", true);
    }
  };
  const input = $("#mfa-codigo"), leer = prepararCodigo(input), err = $("#mfa-error"), ok = $("#mfa-ok");
  input.focus();
  $("#mfa-form").onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = "";
    const code = leer();
    if (!code) { err.textContent = "Escribe los 6 dígitos del código."; input.focus(); return; }
    ok.disabled = true;
    let msg;
    try { msg = await confirmarCodigo(en.id, code); } catch (ex) { msg = mensajeMFA(ex); }
    ok.disabled = false;
    if (msg) { err.textContent = msg; input.value = ""; input.focus(); return; } // reintento sin recargar
    aviso("Verificación en dos pasos activada");
    await abrirApp();
  };
}

// ---------- navegación ----------
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => irA(b.dataset.tab)));
// Cambia de pestaña y carga su contenido. Cualquier error de consulta se muestra como aviso rojo.
// Los módulos de la Fase 2 (Gastos, …) se abren desde "Más"; mientras están abiertos se resalta "Más".
// op (botón Atrás, G15): { reemplazar } reemplaza la entrada del historial en vez de agregar una;
// { desdeHistorial, origen } viene del listener de popstate: no toca el historial y restaura la pantalla de origen.
// Sin op: agrega una entrada SOLO si la pantalla es distinta de la actual (recargar la misma no agrega).
function irA(tab, op = {}) {
  const vistas = { cobranza: vistaCobranza, pagos: vistaPagos, cuartos: vistaCuartos, mas: vistaMas, gastos: vistaGastos, consumo: vistaConsumo, cierres: vistaCierres, prontopago: vistaProntoPago, inquilinos: vistaInquilinos, graficas: vistaGraficas, respaldo: vistaRespaldo, depositos: vistaDepositos, anio: vistaAnio, ayuda: vistaAyuda, cuenta: vistaCuenta, actividad: vistaActividad, parametros: vistaParametros, gestioncuartos: vistaGestionCuartos, adelantos: vistaAdelantos };
  if (!vistas[tab]) tab = "cobranza"; // ruta antigua o desconocida (p. ej. "revision")
  // Al cambiar de pantalla el filtro por edificio y piso regresa a "Todos" (recargar la misma pantalla lo conserva).
  const anterior = estado.tab;
  if (tab !== anterior) { estado.filtroEd = { edificio: "", piso: "" }; estado.origen = anterior; }
  if (op.desdeHistorial) estado.origen = op.origen ?? null;
  estado.tab = tab;
  registrarHistorial(tab, anterior, op);
  pintarCabecera(tab);
  const PRINCIPALES = ["cobranza", "pagos", "cuartos"];
  // Administrar cuartos se abre desde Cuartos: deja marcada esa pestaña.
  // Adelantar pago (4.7) es parte de Pagos: deja marcada esa pestaña.
  const marcada = PRINCIPALES.includes(tab) ? tab : tab === "gestioncuartos" ? "cuartos" : tab === "adelantos" ? "pagos" : "mas";
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("activa", b.dataset.tab === marcada));
  $("#contenido").innerHTML = '<p class="vacio">Cargando…</p>';
  vistas[tab]().catch(falla);
}

// Encabezado de pantalla (G14): botón de regreso + título, fuera de #contenido para que las pantallas que
// se repintan solas no lo borren. Es el único encabezado de la app (antes solo existía «‹ Cuartos»):
//  · Pantallas del menú Más: «‹ Más» y el título exacto que tienen en la lista MODULOS.
//  · Adelantar pago tiene dos entradas: «‹ Pagos» si se abrió desde Pagos, «‹ Más» si se abrió desde Más.
//  · Administrar cuartos: solo «‹ Cuartos» (sin título, como antes).
//  · Cobranza, Pagos, Cuartos y Más no llevan encabezado.
// estado.origen es la pantalla anterior; recargar la misma pantalla no lo cambia.
function pintarCabecera(tab) {
  const cab = $("#cabecera");
  const mod = MODULOS.find((x) => x.tab === tab);
  let destino = null, texto = "", titulo = "";
  if (tab === "gestioncuartos") { destino = "cuartos"; texto = "‹ Cuartos"; }
  else if (mod) {
    destino = tab === "adelantos" && estado.origen === "pagos" ? "pagos" : "mas";
    texto = destino === "pagos" ? "‹ Pagos" : "‹ Más";
    titulo = mod.titulo;
  }
  if (!destino) { cab.hidden = true; cab.innerHTML = ""; return; }
  cab.innerHTML = `<button class="btn" id="cab-volver" type="button">${esc(texto)}</button>${titulo ? `<h2 class="titulo-pantalla">${esc(titulo)}</h2>` : ""}`;
  cab.hidden = false;
  $("#cab-volver").onclick = () => volverA(destino);
}

// ---------- 3d. Botón Atrás de Android (G15) ----------
// Una entrada del historial por pantalla, sin cambiar la URL (sin hash: no afecta al service worker ni a la
// instalación). Cada entrada guarda { habita, ses, tab, origen }; estado.hist es la entrada actual.
function registrarHistorial(tab, anterior, op) {
  if (op.desdeHistorial) return;
  const e = { habita: true, ses: estado.ses, tab, origen: estado.origen ?? null };
  if (op.reemplazar) history.replaceState(e, "");
  else if (tab !== anterior) history.pushState(e, "");
  else return; // recargar la misma pantalla: la entrada no cambia
  estado.hist = e;
}
// «‹ Más», «‹ Pagos» y «‹ Cuartos» se comportan como Atrás: si la pantalla anterior es la de destino, regresan
// en el historial (sin crear entradas); si no (p. ej. tras recargar la app), van al destino reemplazando la entrada.
function volverA(destino) {
  if (estado.hist && estado.hist.origen === destino && history.state?.ses === estado.ses) history.back();
  else irA(destino, { reemplazar: true });
}
// Único listener de popstate. Orden de las reglas:
//  1. Sin la app visible (pantalla de acceso o verificación): salta las entradas viejas hacia atrás (sale de la app).
//  2. Con un diálogo abierto: no navega; vuelve a registrar la entrada actual y cierra el diálogo como su botón
//     Cancelar (si está deshabilitado, p. ej. guardando, no hace nada). Sin Cancelar, con m.close().
//     El panel «Pago registrado» no se cierra (solo con su botón Cerrar).
//  3. Entrada de otra sesión de historial (de antes de Salir): la salta.
//  4. Si no, carga esa pantalla igual que si se hubiera tocado (filtro de edificio en Todos).
addEventListener("popstate", (ev) => {
  const st = ev.state;
  if ($("#vista-app").hidden) { if (st?.habita) history.back(); return; }
  const m = $("#modal");
  if (m.open) {
    if (estado.hist) history.pushState(estado.hist, "");
    if (m._panelPago) return;
    const cancelar = m.querySelector('[id$="-cancel"]');
    if (cancelar) { if (!cancelar.disabled) cancelar.click(); } else m.close();
    return;
  }
  if (!st?.habita || !st.ses || st.ses !== estado.ses) { history.back(); return; }
  estado.hist = st;
  irA(st.tab, { desdeHistorial: true, origen: st.origen });
});

// ---------- 3c. Filtro por edificio y piso (Fase 4 · 4.5) ----------
// Un solo componente para todas las pantallas: selector "Edificio" (Todos + edificios activos con cuartos) y
// selector "Piso" (Todos + pisos del edificio elegido). Fuentes: tabla edificios (codigo, nombre, activo) y
// v_edificios_pisos (una fila por edificio y piso; solo se ofrecen los pisos con cuartos que ya existen: un
// piso "Por abrir" no aparece). Reglas:
//  · Siempre abre en Todos; cambiar de edificio regresa el piso a Todos; no se recuerda la última elección.
//  · Se oculta si solo hay un edificio con un piso (o un edificio, en las pantallas que filtran solo por edificio).
//  · El filtro se aplica EN LA CONSULTA (.eq("edificio") / .eq("piso")) con aplicarFiltroEd: nunca se recorta
//    una lista ya descargada. Sin filtro, las consultas son exactamente las de antes.
async function catalogoEdificios() {
  if (estado.catEd) return estado.catEd;
  const [ed, ep] = await Promise.all([
    conLimite(db.from("edificios").select("codigo,nombre,activo").order("codigo"), "Filtro · edificios"),
    conLimite(db.from("v_edificios_pisos").select("edificio,edificio_nombre,piso,piso_nombre,cuartos"), "Filtro · pisos"),
  ]);
  // Si falla (p. ej. falta la vista), la pantalla sigue sin filtro: el error queda en la consola y no se guarda.
  if (ed.error || ep.error) { console.error("Filtro por edificio:", ed.error || ep.error); return { edificios: [], pisos: {} }; }
  const pisos = {};
  (ep.data || []).filter((p) => Number(p.cuartos) > 0).forEach((p) => {
    (pisos[p.edificio] = pisos[p.edificio] || []).push({ piso: Number(p.piso), nombre: p.piso_nombre });
  });
  Object.values(pisos).forEach((l) => l.sort((a, b) => a.piso - b.piso));
  // Edificios activos que ya tienen cuartos (un edificio sin cuartos abiertos no tiene nada que filtrar).
  const edificios = (ed.data || []).filter((e) => e.activo !== false && pisos[e.codigo])
    .map((e) => ({ codigo: e.codigo, nombre: e.nombre || "Edificio " + e.codigo }));
  estado.catEd = { edificios, pisos };
  return estado.catEd;
}

// ¿Hay un filtro activo? soloEdificio = pantallas que no filtran por piso (Gastos, Medidores).
const hayFiltroEd = (soloEdificio = false) => !!estado.filtroEd.edificio || (!soloEdificio && estado.filtroEd.piso !== "");

// Agrega a una consulta de Supabase los filtros elegidos (columnas edificio y piso de la vista o tabla).
function aplicarFiltroEd(q, { soloEdificio = false } = {}) {
  const f = estado.filtroEd;
  if (f.edificio) q = q.eq("edificio", f.edificio);
  if (!soloEdificio && f.piso !== "") q = q.eq("piso", Number(f.piso));
  return q;
}

// Texto del filtro activo: "Edificio A · Piso 1" (nombres de la base, siempre escapados).
function textoFiltroEd(cat, soloEdificio = false) {
  const f = estado.filtroEd;
  const e = cat.edificios.find((x) => x.codigo === f.edificio);
  const p = !soloEdificio && f.piso !== "" ? (cat.pisos[f.edificio] || []).find((x) => String(x.piso) === String(f.piso)) : null;
  return [e ? esc(e.nombre) : "", p ? esc(p.nombre) : ""].filter(Boolean).join(" · ");
}

// HTML del componente (vacío si no hay nada que elegir). Llamar antes con await catalogoEdificios().
function filtroEdHTML(cat, { soloEdificio = false } = {}) {
  const f = estado.filtroEd;
  const pisosEd = f.edificio ? cat.pisos[f.edificio] || [] : [];
  const unPiso = cat.edificios.length === 1 && (cat.pisos[cat.edificios[0].codigo] || []).length <= 1;
  if (!cat.edificios.length || (soloEdificio ? cat.edificios.length <= 1 : unPiso)) return "";
  return `<div class="filtro-ed">
    <div class="filtros">
      <label>Edificio <select id="fe-edificio"><option value="">Todos</option>
        ${cat.edificios.map((e) => `<option value="${esc(e.codigo)}" ${e.codigo === f.edificio ? "selected" : ""}>${esc(e.nombre)}</option>`).join("")}</select></label>
      ${soloEdificio ? "" : `<label>Piso <select id="fe-piso" ${f.edificio ? "" : "disabled"}><option value="">Todos</option>
        ${pisosEd.map((p) => `<option value="${esc(p.piso)}" ${String(p.piso) === String(f.piso) ? "selected" : ""}>${esc(p.nombre)}</option>`).join("")}</select></label>`}
    </div>
    ${hayFiltroEd(soloEdificio) ? `<p class="filtro-activo"><span class="etq info">Filtro: ${textoFiltroEd(cat, soloEdificio)}</span>
      <button class="btn texto" id="fe-quitar" type="button">Quitar filtro</button></p>` : ""}
  </div>`;
}

// Eventos del componente: cualquier cambio vuelve a cargar la pantalla (tab) con el filtro nuevo.
function activarFiltroEd(tab) {
  const se = $("#fe-edificio"), sp = $("#fe-piso"), qf = $("#fe-quitar");
  if (se) se.onchange = () => { estado.filtroEd = { edificio: se.value, piso: "" }; irA(tab); }; // nuevo edificio → piso Todos
  if (sp) sp.onchange = () => { estado.filtroEd.piso = sp.value; irA(tab); };
  if (qf) qf.onclick = () => { estado.filtroEd = { edificio: "", piso: "" }; irA(tab); };
}

// Medidores de un <select> agrupados por edificio (<optgroup>), en el orden de la tabla. Medidores sin edificio
// van en un grupo "Sin edificio". Si todos son de un mismo edificio no se agrupa.
function opcionesMedidoresAgrupadas(medidores, valor) {
  const opcion = (m) => `<option value="${esc(m.codigo)}" ${m.codigo === valor ? "selected" : ""}>${esc(m.codigo)}</option>`;
  const eds = [...new Set(medidores.map((m) => m.edificio ?? ""))].sort((a, b) => String(a).localeCompare(String(b)) || (a === "" ? 1 : -1));
  if (eds.length <= 1) return medidores.map(opcion).join("");
  return eds.map((e) => `<optgroup label="${esc(e ? "Edificio " + e : "Sin edificio")}">${medidores.filter((m) => (m.edificio ?? "") === e).map(opcion).join("")}</optgroup>`).join("");
}

// Suma las filas elegidas de v_resumen_cobranza_ed o v_metricas_mensuales_ed (un mes, varios edificios/pisos) y
// recalcula los porcentajes CON LAS SUMAS, nunca promediando porcentajes:
//   cobranza % = cobrada / facturada · ocupación % = ocupados / totales
//   puntualidad % = puntuales / cobrados · días promedio = suma_dias_pago / cobrados.
// Sin filas devuelve null (igual que cuando v_resumen_cobranza no trae el mes).
const CAMPOS_SUMA_ED = ["renta_facturada", "renta_cobrada", "recargos_cobrados", "por_vencer", "vencido", "cuartos_facturados",
  "cuartos_cobrados", "cuartos_puntuales", "suma_dias_pago", "cuartos_totales", "cuartos_ocupados"];
function sumarResumenEd(filas) {
  if (!filas.length) return null;
  const t = {};
  CAMPOS_SUMA_ED.forEach((k) => { t[k] = filas.reduce((a, f) => a + Number(f[k] || 0), 0); });
  const div = (a, b) => (b > 0 ? a / b : null);
  t.pct_cobranza = div(t.renta_cobrada, t.renta_facturada);
  t.ocupacion_pct = div(t.cuartos_ocupados, t.cuartos_totales);
  t.pct_puntualidad = div(t.cuartos_puntuales, t.cuartos_cobrados);
  t.dias_promedio_pago = div(t.suma_dias_pago, t.cuartos_cobrados);
  return t;
}

// Lista de cuartos de un <select> agrupada por edificio y piso (<optgroup>). lista = filas con cuarto/codigo,
// edificio y piso (de v_vigencia_actual o cuartos); etiqueta(x) = texto de cada opción YA escapado.
function opcionesCuartosAgrupadas(lista, { valor, etiqueta, codigo = (x) => x.cuarto ?? x.codigo } = {}) {
  const grupos = [];
  lista.forEach((x) => {
    const clave = `${x.edificio ?? ""}|${x.piso ?? ""}`;
    let g = grupos.find((y) => y.clave === clave);
    if (!g) grupos.push((g = { clave, edificio: x.edificio, piso: x.piso, filas: [] }));
    g.filas.push(x);
  });
  grupos.sort((a, b) => String(a.edificio ?? "").localeCompare(String(b.edificio ?? "")) || Number(a.piso ?? 0) - Number(b.piso ?? 0));
  const opcion = (x) => { const c = codigo(x); return `<option value="${esc(c)}" ${c === valor ? "selected" : ""}>${etiqueta ? etiqueta(x) : esc(c)}</option>`; };
  // Sin edificio/piso (vista anterior a la Fase 4): lista simple, como antes.
  if (grupos.length === 1 && grupos[0].edificio == null) return grupos[0].filas.map(opcion).join("");
  return grupos.map((g) => `<optgroup label="${esc(`Edificio ${g.edificio ?? "—"} · ${g.piso == null ? "—" : Number(g.piso) === 0 ? "Planta baja" : "Piso " + g.piso}`)}">${g.filas.map(opcion).join("")}</optgroup>`).join("");
}

// ---------- 4. Cobranza del día (con seguimiento · Fase 3) ----------
// Fuentes:
//  · v_seguimiento_cobranza: todas las columnas de v_cobranza (solo cargos SIN pago hasta el mes actual) +
//    contactos, ultimo_contacto, ultimo_medio, ultima_nota, promesa_fecha, promesa_vencida,
//    dias_desde_contacto y requiere_seguimiento. Todo lo calcula la base; aquí NO se recalcula.
//  · v_seguimiento_resumen (una fila): vencidos, requieren_seguimiento, promesas_vencidas, promesas_vigentes,
//    monto_vencido, monto_requiere_seguimiento.
//  · v_resumen_cobranza: % de cobranza del mes.
// Estados: "En gracia" y "Vencido" (cuando empieza el recargo semanal). El seguimiento se anota sobre el
// CARGO (pago_id): en un relevo hay dos cargos del mismo cuarto y mes, cada uno con su historial.
//
// Filtro por edificio y piso (4.5): v_seguimiento_cobranza se creó con "c.*" de v_cobranza ANTES de que
// v_cobranza tuviera edificio y piso, así que no trae esas columnas. Por eso, con filtro, la consulta pide solo
// los cuartos del edificio/piso elegido (.in("cuarto", …), con la lista de la tabla cuartos, que incluye los
// inactivos por si queda un cargo viejo). Las tarjetas, con filtro, salen de:
//  · las filas filtradas (mismas definiciones que v_seguimiento_resumen: Vencido, requiere_seguimiento,
//    promesa_vencida, promesa ≥ hoy), y
//  · v_resumen_cobranza_ed del mes, sumando sus filas; el % = cobrada / facturada de esas sumas.
// Sin filtro todo es exactamente lo de antes (v_seguimiento_resumen y v_resumen_cobranza).
async function vistaCobranza() {
  const cat = await catalogoEdificios();
  const conFiltro = hayFiltroEd();
  let cuartosFiltro = null;
  if (conFiltro) {
    const { data, error } = await conLimite(aplicarFiltroEd(db.from("cuartos").select("codigo")), "Cobranza · cuartos del filtro");
    if (error) throw error;
    cuartosFiltro = (data || []).map((c) => c.codigo);
  }
  let qCob = db.from("v_seguimiento_cobranza").select("*");
  if (cuartosFiltro) qCob = qCob.in("cuarto", cuartosFiltro);
  const [cob, sres, res] = await Promise.all([
    conLimite(qCob, "Cobranza"),
    conFiltro ? Promise.resolve({ data: null, error: null }) : db.from("v_seguimiento_resumen").select("*").maybeSingle(),
    conFiltro
      ? conLimite(aplicarFiltroEd(db.from("v_resumen_cobranza_ed").select("*").eq("periodo", primerDiaMesISO())), "Cobranza · resumen por edificio")
      : db.from("v_resumen_cobranza").select("*").eq("periodo", primerDiaMesISO()).maybeSingle(),
  ]);
  if (cob.error) throw cob.error;
  if (sres.error) throw sres.error;
  if (conFiltro && res.error) throw res.error;
  // Los que requieren seguimiento van arriba; dentro de cada grupo se respeta el orden de la vista
  // (más días de atraso primero). sort es estable, así que solo se reordena por la bandera de la base.
  const filas = (cob.data || []).slice().sort((a, b) => (b.requiere_seguimiento ? 1 : 0) - (a.requiere_seguimiento ? 1 : 0));
  let r, s;
  if (!conFiltro) {
    r = res.data;
    s = sres.data || {};
  } else {
    // Solo se cuentan y suman banderas e importes que ya calculó la base (no se recalcula ninguna regla).
    const suma = (l) => l.reduce((a, f) => a + Number(f.total_a_cobrar || 0), 0);
    const venc = filas.filter((f) => f.estado === "Vencido"), seg = filas.filter((f) => f.requiere_seguimiento);
    s = {
      vencidos: venc.length, monto_vencido: suma(venc),
      requieren_seguimiento: seg.length, monto_requiere_seguimiento: suma(seg),
      promesas_vencidas: filas.filter((f) => f.promesa_vencida).length,
      promesas_vigentes: filas.filter((f) => f.promesa_fecha && f.promesa_fecha >= hoyISO()).length,
    };
    r = sumarResumenEd(res.data || []);
  }
  // Suma del mismo importe que muestra cada tarjeta (total a hoy con recargo, ya calculado por la base).
  const totalPendiente = filas.reduce((a, f) => a + Number(f.total_a_cobrar || 0), 0);
  const pct = r?.pct_cobranza != null ? Math.round(r.pct_cobranza * 100) : null;
  // Relevo en el mismo mes: un cuarto puede traer dos cargos del mismo periodo (uno por inquilino).
  // Se cuentan las filas por cuarto+periodo solo para mostrar el teléfono y distinguirlas; el cargo
  // se identifica SIEMPRE por pago_id.
  const porCuartoMes = {};
  filas.forEach((f) => { const k = f.cuarto + "|" + f.periodo; porCuartoMes[k] = (porCuartoMes[k] || 0) + 1; });

  let html = `${filtroEdHTML(cat)}<div id="sin-cargo"></div><div class="kpis">
    <div class="kpi"><small>Vencidos</small><b>${esc(s.vencidos ?? 0)}</b><small>${dinero(s.monto_vencido)}</small></div>
    <div class="kpi${Number(s.requieren_seguimiento) > 0 ? " kpi-alerta" : ""}"><small>Requieren seguimiento</small><b>${esc(s.requieren_seguimiento ?? 0)}</b><small>${dinero(s.monto_requiere_seguimiento)}</small></div>
    <div class="kpi${Number(s.promesas_vencidas) > 0 ? " kpi-alerta" : ""}"><small>Promesas vencidas</small><b>${esc(s.promesas_vencidas ?? 0)}</b><small>${esc(s.promesas_vigentes ?? 0)} ${plural(s.promesas_vigentes ?? 0, "vigente", "vigentes")}</small></div>
    <div class="kpi"><small>Pendientes</small><b>${filas.length}</b><small>${dinero(totalPendiente)} · ${plural(filas.length, "cargo", "cargos")} sin pago</small></div>
    <div class="kpi" style="grid-column: span 2"><small>Cobranza de ${mesCompleto(primerDiaMesISO())}</small>
      <b>${pct == null ? "—" : pct + "%"}</b>
      ${r ? `<small>${r.cuartos_cobrados} de ${r.cuartos_facturados} ${plural(r.cuartos_facturados, "cuarto", "cuartos")} · ${dinero(r.renta_cobrada)} de ${dinero(r.renta_facturada)}</small>` : '<small>Sin cargos este mes todavía</small>'}
      <div class="barra-prog"><i style="width:${pct || 0}%"></i></div></div>
  </div>`;

  if (!filas.length) {
    html += '<p class="vacio">🎉 No hay pagos pendientes.</p>';
  } else {
    html += '<div class="lista">' + filas.map((f) => {
      const vence = f.estado === "Vencido"
        ? `Próximo recargo en ${f.proximo_recargo_en_dias} ${plural(f.proximo_recargo_en_dias, "día", "días")}`
        : `${plural(f.proximo_recargo_en_dias, "Le queda", "Le quedan")} ${f.proximo_recargo_en_dias} ${plural(f.proximo_recargo_en_dias, "día", "días")} de gracia`;
      const relevo = porCuartoMes[f.cuarto + "|" + f.periodo] > 1;
      return `<article class="tarjeta${f.requiere_seguimiento ? " seguir" : ""}">
        ${f.requiere_seguimiento ? '<span class="etq mal" style="margin-bottom:6px">⚠ Requiere seguimiento</span>' : ""}
        <div class="fila"><div><strong>${esc(f.cuarto)}</strong> · ${esc(f.inquilino)}<br>
          ${relevo ? `<span class="suave">Tel. ${esc(f.telefono || "—")} · Relevo: otro cargo del mismo mes</span><br>` : ""}
          <span class="suave">${mesCompleto(f.periodo)} · ${f.dias} ${plural(f.dias, "día", "días")}</span></div>
          <div class="monto">${dinero(f.total_a_cobrar)}</div></div>
        <div class="fila"><span class="etq ${f.estado === "Vencido" ? "mal" : "aviso"}">${esc(f.estado)}</span>
          <span class="suave">${Number(f.recargo) > 0 ? "Recargo " + dinero(f.recargo) + " · " : ""}${vence}</span></div>
        ${lineaSeguimiento(f)}
        <div class="acciones">
          <button class="btn primario" data-pagar="${esc(f.pago_id)}" type="button">Registrar pago</button>
          <button class="btn wa" data-wa="${esc(f.pago_id)}" type="button">WhatsApp</button>
          <button class="btn" data-seg="${esc(f.pago_id)}" type="button">Seguimiento${Number(f.contactos) > 0 ? ` (${esc(f.contactos)})` : ""}</button>
        </div></article>`;
    }).join("") + "</div>";
  }
  $("#contenido").innerHTML = html;
  activarFiltroEd("cobranza");
  avisoSinCargo($("#sin-cargo")).catch(console.error);
  // El cargo se busca SIEMPRE por pago_id (no por cuarto+periodo: con relevo habría dos).
  const cargo = (id) => filas.find((x) => String(x.pago_id) === id);
  const cont = $("#contenido");
  cont.querySelectorAll("[data-pagar]").forEach((b) => b.addEventListener("click", () => modalPago(cargo(b.dataset.pagar))));
  cont.querySelectorAll("[data-wa]").forEach((b) => b.addEventListener("click", () => modalWhatsApp(cargo(b.dataset.wa))));
  cont.querySelectorAll("[data-seg]").forEach((b) => b.addEventListener("click", () => detalleCargo(cargo(b.dataset.seg))));
}

// Aviso "N cuartos sin cargo este mes" (ambos roles). Fuente: v_revision, fila n = 4 (la cuenta la base).
// Se lee aparte para no retrasar la lista: si la consulta falla, la fila no llega o el resultado es 0, no se
// muestra nada. generar_cargos crea los cargos faltantes del mes en curso SIN duplicar los existentes.
async function avisoSinCargo(caja) {
  const { data, error } = await conLimite(db.from("v_revision").select("*").eq("n", 4), "Cobranza · aviso sin cargo");
  if (error) { console.error(error); return; }
  const faltan = Number(data?.[0]?.resultado);
  if (!(faltan > 0)) return;
  caja.innerHTML = `<div class="tarjeta" style="border-color: var(--ambar); margin-bottom: 10px">
    <span class="etq aviso">Aviso</span>
    <p style="margin:6px 0 0"><b>${esc(faltan)} ${plural(faltan, "cuarto", "cuartos")} sin cargo este mes</b></p>
    <div class="acciones"><button class="btn primario" id="gen-cargos" type="button">Generar cargos</button></div></div>`;
  const g = $("#gen-cargos", caja);
  g.onclick = async () => {
    const periodo = primerDiaMesISO();
    if (!confirm(`¿Generar los cargos de ${mesCompleto(periodo)}?\n\nSe crean solo los que faltan; los que ya existen no se duplican.`)) return;
    g.disabled = true; // evita doble clic
    const { data: n, error: err } = await db.rpc("generar_cargos", { p_periodo: periodo });
    g.disabled = false;
    if (err) return falla(err);
    aviso(`${n} ${plural(n, "cargo generado", "cargos generados")}`);
    if (estado.tab === "cobranza") irA("cobranza"); // vuelve a leer la lista y el aviso
  };
}

// Renglón de seguimiento de un cargo: último contacto (medio y fecha), promesa y si ya venció.
// Los valores vienen de v_seguimiento_cobranza; promesa_vencida la calcula la base.
function lineaSeguimiento(f) {
  const partes = [];
  partes.push(f.ultimo_contacto
    ? `Último contacto: ${esc(f.ultimo_medio)} · ${fechaCorta(f.ultimo_contacto)}`
    : "Sin contactos");
  if (f.promesa_fecha) partes.push(`Promesa: ${diaMes(f.promesa_fecha)}`);
  return `<p class="suave" style="margin:6px 0 0">${partes.join(" · ")}
    ${f.promesa_vencida ? ' <span class="etq mal">Promesa vencida</span>' : ""}</p>
    ${f.ultima_nota ? `<p class="suave" style="margin:2px 0 0">📝 ${esc(f.ultima_nota)}</p>` : ""}`;
}

// ---------- 4b. Seguimiento de un cargo ----------
// Historial: v_contactos_cobranza filtrado por pago_id (id, fecha_contacto, medio, nota, promesa_fecha,
// creado_por, registrado_por, creado_en, cargo_pagado). Acciones: anotar contacto (rpc registrar_contacto),
// WhatsApp (rpc fn_mensaje_cobranza) y borrar (rpc borrar_contacto).
// Borrar: el propietario cualquiera; el administrador solo uno suyo de las últimas 24 horas. El botón se
// oculta cuando no aplica, pero la regla la aplica la base.
async function detalleCargo(f) {
  const { data, error } = await conLimite(db.from("v_contactos_cobranza").select("*").eq("pago_id", f.pago_id), "Historial de contactos");
  if (error) return falla(error);
  const hist = data || [];
  const esProp = estado.rol === "propietario";
  const puedeBorrar = (c) => esProp || (estado.uid && c.creado_por === estado.uid && Date.now() - new Date(c.creado_en).getTime() < 24 * 3600 * 1000);
  const m = $("#modal");
  m.innerHTML = `<h2>${esc(f.cuarto)} · ${esc(f.inquilino)}</h2>
    <p class="suave">${mesCompleto(f.periodo)} · ${esc(f.estado)} · ${dinero(f.total_a_cobrar)}</p>
    ${lineaSeguimiento(f)}
    <div class="acciones">
      <button class="btn primario" id="dc-anotar" type="button">＋ Anotar contacto</button>
      <button class="btn wa" id="dc-wa" type="button">WhatsApp</button></div>
    <h3 style="margin-top:14px">Historial</h3>
    <div class="lista">${hist.map((c) => `
      <div class="tarjeta">
        <div class="fila"><div><b>${esc(c.medio)}</b> · ${fechaCorta(c.fecha_contacto)}
          ${c.promesa_fecha ? `<br><span class="etq info">Promesa: ${diaMes(c.promesa_fecha)}</span>` : ""}
          ${c.nota ? `<br>${esc(c.nota)}` : ""}
          <br><span class="suave">Anotó ${esc(c.registrado_por || "—")}${c.creado_en ? " · " + fechaHora(c.creado_en) : ""}</span></div>
          ${puedeBorrar(c) ? `<button class="btn texto" data-borrar="${esc(c.id)}" type="button" aria-label="Borrar contacto">Borrar</button>` : ""}</div>
      </div>`).join("") || '<p class="vacio">Sin contactos anotados.</p>'}</div>
    <div class="acciones"><button class="btn" id="dc-cerrar" type="button">Cerrar</button></div>`;
  if (!m.open) m.showModal();
  $("#dc-cerrar").onclick = () => m.close();
  $("#dc-anotar").onclick = () => modalContacto(f);
  $("#dc-wa").onclick = () => modalWhatsApp(f);
  m.querySelectorAll("[data-borrar]").forEach((b) => b.addEventListener("click", async () => {
    const c = hist.find((x) => String(x.id) === b.dataset.borrar);
    if (!confirm(`¿Borrar el contacto por ${c.medio} del ${fechaCorta(c.fecha_contacto)}?`)) return;
    b.disabled = true;
    const { error: e2 } = await db.rpc("borrar_contacto", { p_id: c.id });
    b.disabled = false;
    if (e2) return falla(e2);
    aviso("Contacto borrado");
    await refrescarCargo(f);
  }));
}

// Tras anotar o borrar: vuelve a leer el cargo (último contacto, promesa) y redibuja el detalle y la lista.
async function refrescarCargo(f) {
  if (estado.tab === "cobranza") vistaCobranza().catch(falla);
  const { data, error } = await db.from("v_seguimiento_cobranza").select("*").eq("pago_id", f.pago_id).maybeSingle();
  if (error) return falla(error);
  if (!data) { $("#modal").close(); return; } // ya no está pendiente
  detalleCargo(data);
}

// Anotar contacto. Medio: WhatsApp, Llamada o Presencial. La base exige nota o promesa, valida las fechas
// (contacto no futuro ni anterior al mes del cargo; promesa no antes del contacto ni a más de dias_max_promesa).
function modalContacto(f, medio = "") {
  const m = $("#modal");
  const MEDIOS = ["WhatsApp", "Llamada", "Presencial"];
  m.innerHTML = `<form method="dialog" id="form-ct">
    <h2>Anotar contacto</h2>
    <p class="suave">${esc(f.cuarto)} · ${esc(f.inquilino)} · ${mesCompleto(f.periodo)}</p>
    <div class="dos-col">
      <label>Medio <select id="ct-medio" required>
        ${medio ? "" : '<option value="">Elige…</option>'}
        ${MEDIOS.map((x) => `<option ${x === medio ? "selected" : ""}>${x}</option>`).join("")}</select></label>
      <label>Fecha del contacto <input type="date" id="ct-fecha" value="${hoyISO()}" max="${hoyISO()}" required></label>
    </div>
    <label>Nota <textarea id="ct-nota" rows="3" maxlength="500" placeholder="Qué se habló"></textarea></label>
    <label>Promesa de pago (opcional) <input type="date" id="ct-promesa" min="${hoyISO()}"></label>
    <p class="suave" style="margin-top:4px">Escribe una nota o la fecha prometida. La promesa del último contacto es la que cuenta.</p>
    <div class="acciones">
      <button class="btn primario" id="ct-ok" type="submit">Guardar</button>
      <button class="btn" type="button" id="ct-cancel">Cancelar</button></div>
  </form>`;
  if (!m.open) m.showModal();
  $("#ct-cancel").onclick = () => detalleCargo(f);
  $("#form-ct").onsubmit = async (ev) => {
    ev.preventDefault();
    const ok = $("#ct-ok");
    ok.disabled = true;
    const { error } = await db.rpc("registrar_contacto", {
      p_pago_id: f.pago_id,
      p_medio: $("#ct-medio").value,
      p_nota: $("#ct-nota").value.trim() || null,
      p_promesa: $("#ct-promesa").value || null,
      p_fecha: $("#ct-fecha").value || null,
    });
    ok.disabled = false;
    if (error) return falla(error);
    aviso("Contacto anotado");
    await refrescarCargo(f);
  };
}

// WhatsApp de cobranza. El texto lo arma la base (rpc fn_mensaje_cobranza con p_pago_id y p_tipo); la primera
// vez sin tipo para que la base elija (promesa vencida → promesa; vencido → vencido; en gracia → recordatorio).
// El usuario puede cambiar el tipo y editar el texto. Se abre wa.me con telefono_wa (con código de país);
// si viene null falta un teléfono válido y solo se ofrece copiar el mensaje. La app nunca envía nada sola.
async function modalWhatsApp(f) {
  const m = $("#modal");
  const pedir = async (tipo) => {
    const { data, error } = await db.rpc("fn_mensaje_cobranza", tipo ? { p_pago_id: f.pago_id, p_tipo: tipo } : { p_pago_id: f.pago_id });
    if (error) { falla(error); return null; }
    return data;
  };
  const r = await pedir(null);
  if (!r) return;
  const TIPOS = [["recordatorio", "Recordatorio"], ["vencido", "Vencido"], ["promesa", "Promesa vencida"]];
  m.innerHTML = `<h2>WhatsApp</h2>
    <p class="suave">${esc(f.cuarto)} · ${esc(f.inquilino)} · ${mesCompleto(f.periodo)}${r.telefono ? " · Tel. " + esc(r.telefono) : ""}</p>
    <label>Tipo de mensaje <select id="wa-tipo">${TIPOS.map(([v, t]) => `<option value="${v}" ${v === r.tipo ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    <label>Mensaje (puedes editarlo) <textarea id="wa-msg" rows="7"></textarea></label>
    ${r.telefono_wa ? "" : `<p style="margin-top:8px"><span class="etq mal">Sin teléfono válido</span> Este inquilino no tiene un teléfono de 10 dígitos. Copia el mensaje y envíalo por otro medio, o corrige el teléfono en Más › Inquilinos.</p>`}
    <div class="acciones">
      ${r.telefono_wa ? '<button class="btn wa" id="wa-abrir" type="button">Abrir WhatsApp</button>' : ""}
      <button class="btn" id="wa-copiar" type="button">Copiar mensaje</button>
      <button class="btn" id="wa-cancel" type="button">Cerrar</button></div>
    <div id="wa-despues" hidden class="tarjeta" style="margin-top:10px">
      <p style="margin:0">¿Enviaste el mensaje? Anótalo para el seguimiento.</p>
      <div class="acciones"><button class="btn primario" id="wa-anotar" type="button">＋ Anotar contacto (WhatsApp)</button></div></div>`;
  $("#wa-msg").value = r.mensaje || ""; // con .value: el texto no pasa por HTML
  if (!m.open) m.showModal();
  $("#wa-cancel").onclick = () => m.close();
  $("#wa-tipo").onchange = async (e) => {
    const nuevo = await pedir(e.target.value);
    if (nuevo) $("#wa-msg").value = nuevo.mensaje || "";
  };
  const despues = () => { $("#wa-despues").hidden = false; };
  $("#wa-copiar").onclick = async () => {
    try { await navigator.clipboard.writeText($("#wa-msg").value); aviso("Mensaje copiado"); }
    catch { $("#wa-msg").select(); aviso("Selecciona el texto y cópialo a mano", true); }
    despues();
  };
  const abrir = $("#wa-abrir");
  if (abrir) abrir.onclick = () => {
    abrirWhatsApp(r.telefono_wa, $("#wa-msg").value);
    despues();
  };
  // Al volver de WhatsApp se ofrece anotar el contacto con el medio ya puesto.
  $("#wa-anotar").onclick = () => modalContacto(f, "WhatsApp");
}

// ---------- 5. Registrar pago ----------
// Ventana de captura. Solo se piden fecha y método. Al guardar, la función registrar_pago de la base:
//  1) solo actúa sobre un cargo pendiente (no permite pagar dos veces),
//  2) rechaza fechas futuras,
//  3) FIJA el recargo y el descuento según la FECHA DE PAGO capturada (como "congelar" la fila en el Excel),
//  4) rechaza cambios en meses cerrados. Si algo falla, el mensaje de la base se muestra tal cual.
// f.pago_id identifica el cargo exacto: se envía siempre como p_pago_id (relevo en el mismo mes).
function modalPago(f) {
  const m = $("#modal");
  // Abre con Transferencia (se busca por nombre, sin importar mayúsculas ni acentos; si no existe, la primera).
  const porDefecto = estado.metodos.find((n) => sinAcentos(n).trim() === "transferencia") ?? estado.metodos[0];
  const opciones = estado.metodos.map((n) => `<option ${n === porDefecto ? "selected" : ""}>${esc(n)}</option>`).join("");
  m.innerHTML = `<form method="dialog" id="form-pago">
    <h2>Registrar pago</h2>
    <p class="suave">${esc(f.cuarto)} · ${esc(f.inquilino)} · ${mesCompleto(f.periodo)}</p>
    <div class="tarjeta" style="margin-top:10px">
      <div class="fila"><span>Total a la fecha de hoy</span><b>${dinero(f.total_a_cobrar)}</b></div>
      <p class="suave" style="margin-top:6px">El recargo y el descuento se calculan con la fecha de pago que captures.</p></div>
    <label>Fecha de pago <input type="date" id="pago-fecha" value="${hoyISO()}" max="${hoyISO()}" required></label>
    <label>Método <select id="pago-metodo">${opciones}</select></label>
    <div class="acciones">
      <button class="btn primario" id="pago-ok" type="submit">Guardar pago</button>
      <button class="btn" type="button" id="pago-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  $("#pago-cancel").onclick = () => m.close();
  $("#form-pago").onsubmit = async (e) => {
    e.preventDefault();
    const ok = $("#pago-ok");
    ok.disabled = true; // evita doble clic = doble registro
    // registrar_pago devuelve la fila de pagos ya guardada: id, total (renta + recargo − descuento, fijado
    // con la fecha de pago capturada), fecha_pago y metodo.
    const { data: pago, error } = await db.rpc("registrar_pago", {
      p_cuarto: f.cuarto, p_periodo: f.periodo, p_fecha: $("#pago-fecha").value, p_metodo: $("#pago-metodo").value,
      p_pago_id: f.pago_id,
    });
    ok.disabled = false;
    if (error) return falla(error);
    aviso(`Pago de ${f.cuarto} registrado`);
    irA(estado.tab); // la lista (Cobranza o Pagos) se refresca detrás del panel
    panelPagoRegistrado(f, pago);
  };
}

// Panel "Pago registrado" (Cobranza y Pagos usan el mismo flujo de modalPago). Muestra el resumen del pago y el
// botón para mandar el recibo por WhatsApp. NO se cierra solo: ni al refrescarse la lista ni con la tecla Esc;
// solo con "Cerrar". El recibo se pide a la base al abrir el panel (rpc fn_mensaje_recibo) para saber de una vez
// si el inquilino tiene teléfono válido; así el botón abre WhatsApp al instante. El texto no se guarda ni se modifica.
async function panelPagoRegistrado(f, pago) {
  const m = $("#modal");
  const pagoId = pago?.id ?? f.pago_id;
  const marca = {}; m._panelPago = marca; // si el panel se cierra o se reemplaza antes de que responda la base, no se pinta
  m.innerHTML = `<h2>✅ Pago registrado</h2>
    <div class="tarjeta" style="margin-top:10px">
      <div class="fila"><span>Cuarto</span><b>${esc(f.cuarto)} · ${esc(f.inquilino)}</b></div>
      <div class="fila"><span>Mes</span><b>${mesCompleto(f.periodo)}</b></div>
      <div class="fila"><span>Total pagado</span><b>${dinero(pago?.total ?? f.total_a_cobrar)}</b></div>
      ${pago?.fecha_pago ? `<div class="fila"><span>Pagó el</span><b>${fechaCorta(pago.fecha_pago)}${pago.metodo ? " · " + esc(pago.metodo) : ""}</b></div>` : ""}
    </div>
    <p class="suave" id="rec-estado" style="margin-top:10px">Preparando el recibo…</p>
    <div class="acciones">
      <button class="btn wa" id="rec-enviar" type="button" hidden>Enviar recibo por WhatsApp</button>
      <button class="btn" id="rec-cerrar" type="button">Cerrar</button></div>`;
  if (!m.open) m.showModal();
  m.oncancel = (e) => e.preventDefault(); // Esc no lo cierra
  // Atrás de Android (G15): Chrome cierra los diálogos con Atrás como si fuera Esc y, tras una segunda pulsación sin
  // tocar la pantalla, ya no deja impedirlo. Si el panel se cerró sin «Cerrar» (la marca sigue puesta), se vuelve a mostrar.
  m.addEventListener("close", function reabrirPanel() {
    if (m._panelPago === marca) { m.showModal(); m.addEventListener("close", reabrirPanel, { once: true }); return; }
    m.oncancel = null; m._panelPago = null;
  }, { once: true });
  $("#rec-cerrar").onclick = () => { m.oncancel = null; m._panelPago = null; m.close(); };

  const { data, error } = await db.rpc("fn_mensaje_recibo", { p_pago_id: pagoId });
  if (m._panelPago !== marca || !m.open) return;
  const estadoRec = $("#rec-estado");
  if (error) { estadoRec.textContent = error.message || "No se pudo preparar el recibo."; estadoRec.className = "error"; return; }
  if (!data?.telefono_wa) {
    estadoRec.innerHTML = '<span class="etq mal">Sin teléfono</span> Este inquilino no tiene un teléfono válido registrado. Agrégalo en su ficha para poder enviar el recibo.';
    estadoRec.className = "";
    return;
  }
  estadoRec.textContent = "Se abre WhatsApp con el recibo escrito; solo toca Enviar.";
  const enviar = $("#rec-enviar");
  enviar.hidden = false;
  enviar.onclick = () => abrirWhatsApp(data.telefono_wa, data.mensaje);
}

// ---------- 6a. Pagos (consulta por mes) ----------
// Fuente: v_pagos. Un pago "🔒 Cerrado" es historial fijo: ya no cambia aunque cambien rentas o inquilinos.
// Si el cargo está pendiente, el total mostrado se recalcula con la fecha de HOY (recargo en curso).
async function vistaPagos() {
  // Meses del selector: v_estado_meses trae UNA fila por mes con cargos (agrupa la misma tabla pagos que v_pagos),
  // así no se leen todos los cargos (con 52 cuartos pasarían de 1,000 filas en año y medio). La leen ambos roles.
  const { data: periodos, error: e1 } = await conLimite(db.from("v_estado_meses").select("periodo").order("periodo", { ascending: false }), "Pagos · meses");
  if (e1) throw e1;
  const lista = [...new Set((periodos || []).map((p) => p.periodo))];
  if (!estado.filtroPagos.periodo) estado.filtroPagos.periodo = lista.includes(primerDiaMesISO()) ? primerDiaMesISO() : (lista[0] || "");
  const per = estado.filtroPagos.periodo;
  const cat = await catalogoEdificios();
  let filas = [];
  if (per) {
    // Filtro por edificio y piso (4.5) en la consulta: v_pagos trae edificio y piso al final.
    const { data, error } = await conLimite(aplicarFiltroEd(db.from("v_pagos").select("*").eq("periodo", per)).order("cuarto"), "Pagos del mes");
    if (error) throw error;
    filas = data || [];
  }
  const q = estado.filtroPagos.cuarto.trim().toLowerCase();
  if (q) filas = filas.filter((f) => f.cuarto.toLowerCase().includes(q) || String(f.inquilino_nombre).toLowerCase().includes(q));
  const pagado = filas.filter((f) => f.estado === "Pagado").reduce((s, f) => s + Number(f.total_actual), 0);
  // Relevo en el mismo mes: si un cuarto tiene dos cargos en el periodo, se muestran por separado con
  // nombre y teléfono. v_pagos no trae teléfono: se toma de v_estancias por estancia_id.
  const porCuarto = {};
  filas.forEach((f) => { porCuarto[f.cuarto] = (porCuarto[f.cuarto] || 0) + 1; });
  const idsRelevo = [...new Set(filas.filter((f) => porCuarto[f.cuarto] > 1 && f.estancia_id != null).map((f) => f.estancia_id))];
  const telPorEstancia = {};
  if (idsRelevo.length) {
    const { data: est, error: e2 } = await conLimite(db.from("v_estancias").select("estancia_id,telefono").in("estancia_id", idsRelevo), "Pagos · teléfonos de relevo");
    if (e2) throw e2;
    (est || []).forEach((x) => { telPorEstancia[x.estancia_id] = x.telefono; });
  }

  $("#contenido").innerHTML = `
    ${filtroEdHTML(cat)}
    <div class="acciones" style="margin-top:0"><button class="btn" id="ir-adelantos" type="button">⏩ Adelantar pago</button></div>
    <div class="filtros filtros-mes">
      <label>Mes <select id="f-periodo">${lista.map((p) => `<option value="${p}" ${p === per ? "selected" : ""}>${mesCompleto(p)}</option>`).join("")}</select></label>
      <label>Buscar <input id="f-cuarto" placeholder="Cuarto o nombre" value="${esc(estado.filtroPagos.cuarto)}"></label>
    </div>
    <p class="suave" style="margin-top:10px">${filas.length} ${plural(filas.length, "cuarto", "cuartos")} · cobrado ${dinero(pagado)}</p>
    <div class="lista">${filas.map((f) => {
      const pend = f.estado === "Debe";
      const relevo = porCuarto[f.cuarto] > 1;
      const tag = f.cerrado ? '<span class="etq info">🔒 Cerrado</span>' : pend ? '<span class="etq mal">Debe</span>' : '<span class="etq ok">Pagado</span>';
      // ajuste (de v_pagos): null = cargo normal; con texto = importe ajustado a propósito por la base
      // ('Prorrateo de ingreso' o 'Ajuste por salida'). Se muestra como etiqueta para que no parezca error.
      const etqAjuste = f.ajuste ? `<br><span class="etq aviso" style="margin-top:4px">${esc(f.ajuste)}</span>` : "";
      return `<article class="tarjeta">
        <div class="fila"><div><strong>${esc(f.cuarto)}</strong> · ${esc(f.inquilino_nombre)}<br>
          ${relevo ? `<span class="suave">Tel. ${esc(telPorEstancia[f.estancia_id] || "—")} · Relevo: otro cargo del mismo mes</span><br>` : ""}
          <span class="suave">${pend ? "Sin pago · " + f.dias + " días" : "Pagó el " + fechaCorta(f.fecha_pago) + " · " + esc(f.metodo || "")}</span></div>
          <div style="text-align:right"><div class="monto">${dinero(f.total_actual)}</div>${tag}${etqAjuste}</div></div>
        ${Number(f.recargo_actual) > 0 || Number(f.descuento_actual) > 0 ? `<p class="suave" style="margin:6px 0 0">Renta ${dinero(f.renta)}${Number(f.recargo_actual) > 0 ? " + recargo " + dinero(f.recargo_actual) : ""}${Number(f.descuento_actual) > 0 ? " − descuento " + dinero(f.descuento_actual) : ""}</p>` : ""}
        ${pend ? `<div class="acciones"><button class="btn primario" data-pg="${esc(f.id)}">Registrar pago</button></div>`
               : !f.cerrado ? `<div class="acciones"><button class="btn wa" type="button" data-rec="${esc(f.id)}">Enviar recibo</button></div>` : ""}
      </article>`;
    }).join("") || '<p class="vacio">Sin registros.</p>'}</div>`;

  activarFiltroEd("pagos");
  $("#ir-adelantos").onclick = () => irA("adelantos");
  $("#f-periodo").onchange = (e) => { estado.filtroPagos.periodo = e.target.value; irA("pagos"); };
  $("#f-cuarto").oninput = (e) => {
    estado.filtroPagos.cuarto = e.target.value;
    clearTimeout(vistaPagos._t);
    vistaPagos._t = setTimeout(() => irA("pagos"), 350);
  };
  $("#contenido").querySelectorAll("[data-pg]").forEach((b) => b.addEventListener("click", () => {
    // En v_pagos el identificador del cargo es la columna id (= pago_id).
    const f = filas.find((x) => String(x.id) === b.dataset.pg);
    modalPago({ pago_id: f.id, cuarto: f.cuarto, inquilino: f.inquilino_nombre, periodo: f.periodo, total_a_cobrar: f.total_actual });
  }));
  // Reenviar el recibo por WhatsApp: solo en cargos pagados de meses NO cerrados (v_pagos.cerrado = false).
  // La base vuelve a validar que el cargo esté pagado.
  $("#contenido").querySelectorAll("[data-rec]").forEach((b) => b.addEventListener("click", () => enviarRecibo(Number(b.dataset.rec), b)));
}

// ---------- 6a-bis. Adelantar pago (Fase 4 · 4.7 · propietario y administrador) ----------
// Registrar la renta del MES SIGUIENTE (solo uno por delante) de un inquilino cuyo mes en curso ya está pagado.
// Fuentes (requiere 15_fase4_pagos_adelantados.sql):
//  · v_pagos_adelantables: una fila por inquilino actual con cuarto, edificio, piso, inquilino, telefono,
//    estancia_id, periodo (día 1 del mes siguiente), renta (de ese mes; null sin vigencia), mes_actual_pagado,
//    ya_adelantado, fecha_pago, pago_id, puede y motivo (texto en español cuando puede = false).
//  · rpc registrar_pago_adelantado({p_cuarto, p_fecha, p_metodo, p_estancia_id}) → la fila de pagos ya guardada
//    (id, total, fecha_pago, metodo). Crea el cargo del mes siguiente si no existía, recargo $0 y, si es el mes del
//    descuento y el propietario ya confirmó el Pronto Pago, aplica el descuento.
// La app NO decide nada: el mes, si se puede y por qué no vienen de la vista; el importe final lo devuelve la base.
// El adelanto queda como pagado del mes siguiente: no cambia Cobranza, Pagos ni métricas del mes en curso.
async function vistaAdelantos() {
  const cat = await catalogoEdificios();
  // Filtro por edificio y piso (4.5) en la consulta; orden por cuarto (y estancia, por si hay dos inquilinos).
  const { data, error } = await conLimite(aplicarFiltroEd(db.from("v_pagos_adelantables").select("*"))
    .order("cuarto").order("estancia_id"), "Adelantar pago");
  if (error) throw error;
  const filas = data || [];
  const periodo = filas.find((f) => f.periodo)?.periodo;
  // Resumen con las filas del filtro de edificio/piso (sin contar el buscador).
  const pueden = filas.filter((f) => f.puede).length, yaAdel = filas.filter((f) => f.ya_adelantado).length;
  const qq = estado.adelQ.trim().toLowerCase();
  const lista = filas.filter((f) => !qq || String(f.cuarto).toLowerCase().includes(qq) || String(f.inquilino || "").toLowerCase().includes(qq));
  // Un cuarto con dos filas (dos inquilinos este mes): la base pide p_estancia_id para saber cuál.
  const porCuarto = {};
  filas.forEach((f) => { porCuarto[f.cuarto] = (porCuarto[f.cuarto] || 0) + 1; });
  const clave = (f) => `${f.cuarto}|${f.estancia_id}`;

  // Agrupado por edificio y piso (en el orden de cuartos que ya trae la consulta).
  const grupos = [];
  lista.forEach((f) => {
    const k = `${f.edificio ?? ""}|${f.piso ?? ""}`;
    let g = grupos.find((x) => x.k === k);
    if (!g) grupos.push((g = { k, edificio: f.edificio, piso: f.piso, filas: [] }));
    g.filas.push(f);
  });
  grupos.sort((a, b) => String(a.edificio ?? "").localeCompare(String(b.edificio ?? "")) || Number(a.piso ?? 0) - Number(b.piso ?? 0));
  const nombreEd = (e) => cat.edificios.find((x) => x.codigo === e)?.nombre || "Edificio " + (e ?? "—");
  // Ya adelantado: etiqueta verde junto al monto. Sin botón y sin adelanto: el motivo de la base en su propia línea.
  const pagadoEl = (f) => f.ya_adelantado ? `<span class="etq ok">Pagado el ${fechaCorta(f.fecha_pago)}</span>` : "";
  const motivo = (f) => !f.ya_adelantado && !f.puede ? `<p style="margin:6px 0 0"><span class="etq gris">${esc(f.motivo || "No disponible")}</span></p>` : "";

  $("#contenido").innerHTML = `
    ${filtroEdHTML(cat)}
    <h3 class="titulo-pantalla sub" style="margin:0 0 4px">${periodo ? "Pago adelantado de " + mesDe(periodo) : "Pago adelantado del mes siguiente"}</h3>
    <p class="suave" style="margin:0 0 10px">Solo un mes por delante y solo si el mes en curso ya está pagado.</p>
    <p class="suave"><b>${pueden}</b> ${plural(pueden, "puede", "pueden")} adelantar · <b>${yaAdel}</b> ${plural(yaAdel, "ya adelantó", "ya adelantaron")}</p>
    <label>Buscar <input id="ad-q" placeholder="Cuarto o nombre" value="${esc(estado.adelQ)}"></label>
    ${grupos.length ? grupos.map((g) => `
      <h3 class="gc-grupo">${esc(nombreEd(g.edificio))} · ${g.piso == null ? "—" : Number(g.piso) === 0 ? "Planta baja" : "Piso " + esc(g.piso)}</h3>
      <div class="lista">${g.filas.map((f) => `
        <article class="tarjeta">
          <div class="fila"><div><strong>${esc(f.cuarto)}</strong> · ${esc(f.inquilino)}<br>
            <span class="suave">${mesCompleto(f.periodo)}${porCuarto[f.cuarto] > 1 ? " · Dos inquilinos este mes" : ""}</span></div>
            <div style="text-align:right"><div class="monto">${f.renta != null ? dinero(f.renta) : "—"}</div>${pagadoEl(f)}</div></div>
          ${motivo(f)}
          ${f.puede ? `<div class="acciones"><button class="btn primario" data-adel="${esc(clave(f))}" type="button">Registrar pago adelantado</button></div>` : ""}
        </article>`).join("")}</div>`).join("")
      : `<p class="vacio">${filas.length ? "Sin resultados con esta búsqueda." : "No hay inquilinos vigentes con este filtro."}</p>`}`;

  activarFiltroEd("adelantos");
  $("#ad-q").oninput = (e) => {
    estado.adelQ = e.target.value;
    clearTimeout(vistaAdelantos._t);
    vistaAdelantos._t = setTimeout(() => irA("adelantos"), 350);
  };
  $("#contenido").querySelectorAll("[data-adel]").forEach((b) => b.addEventListener("click", () => {
    const f = filas.find((x) => clave(x) === b.dataset.adel);
    if (f) modalAdelanto(f, porCuarto[f.cuarto] > 1);
  }));
}

// Hoja "Registrar pago adelantado". f = fila de v_pagos_adelantables; dosFilas = el cuarto trae dos inquilinos (se
// manda p_estancia_id). La fecha va de hoy − 31 días a hoy (la base lo vuelve a revisar). Si la base responde con
// error, la hoja se queda abierta con su mensaje tal cual. Al guardar: aviso, recarga de la lista y el MISMO panel de
// recibo por WhatsApp del pago normal (panelPagoRegistrado), con el id del pago devuelto.
function modalAdelanto(f, dosFilas) {
  const m = $("#modal");
  const porDefecto = estado.metodos.find((n) => sinAcentos(n).trim() === "transferencia") ?? estado.metodos[0];
  const opciones = estado.metodos.map((n) => `<option ${n === porDefecto ? "selected" : ""}>${esc(n)}</option>`).join("");
  // Nota de Pronto Pago solo como aviso (enero es el mes del descuento); la base decide si aplica.
  const esEnero = String(f.periodo).slice(5, 7) === "01";
  m.innerHTML = `<form method="dialog" id="form-adel">
    <h2>Registrar pago adelantado</h2>
    <p class="suave">${esc(f.cuarto)} · ${esc(f.inquilino)} · ${mesCompleto(f.periodo)}</p>
    <div class="tarjeta" style="margin-top:10px">
      <div class="fila"><span>Renta de ${mesDe(f.periodo)}</span><b>${f.renta != null ? dinero(f.renta) : "—"}</b></div>
      <p class="suave" style="margin-top:6px">Sin recargo: se paga antes de que empiece el mes.</p>
      ${esEnero ? '<p class="suave" style="margin-top:6px"><span class="etq info">Pronto Pago</span> Si tiene Pronto Pago confirmado, el descuento se aplica al registrar.</p>' : ""}</div>
    <label>Fecha de pago <input type="date" id="ad-fecha" value="${hoyISO()}" min="${diasAtrasISO(31)}" max="${hoyISO()}" required></label>
    <label>Método <select id="ad-metodo">${opciones}</select></label>
    <p class="error" id="ad-error" role="alert"></p>
    <div class="acciones">
      <button class="btn primario" id="ad-ok" type="submit">Guardar pago</button>
      <button class="btn" type="button" id="ad-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  $("#ad-cancel").onclick = () => m.close();
  $("#form-adel").onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#ad-error"), ok = $("#ad-ok");
    err.textContent = "";
    const fecha = $("#ad-fecha").value, metodo = $("#ad-metodo").value;
    if (!fecha) { err.textContent = "La fecha de pago es obligatoria."; return; }
    if (!confirm(`Vas a registrar el pago de ${mesDe(f.periodo)} de ${f.cuarto} · ${f.inquilino} · ${f.renta != null ? dinero(f.renta) : "—"} · ${fechaNumerica(fecha)} · ${metodo}. ¿Confirmas?`)) return;
    ok.disabled = true; // evita doble clic = doble registro
    const args = { p_cuarto: f.cuarto, p_fecha: fecha, p_metodo: metodo };
    if (dosFilas) args.p_estancia_id = f.estancia_id;
    const { data: pago, error } = await db.rpc("registrar_pago_adelantado", args);
    ok.disabled = false;
    if (error) { err.textContent = error.message || "No se pudo registrar el pago."; return; } // la hoja se queda abierta
    aviso("Pago adelantado registrado");
    irA(estado.tab); // la lista se recarga detrás del panel
    // Mismo panel y recibo que el pago normal: total, fecha y método salen de la fila que devolvió la base.
    panelPagoRegistrado({ cuarto: f.cuarto, inquilino: f.inquilino, periodo: f.periodo, total_a_cobrar: f.renta, pago_id: pago?.id }, pago);
  };
}

// ---------- 6b. Cuartos e inquilinos ----------
// Fuente: v_vigencia_actual. La ocupación NO es un dato capturado: sale de la vigencia (renta + inquilino)
// que cubre el mes actual. Sin vigencia vigente el cuarto aparece como "Vacío".
// Piso junto al código del cuarto: 0 → "PB", 1 → "Piso 1". Sin dato (vista anterior a la Fase 4) no se muestra.
function etqPiso(piso) {
  if (piso == null || piso === "") return "";
  return ` <span class="etq info">${Number(piso) === 0 ? "PB" : "Piso " + esc(piso)}</span>`;
}
// Bloque "Edificios y pisos" (v_edificios_pisos). r = respuesta {data, error} de la consulta. Si la vista falla
// no se rompe la pantalla Cuartos: se muestra el mensaje de la base dentro del bloque.
function bloqueEdificios(r) {
  if (r.error) return `<article class="tarjeta" style="margin-top:10px"><h3>🏢 Edificios y pisos</h3><p class="error">${esc(r.error.message || "No se pudo leer la vista de edificios.")}</p></article>`;
  const filas = r.data || [];
  if (!filas.length) return "";
  // Desplegable (revisión de diseño Q1): cerrado por omisión en el celular (< 600 px) y abierto en pantallas anchas.
  // El resumen de la línea del título suma las filas de la vista (mismos datos y palabras que cada renglón).
  const abierto = window.matchMedia("(min-width: 600px)").matches ? " open" : "";
  const suma = (k) => filas.reduce((t, e) => t + Number(e[k] || 0), 0);
  return `<details class="tarjeta edificios" style="margin-top:10px"${abierto}>
    <summary><h3>🏢 Edificios y pisos</h3><span class="suave edif-resumen">${suma("cuartos")} ${plural(suma("cuartos"), "cuarto", "cuartos")} · ${suma("ocupados")} ${plural(suma("ocupados"), "ocupado", "ocupados")} · ${suma("vacios")} ${plural(suma("vacios"), "vacío", "vacíos")}</span></summary>
    ${filas.map((e) => `<div class="fila edif-fila">
      <div><b>${esc(e.edificio_nombre || e.edificio)} · ${esc(e.piso_nombre)}</b>
        ${Number(e.por_abrir) > 0 ? `<br><span class="suave">Por abrir: ${esc(e.por_abrir)}${e.abre_el ? ` (a partir del ${fechaLarga(e.abre_el)})` : ""}</span>` : ""}</div>
      ${Number(e.cuartos) > 0 ? `<div class="edif-num"><span>${esc(e.cuartos)} ${plural(e.cuartos, "cuarto", "cuartos")}</span>
        <span class="etq ok">${esc(e.ocupados)} ${plural(e.ocupados, "ocupado", "ocupados")}</span>
        <span class="etq aviso">${esc(e.vacios)} ${plural(e.vacios, "vacío", "vacíos")}</span></div>` : ""}</div>`).join("")}
  </details>`;
}

// Fase 4: v_vigencia_actual trae además edificio, piso (0 = planta baja) y existe_desde. El bloque
// "Edificios y pisos" (solo consulta, ambos roles) sale de v_edificios_pisos: una fila por edificio y piso con
// cuartos, ocupados, vacíos y por_abrir / abre_el (cuartos que aún no existen). Se pinta en el orden de la vista.
// Filtro por edificio y piso (4.5): se aplica en la consulta de v_vigencia_actual y del bloque de edificios;
// los contadores (ocupados / total y renta mensual) salen de esas filas, así que respetan el filtro.
async function vistaCuartos() {
  const cat = await catalogoEdificios();
  const [vig, edif] = await Promise.all([
    conLimite(aplicarFiltroEd(db.from("v_vigencia_actual").select("*")).order("cuarto"), "Cuartos"),
    conLimite(aplicarFiltroEd(db.from("v_edificios_pisos").select("*")), "Edificios y pisos"),
  ]);
  const { data, error } = vig;
  if (error) throw error;
  const q = estado.busquedaCuartos.trim().toLowerCase();
  const filas = (data || []).filter((c) => !q || c.cuarto.toLowerCase().includes(q) || String(c.inquilino || "").toLowerCase().includes(q));
  const ocupados = (data || []).filter((c) => c.estado === "Activo");
  const renta = ocupados.reduce((s, c) => s + Number(c.total || 0), 0);

  $("#contenido").innerHTML = `
    ${filtroEdHTML(cat)}
    <div class="kpis">
      <div class="kpi"><small>Ocupados</small><b>${ocupados.length} / ${(data || []).length}</b></div>
      <div class="kpi"><small>Renta mensual</small><b>${dinero(renta)}</b></div>
    </div>
    ${bloqueEdificios(edif)}
    ${estado.rol === "propietario" ? '<div class="acciones"><button class="btn" id="ir-gestion" type="button">🛠️ Administrar cuartos</button></div>' : ""}
    <label>Buscar <input id="b-cuartos" placeholder="Cuarto o nombre" value="${esc(estado.busquedaCuartos)}"></label>
    <div class="lista">${filas.map((c) => `
      <article class="tarjeta" data-c="${esc(c.cuarto)}" style="cursor:pointer">
        <div class="fila"><div><strong>${esc(c.cuarto)}</strong>${etqPiso(c.piso)} · ${esc(c.inquilino || "Vacío")}<br>
          <span class="suave">Medidor ${esc(c.medidor || "—")}${c.inicio_estancia ? " · desde " + fechaCorta(c.inicio_estancia) : ""}${c.fin_estancia ? " · Salió el " + fechaCorta(c.fin_estancia) : ""}</span></div>
          <div style="text-align:right"><div class="monto">${c.total != null ? dinero(c.total) : "—"}</div>
          <span class="etq ${c.estado === "Activo" ? "ok" : "aviso"}">${c.estado === "Activo" ? "Ocupado" : "Vacío"}</span></div></div>
      </article>`).join("") || '<p class="vacio">Sin resultados.</p>'}</div>`;

  // Administrar cuartos (solo propietario; el botón ni se pinta para el administrador).
  activarFiltroEd("cuartos");
  const irGestion = $("#ir-gestion");
  if (irGestion) irGestion.onclick = () => irA("gestioncuartos");
  $("#b-cuartos").oninput = (e) => {
    estado.busquedaCuartos = e.target.value;
    clearTimeout(vistaCuartos._t);
    vistaCuartos._t = setTimeout(() => irA("cuartos"), 350);
  };
  $("#contenido").querySelectorAll("[data-c]").forEach((a) => a.addEventListener("click", () => detalleCuarto(filas.find((x) => x.cuarto === a.dataset.c))));
}

async function detalleCuarto(c) {
  const { data: pagos, error } = await conLimite(db.from("v_pagos").select("periodo,renta,fecha_pago,estado,total_actual,cerrado").eq("cuarto", c.cuarto).order("periodo", { ascending: false }), "Historial de pagos del cuarto");
  if (error) return falla(error);
  const m = $("#modal");
  const num = telefonoWA(c.telefono);
  const ocupado = c.estado === "Activo" && !c.fin_estancia;
  m.innerHTML = `<h2>${esc(c.cuarto)} · ${esc(c.inquilino || "Vacío")}</h2>
    <div class="tarjeta" style="margin-top:10px">
      <div class="fila"><span class="suave">Renta base</span><b>${c.renta_base != null ? dinero(c.renta_base) : "—"}</b></div>
      <div class="fila"><span class="suave">Refrigerador</span><b>${dinero(c.refrigerador)}</b></div>
      <div class="fila"><span class="suave">Internet adicional</span><b>${dinero(c.internet_adicional)}</b></div>
      <div class="fila"><span class="suave">Total mensual</span><b>${c.total != null ? dinero(c.total) : "—"}</b></div>
      <div class="fila"><span class="suave">Depósito</span><b>${c.deposito != null ? dinero(c.deposito) : "No registrado"}</b></div>
      <div class="fila"><span class="suave">Teléfono</span><b>${esc(c.telefono || "—")}</b></div>
      ${c.fin_estancia ? `<div class="fila"><span class="suave">Estancia</span><b>Salió el ${fechaCorta(c.fin_estancia)}</b></div>` : ""}
    </div>
    <h3 style="margin-top:14px">Historial de pagos</h3>
    <table><thead><tr><th>Mes</th><th>Pagó</th><th class="num">Total</th></tr></thead><tbody>
    ${(pagos || []).map((p) => `<tr><td>${mesAnio(p.periodo)}</td><td>${p.fecha_pago ? fechaCorta(p.fecha_pago) : '<span class="etq mal">Debe</span>'}</td><td class="num">${dinero(p.total_actual)}</td></tr>`).join("") || '<tr><td colspan="3" class="vacio">Sin pagos</td></tr>'}
    </tbody></table>
    <div class="acciones">
      ${num ? `<a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/${num}">WhatsApp</a>` : ""}
      ${ocupado ? `<button class="btn" id="det-cambio" type="button">Cambiar de cuarto</button>` : ""}
      <button class="btn" id="det-cerrar" type="button">Cerrar</button></div>`;
  m.showModal();
  $("#det-cerrar").onclick = () => m.close();
  // Cuarto ocupado (inquilino activo que no ha salido): ofrece el cambio de cuarto (Fase 3).
  if (ocupado) $("#det-cambio").onclick = () => modalCambioCuarto(c, "cuartos");
}


// ---------- 6c. Administrar cuartos (solo propietario · Fase 4 · 4.3) ----------
// Alta de cuartos (uno o un lote), edición, activar/desactivar y borrar uno creado por error.
// Fuentes de lectura:
//  · v_cuartos_gestion: TODOS los cuartos (también inactivos y por abrir) con codigo, edificio, edificio_nombre, piso,
//    piso_nombre, medidor, existe_desde, activo, notas, estado ('Ocupado', 'Vacío', 'Por abrir', 'Inactivo'),
//    inquilino y tiene_historial. El estado lo calcula la base; aquí no se recalcula.
//  · edificios (codigo, nombre, activo, existe_desde) y medidores (codigo, edificio) para los selectores.
// Toda escritura pasa por funciones de la base (nunca insert/update/delete directos a cuartos):
//  fn_siguiente_codigo_cuarto(p_edificio) → 'A11' · crear_cuartos(...) → cuartos creados (todo o nada)
//  editar_cuarto(p_codigo, p_cambios) → p_cambios lleva SOLO lo que cambió (piso, existe_desde, medidor, notas, activo)
//  eliminar_cuarto(p_codigo) → solo si no tiene historia.
// Los mensajes de error de la base ya vienen en español: se muestran tal cual dentro del formulario.
// Medidores: se dan de alta y se asignan a varios cuartos en la subpestaña Medidores (sección 6d, módulo 4.4).
const PISOS_LISTA = [0, 1, 2, 3, 4, 5];
const nombrePiso = (p) => (Number(p) === 0 ? "Planta baja" : `Piso ${p}`);
// Colores sobrios por estado (la etiqueta "gris" es nueva en styles.css).
const ETQ_ESTADO_CUARTO = { "Ocupado": "ok", "Vacío": "aviso", "Por abrir": "info", "Inactivo": "gris" };
// Código = letra del edificio + dos dígitos (5 → A05). Solo para la vista previa: el código real lo arma la base.
const codigoCuarto = (ed, n) => `${ed}${String(n).padStart(2, "0")}`;

async function catalogosCuartos() {
  const [ed, med] = await Promise.all([
    conLimite(db.from("edificios").select("codigo, nombre, activo, existe_desde").order("codigo"), "Edificios"),
    conLimite(db.from("medidores").select("codigo, edificio").order("codigo"), "Medidores"),
  ]);
  if (ed.error) throw ed.error;
  if (med.error) throw med.error;
  return { edificios: ed.data || [], medidores: med.data || [] };
}

async function vistaGestionCuartos() {
  // Misma guarda que las demás pantallas del propietario (también si se llama irA("gestioncuartos") a mano).
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">Esta sección es solo del propietario.</p>';
    return;
  }
  // Subpestaña Medidores (4.4): misma pantalla, misma guarda de rol.
  if (estado.gestCuartos.vista === "medidores") return vistaGestionMedidores();
  const [lista, cat] = await Promise.all([
    conLimite(db.from("v_cuartos_gestion").select("*").order("codigo"), "Administrar cuartos"),
    catalogosCuartos(),
  ]);
  if (lista.error) throw lista.error;
  const todos = lista.data || [];
  const f = estado.gestCuartos;
  const filas = todos.filter((c) => (!f.edificio || c.edificio === f.edificio) && (!f.estado || c.estado === f.estado)
    && (!f.sinMedidor || esCuartoSinMedidor(c)));
  // Agrupar por edificio y piso; dentro de cada grupo, por código.
  const grupos = new Map();
  filas.slice()
    .sort((a, b) => String(a.edificio).localeCompare(String(b.edificio)) || Number(a.piso) - Number(b.piso) || String(a.codigo).localeCompare(String(b.codigo)))
    .forEach((c) => {
      const k = c.edificio + "|" + c.piso;
      if (!grupos.has(k)) grupos.set(k, { titulo: `${c.edificio_nombre || "Edificio " + c.edificio} · ${c.piso_nombre || nombrePiso(c.piso)}`, cuartos: [] });
      grupos.get(k).cuartos.push(c);
    });
  const codigosEd = [...new Set([...cat.edificios.map((e) => e.codigo), ...todos.map((c) => c.edificio)])].sort();
  const nombreEd = (cod) => cat.edificios.find((e) => e.codigo === cod)?.nombre || "Edificio " + cod;
  const ESTADOS = ["Ocupado", "Vacío", "Por abrir", "Inactivo"];

  $("#contenido").innerHTML = `
    ${selectorGestion("cuartos")}
    <div class="acciones">
      <button class="btn primario" id="gc-nuevo" type="button">＋ Nuevo cuarto / varios cuartos</button></div>
    ${f.sinMedidor ? `<p style="margin:10px 0 0"><span class="etq aviso">Solo cuartos sin medidor</span>
      <button class="btn texto" id="gc-quitar-sin" type="button">Quitar filtro</button></p>` : ""}
    <div class="filtros" style="margin-top:10px">
      <label>Edificio <select id="gc-f-ed"><option value="">Todos</option>${codigosEd.map((e) =>
        `<option value="${esc(e)}" ${e === f.edificio ? "selected" : ""}>${esc(nombreEd(e))}</option>`).join("")}</select></label>
      <label>Estado <select id="gc-f-est"><option value="">Todos</option>${ESTADOS.map((s) =>
        `<option ${s === f.estado ? "selected" : ""}>${s}</option>`).join("")}</select></label>
    </div>
    <p class="suave" style="margin-top:10px">${filas.length} de ${todos.length} ${plural(todos.length, "cuarto", "cuartos")}</p>
    ${[...grupos.values()].map((g) => `
      <h3 class="gc-grupo">${esc(g.titulo)}</h3>
      <div class="lista" style="margin-top:6px">${g.cuartos.map(filaGestionCuarto).join("")}</div>`).join("")
      || '<p class="vacio">No hay cuartos con esos filtros.</p>'}`;

  activarSelectorGestion();
  const quitarSin = $("#gc-quitar-sin");
  if (quitarSin) quitarSin.onclick = () => { f.sinMedidor = false; irA("gestioncuartos"); };
  $("#gc-nuevo").onclick = () => modalNuevosCuartos(cat);
  $("#gc-f-ed").onchange = (e) => { f.edificio = e.target.value; irA("gestioncuartos"); };
  $("#gc-f-est").onchange = (e) => { f.estado = e.target.value; irA("gestioncuartos"); };
  const cuarto = (cod) => todos.find((c) => c.codigo === cod);
  $("#contenido").querySelectorAll("[data-gc-editar]").forEach((b) => b.addEventListener("click", () => modalEditarCuarto(cuarto(b.dataset.gcEditar), cat)));
  $("#contenido").querySelectorAll("[data-gc-borrar]").forEach((b) => b.addEventListener("click", () => eliminarCuarto(cuarto(b.dataset.gcBorrar), b)));
}

// Una fila de la gestión: código, estado, inquilino, medidor, fecha de apertura (si está por abrir) y notas.
// Eliminar solo aparece si el cuarto no tiene ninguna historia (tiene_historial = false; la base lo vuelve a revisar).
function filaGestionCuarto(c) {
  return `<article class="tarjeta">
    <div><strong>${esc(c.codigo)}</strong> <span class="etq ${ETQ_ESTADO_CUARTO[c.estado] || "info"}">${esc(c.estado)}</span>${c.inquilino ? ` · ${esc(c.inquilino)}` : ""}<br>
      <span class="suave">${c.medidor ? "Medidor " + esc(c.medidor) : "Sin medidor"}${c.estado === "Por abrir" && c.existe_desde ? " · abre el " + fechaLarga(c.existe_desde) : ""}</span>
      ${c.notas ? `<p class="suave act-frase">📝 ${esc(c.notas)}</p>` : ""}</div>
    <div class="acciones">
      <button class="btn" data-gc-editar="${esc(c.codigo)}" type="button">Editar</button>
      ${c.tiene_historial ? "" : `<button class="btn peligro" data-gc-borrar="${esc(c.codigo)}" type="button">Eliminar</button>`}</div>
  </article>`;
}

// Selector de piso: Planta baja, Piso 1 … Piso 5 y "Otro" (número de 0 a 30). pre = prefijo de los ids.
function campoPiso(pre, piso) {
  const p = piso == null ? 0 : Number(piso);
  const otro = !PISOS_LISTA.includes(p);
  return `<label>Piso <select id="${pre}-piso">${PISOS_LISTA.map((n) => `<option value="${n}" ${!otro && n === p ? "selected" : ""}>${nombrePiso(n)}</option>`).join("")}
      <option value="otro" ${otro ? "selected" : ""}>Otro…</option></select></label>
    <label id="${pre}-otro-lbl" ${otro ? "" : "hidden"}>Número de piso <input type="number" id="${pre}-otro" min="0" max="30" step="1" inputmode="numeric" value="${otro ? esc(p) : ""}"></label>`;
}
function activarCampoPiso(pre) {
  $(`#${pre}-piso`).onchange = (e) => { $(`#${pre}-otro-lbl`).hidden = e.target.value !== "otro"; };
}
// Devuelve el piso elegido como número, o NaN si "Otro" está vacío o no es entero.
function leerPiso(pre) {
  const v = $(`#${pre}-piso`).value;
  const t = v === "otro" ? $(`#${pre}-otro`).value.trim() : v;
  return t === "" || !/^\d+$/.test(t) ? NaN : Number(t);
}
// Opciones de medidor: solo los del mismo edificio + "Sin medidor". Si el actual no está en la lista, se agrega.
function opcionesMedidor(cat, edificio, actual, textoSin) {
  const lista = cat.medidores.filter((x) => x.edificio === edificio).map((x) => x.codigo);
  if (actual && !lista.includes(actual)) lista.unshift(actual);
  return `<option value="">${textoSin}</option>` + lista.map((c) => `<option value="${esc(c)}" ${c === actual ? "selected" : ""}>${esc(c)}</option>`).join("");
}

// Crear uno o varios cuartos (crear_cuartos, todo o nada). El número inicial se precarga con
// fn_siguiente_codigo_cuarto al elegir edificio. Si la base rechaza, el formulario se queda como estaba.
function modalNuevosCuartos(cat) {
  const m = $("#modal");
  const activos = cat.edificios.filter((e) => e.activo);
  if (!activos.length) return aviso("No hay edificios activos para dar de alta cuartos.", true);
  m.innerHTML = `<form method="dialog" id="form-nc">
    <h2>Nuevo cuarto / varios cuartos</h2>
    <label>Edificio <select id="nc-ed" required>${activos.map((e) => `<option value="${esc(e.codigo)}">${esc(e.nombre || "Edificio " + e.codigo)}</option>`).join("")}</select></label>
    <div class="dos-col">${campoPiso("nc", 0)}</div>
    <label>Cuántos <select id="nc-modo"><option value="uno">Un cuarto</option><option value="rango">Varios (rango)</option></select></label>
    <div class="dos-col">
      <label>Número inicial <input type="number" id="nc-desde" min="1" max="99" step="1" inputmode="numeric" required></label>
      <label id="nc-hasta-lbl" hidden>Número final <input type="number" id="nc-hasta" min="1" max="99" step="1" inputmode="numeric"></label>
    </div>
    <p id="nc-previa" class="suave" style="margin-top:6px"></p>
    <label>Existe desde <input type="date" id="nc-existe" value="${hoyISO()}" required></label>
    <p class="suave" style="margin-top:4px">Antes de esa fecha el cuarto no aparece ni cuenta como vacío.</p>
    <label>Medidor de luz <select id="nc-med"></select></label>
    <label>Notas <textarea id="nc-notas" rows="2" maxlength="500" placeholder="Opcional"></textarea></label>
    <p class="error" id="nc-error" role="alert"></p>
    <div class="acciones">
      <button class="btn primario" id="nc-ok" type="submit">Crear</button>
      <button class="btn" type="button" id="nc-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  activarCampoPiso("nc");
  $("#nc-cancel").onclick = () => m.close();
  const err = $("#nc-error");
  const num = (id) => { const t = $(id).value.trim(); return /^\d+$/.test(t) ? Number(t) : NaN; };
  const rango = () => $("#nc-modo").value === "rango";

  // Vista previa en vivo: "Se crearán: A11 a A20 (10 cuartos)". Las reglas se repiten aquí solo como aviso;
  // la base las vuelve a validar y su mensaje manda.
  const previa = () => {
    const ed = $("#nc-ed").value, d = num("#nc-desde"), h = rango() ? num("#nc-hasta") : d;
    const p = $("#nc-previa");
    p.className = "suave";
    if (isNaN(d) || (rango() && isNaN(h))) { p.textContent = "Escribe el número del cuarto."; return; }
    let regla = "";
    if (d < 1 || h > 99 || h < 1 || d > 99) regla = "Los números de cuarto van del 1 al 99.";
    else if (h < d) regla = "El número final no puede ser menor que el inicial.";
    else if (h - d + 1 > 30) regla = "Máximo 30 cuartos por lote.";
    if (regla) { p.textContent = regla; p.className = "error"; return; }
    const n = h - d + 1;
    p.textContent = n === 1 ? `Se creará: ${codigoCuarto(ed, d)} (1 cuarto)` : `Se crearán: ${codigoCuarto(ed, d)} a ${codigoCuarto(ed, h)} (${n} cuartos)`;
  };
  // Al elegir edificio: medidores de ese edificio y siguiente número libre (de la base).
  const alElegirEdificio = async () => {
    const ed = $("#nc-ed").value;
    $("#nc-med").innerHTML = opcionesMedidor(cat, ed, null, "Sin medidor (asignar después)");
    err.textContent = "";
    const marca = (alElegirEdificio._m = {});
    const { data, error } = await db.rpc("fn_siguiente_codigo_cuarto", { p_edificio: ed });
    if (alElegirEdificio._m !== marca || !m.open) return;
    if (error) { err.textContent = error.message || "No se pudo obtener el siguiente número."; previa(); return; }
    const n = parseInt(String(data || "").slice(1), 10);
    if (!isNaN(n)) { $("#nc-desde").value = n; if (rango() && !$("#nc-hasta").value) $("#nc-hasta").value = n; }
    previa();
  };
  $("#nc-ed").onchange = alElegirEdificio;
  $("#nc-modo").onchange = () => {
    $("#nc-hasta-lbl").hidden = !rango();
    if (rango() && !$("#nc-hasta").value) $("#nc-hasta").value = $("#nc-desde").value;
    previa();
  };
  ["#nc-desde", "#nc-hasta"].forEach((id) => $(id).addEventListener("input", previa));
  alElegirEdificio();

  $("#form-nc").onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = "";
    const ed = $("#nc-ed").value, d = num("#nc-desde"), h = rango() ? num("#nc-hasta") : null;
    const piso = leerPiso("nc");
    const existe = $("#nc-existe").value;
    if (isNaN(d) || (rango() && isNaN(h))) { err.textContent = "Escribe el número del cuarto."; return; }
    if (isNaN(piso)) { err.textContent = "Escribe el número de piso (0 a 30)."; return; }
    if (!existe) { err.textContent = "Indica desde qué fecha existe el cuarto."; return; }
    const med = $("#nc-med").value || null;
    const n = h == null ? 1 : h - d + 1;
    const codigos = h == null || h === d ? codigoCuarto(ed, d) : `${codigoCuarto(ed, d)} a ${codigoCuarto(ed, h)}`;
    const edNombre = cat.edificios.find((x) => x.codigo === ed)?.nombre || "Edificio " + ed;
    const resumen = `Vas a crear ${n} ${plural(n, "cuarto", "cuartos")}: ${codigos} · ${edNombre} · ${nombrePiso(piso)} · ${plural(n, "existe", "existen")} desde ${fechaLarga(existe)} · ${med ? "Medidor " + med : "Sin medidor"}. ¿Confirmas?`;
    if (!confirm(resumen)) return;
    const ok = $("#nc-ok");
    ok.disabled = true; // evita doble clic = doble alta
    const { data, error } = await db.rpc("crear_cuartos", {
      p_edificio: ed, p_piso: piso, p_numero_desde: d, p_numero_hasta: h, p_existe_desde: existe,
      p_medidor: med, p_notas: $("#nc-notas").value.trim() || null,
    });
    ok.disabled = false;
    if (error) { err.textContent = error.message || "No se pudieron crear los cuartos."; return; }
    const creados = (data || []).map((c) => c.codigo);
    estado.catGastos = estado.catEd = null; // el formulario de gastos y el filtro por edificio vuelven a leer los cuartos
    m.close();
    aviso(creados.length === 1 ? `Se creó 1 cuarto: ${creados[0]}` : `Se crearon ${creados.length} cuartos: ${creados.join(", ")}`);
    irA("gestioncuartos");
  };
}

// Editar un cuarto: el código es de solo lectura. Se envía en p_cambios SOLO lo que el usuario modificó;
// si no cambió nada no se llama a la base.
function modalEditarCuarto(c, cat) {
  if (!c) return;
  const m = $("#modal");
  const orig = { piso: Number(c.piso), existe_desde: c.existe_desde || null, medidor: c.medidor || null, notas: c.notas || null, activo: !!c.activo };
  m.innerHTML = `<form method="dialog" id="form-ec">
    <h2>Editar cuarto</h2>
    <label>Código <input value="${esc(c.codigo)}" readonly></label>
    <div class="dos-col">${campoPiso("ec", c.piso)}</div>
    <label>Existe desde <input type="date" id="ec-existe" value="${esc(c.existe_desde || "")}" ${c.existe_desde ? "" : "disabled"}></label>
    <label class="casilla"><input type="checkbox" id="ec-siempre" ${c.existe_desde ? "" : "checked"}> Desde siempre</label>
    <label>Medidor de luz <select id="ec-med">${opcionesMedidor(cat, c.edificio, c.medidor, "Sin medidor")}</select></label>
    ${c.tiene_historial && c.medidor ? '<p class="suave" style="margin-top:4px">Este cuarto ya tiene cargos: su medidor no se puede cambiar desde aquí.</p>' : ""}
    <label>Notas <textarea id="ec-notas" rows="2" maxlength="500" placeholder="Opcional">${esc(c.notas || "")}</textarea></label>
    <label class="casilla"><input type="checkbox" id="ec-activo" ${c.activo ? "checked" : ""}> Activo</label>
    <p class="suave" id="ec-ayuda-activo" style="margin-top:4px" ${c.activo ? "hidden" : ""}>Un cuarto con inquilino no se puede desactivar: primero registra su salida.</p>
    <p class="error" id="ec-error" role="alert"></p>
    <div class="acciones">
      <button class="btn primario" id="ec-ok" type="submit">Guardar</button>
      <button class="btn" type="button" id="ec-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  activarCampoPiso("ec");
  $("#ec-cancel").onclick = () => m.close();
  $("#ec-siempre").onchange = (e) => { $("#ec-existe").disabled = e.target.checked; };
  $("#ec-activo").onchange = (e) => { $("#ec-ayuda-activo").hidden = e.target.checked; };
  const err = $("#ec-error");

  $("#form-ec").onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = "";
    const piso = leerPiso("ec");
    if (isNaN(piso)) { err.textContent = "Escribe el número de piso (0 a 30)."; return; }
    const siempre = $("#ec-siempre").checked;
    const fecha = $("#ec-existe").value;
    if (!siempre && !fecha) { err.textContent = "Indica la fecha o marca «Desde siempre»."; return; }
    const nuevo = {
      piso, existe_desde: siempre ? null : fecha, medidor: $("#ec-med").value || null,
      notas: $("#ec-notas").value.trim() || null, activo: $("#ec-activo").checked,
    };
    // Solo las llaves que cambiaron (cualquier otra llave la rechaza la base).
    const cambios = {};
    Object.keys(nuevo).forEach((k) => { if (nuevo[k] !== orig[k]) cambios[k] = nuevo[k]; });
    if (!Object.keys(cambios).length) return aviso("No hay cambios");
    const ok = $("#ec-ok");
    ok.disabled = true;
    const { error } = await db.rpc("editar_cuarto", { p_codigo: c.codigo, p_cambios: cambios });
    ok.disabled = false;
    if (error) { err.textContent = error.message || "No se pudo guardar."; return; }
    estado.catGastos = estado.catEd = null; // activar/desactivar o cambiar de piso cambia el formulario de gastos y el filtro por edificio
    m.close();
    aviso(`Cuarto ${c.codigo} actualizado`);
    irA("gestioncuartos");
  };
}

// Eliminar: solo cuartos sin ninguna historia (el botón no se pinta si tiene_historial; la base lo vuelve a revisar).
async function eliminarCuarto(c, boton) {
  if (!c || c.tiene_historial) return;
  if (!confirm(`¿Eliminar el cuarto ${c.codigo}? Esto no se puede deshacer. Solo se permite porque no tiene ninguna historia.`)) return;
  boton.disabled = true;
  const { error } = await db.rpc("eliminar_cuarto", { p_codigo: c.codigo });
  boton.disabled = false;
  if (error) return falla(error);
  aviso(`Cuarto ${c.codigo} eliminado`);
  estado.catGastos = estado.catEd = null; // el cuarto ya no debe aparecer en selectores ni filtros
  irA("gestioncuartos");
}

// ---------- 6d. Medidores de luz (solo propietario · Fase 4 · 4.4) ----------
// Subpestaña "Medidores" de Administrar cuartos: alta (también para edificios sin cuartos todavía, como el C),
// edición, borrado si no se usan y asignación a varios cuartos de una vez.
// Lectura: v_medidores_gestion (codigo, edificio, edificio_nombre, notas, cuartos "B11, B12" calculado de
// cuartos.medidor, num_cuartos, tiene_gastos, se_puede_eliminar), v_cuartos_gestion y edificios.
// Escritura SOLO por funciones (nunca insert/update/delete directos a medidores ni a cuartos.medidor):
//  crear_medidor(p_codigo, p_edificio, p_notas) · editar_medidor(p_codigo, p_cambios: solo edificio y/o notas)
//  eliminar_medidor(p_codigo) · asignar_medidor(p_medidor, p_cuartos[]) (p_medidor null = quitar; todo o nada).
// Los rangos cuarto_desde / cuarto_hasta de la tabla son solo referencia histórica: aquí no se usan.

// Cuarto activo sin medidor (lo que cuenta el aviso "Hay N cuartos sin medidor").
const esCuartoSinMedidor = (c) => !c.medidor && c.activo !== false && c.estado !== "Inactivo";

// Subpestañas Cuartos | Medidores de Administrar cuartos, con el botón para volver a la pantalla Cuartos.
// El botón «‹ Cuartos» ahora lo pinta el encabezado común (pintarCabecera).
function selectorGestion(vista) {
  return `<div class="filtros" style="margin-top:0">
      <button class="btn pestana ${vista === "cuartos" ? "primario" : ""}" aria-pressed="${vista === "cuartos"}" data-gsub="cuartos" type="button">🛏️ Cuartos</button>
      <button class="btn pestana ${vista === "medidores" ? "primario" : ""}" aria-pressed="${vista === "medidores"}" data-gsub="medidores" type="button">⚡ Medidores</button></div>`;
}
function activarSelectorGestion() {
  $("#contenido").querySelectorAll("[data-gsub]").forEach((b) => b.addEventListener("click", () => {
    estado.gestCuartos.vista = b.dataset.gsub;
    irA("gestioncuartos");
  }));
}

async function vistaGestionMedidores() {
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">Esta sección es solo del propietario.</p>';
    return;
  }
  const [med, cua, ed] = await Promise.all([
    conLimite(db.from("v_medidores_gestion").select("*"), "Medidores · gestión"),
    conLimite(db.from("v_cuartos_gestion").select("codigo, edificio, piso, piso_nombre, medidor, estado, activo, tiene_historial").order("codigo"), "Medidores · cuartos"),
    conLimite(db.from("edificios").select("codigo, nombre, activo").order("codigo"), "Edificios"),
  ]);
  if (med.error) throw med.error;
  if (cua.error) throw cua.error;
  if (ed.error) throw ed.error;
  const ctx = { medidores: med.data || [], cuartos: cua.data || [], edificios: ed.data || [] };
  const sinMedidor = ctx.cuartos.filter(esCuartoSinMedidor).length;
  // Agrupar por edificio, en el orden en que llega la vista (edificio, código).
  const grupos = new Map();
  ctx.medidores.forEach((m) => {
    if (!grupos.has(m.edificio)) grupos.set(m.edificio, { titulo: m.edificio_nombre || "Edificio " + m.edificio, lista: [] });
    grupos.get(m.edificio).lista.push(m);
  });

  $("#contenido").innerHTML = `
    ${selectorGestion("medidores")}
    ${sinMedidor > 0 ? `<div class="tarjeta" style="border-color: var(--ambar); margin-top:10px">
      <span class="etq aviso">Aviso</span>
      <p style="margin:6px 0 0"><b>Hay ${sinMedidor} ${plural(sinMedidor, "cuarto", "cuartos")} sin medidor</b></p>
      <div class="acciones"><button class="btn" id="gm-ver-sin" type="button">Ver cuáles</button></div></div>` : ""}
    <div class="acciones"><button class="btn primario" id="gm-nuevo" type="button">＋ Nuevo medidor</button></div>
    ${[...grupos.values()].map((g) => `
      <h3 class="gc-grupo">${esc(g.titulo)}</h3>
      <div class="lista" style="margin-top:6px">${g.lista.map(filaMedidor).join("")}</div>`).join("")
      || '<p class="vacio">Todavía no hay medidores.</p>'}`;

  activarSelectorGestion();
  const verSin = $("#gm-ver-sin");
  // "Ver cuáles": lleva a la lista de cuartos filtrada a los que no tienen medidor.
  if (verSin) verSin.onclick = () => { Object.assign(estado.gestCuartos, { vista: "cuartos", sinMedidor: true, edificio: "", estado: "" }); irA("gestioncuartos"); };
  $("#gm-nuevo").onclick = () => modalNuevoMedidor(ctx);
  const medidor = (cod) => ctx.medidores.find((m) => m.codigo === cod);
  const cont = $("#contenido");
  cont.querySelectorAll("[data-gm-editar]").forEach((b) => b.addEventListener("click", () => modalEditarMedidor(medidor(b.dataset.gmEditar), ctx)));
  cont.querySelectorAll("[data-gm-asignar]").forEach((b) => b.addEventListener("click", () => modalAsignarMedidor(medidor(b.dataset.gmAsignar), ctx)));
  cont.querySelectorAll("[data-gm-borrar]").forEach((b) => b.addEventListener("click", () => eliminarMedidor(medidor(b.dataset.gmBorrar), b)));
}

// Fila de un medidor: código, notas y los cuartos que atiende (o "Sin cuartos asignados", estado normal al inicio).
function filaMedidor(m) {
  return `<article class="tarjeta">
    <div><strong>⚡ ${esc(m.codigo)}</strong><br>
      ${Number(m.num_cuartos) > 0 ? `<span class="suave">Atiende: ${esc(m.cuartos)}</span>` : '<span class="etq gris">Sin cuartos asignados</span>'}
      ${m.notas ? `<p class="suave act-frase">📝 ${esc(m.notas)}</p>` : ""}</div>
    <div class="acciones">
      <button class="btn" data-gm-editar="${esc(m.codigo)}" type="button">Editar</button>
      <button class="btn" data-gm-asignar="${esc(m.codigo)}" type="button">Asignar cuartos</button>
      ${m.se_puede_eliminar ? `<button class="btn peligro" data-gm-borrar="${esc(m.codigo)}" type="button">Eliminar</button>` : ""}</div>
  </article>`;
}

// Alta de medidor. El edificio puede no tener cuartos todavía (caso del C): el alta funciona igual.
function modalNuevoMedidor(ctx) {
  const m = $("#modal");
  const activos = ctx.edificios.filter((e) => e.activo);
  if (!activos.length) return aviso("No hay edificios activos.", true);
  m.innerHTML = `<form method="dialog" id="form-nm">
    <h2>Nuevo medidor</h2>
    <label>Edificio <select id="nm-ed">${activos.map((e) => `<option value="${esc(e.codigo)}">${esc(e.nombre || "Edificio " + e.codigo)}</option>`).join("")}</select></label>
    <label>Código o nombre del medidor <input id="nm-cod" maxlength="40" required autocomplete="off"></label>
    <label>Notas <textarea id="nm-notas" rows="2" maxlength="500" placeholder="Opcional (por ejemplo, el número de servicio)"></textarea></label>
    <p class="error" id="nm-error" role="alert"></p>
    <div class="acciones">
      <button class="btn primario" id="nm-ok" type="submit">Dar de alta</button>
      <button class="btn" type="button" id="nm-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  $("#nm-cancel").onclick = () => m.close();
  $("#form-nm").onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#nm-error");
    err.textContent = "";
    const ed = $("#nm-ed").value, cod = $("#nm-cod").value.trim();
    if (!cod) { err.textContent = "Escribe el código o nombre del medidor."; return; }
    if (!confirm(`¿Dar de alta el medidor ${cod} en el edificio ${ed}?`)) return;
    const ok = $("#nm-ok");
    ok.disabled = true;
    const { data, error } = await db.rpc("crear_medidor", { p_codigo: cod, p_edificio: ed, p_notas: $("#nm-notas").value.trim() || null });
    ok.disabled = false;
    if (error) { err.textContent = error.message || "No se pudo dar de alta el medidor."; return; }
    estado.catGastos = null; // el selector de medidor del formulario de gastos debe ver el nuevo
    irA("gestioncuartos"); // la lista se refresca detrás del aviso
    const nuevo = { codigo: data?.codigo || cod, edificio: data?.edificio || ed, num_cuartos: 0 };
    const hayCuartos = ctx.cuartos.some((c) => c.edificio === nuevo.edificio);
    m.innerHTML = `<h2>✅ Medidor dado de alta</h2>
      <p>Se dio de alta el medidor <b>${esc(nuevo.codigo)}</b> en el edificio ${esc(nuevo.edificio)}. Aún no tiene cuartos: usa Asignar cuartos cuando sepas a cuáles alimenta.</p>
      ${hayCuartos ? "" : '<p class="suave">Este edificio todavía no tiene cuartos para asignar.</p>'}
      <div class="acciones">
        ${hayCuartos ? '<button class="btn primario" id="nm-asignar" type="button">Asignar cuartos</button>' : ""}
        <button class="btn" id="nm-cerrar" type="button">Cerrar</button></div>`;
    $("#nm-cerrar").onclick = () => m.close();
    const asig = $("#nm-asignar");
    if (asig) asig.onclick = () => modalAsignarMedidor(nuevo, ctx);
  };
}

// Editar: el código es de solo lectura. El edificio solo se puede cambiar sin cuartos ni gastos (la base lo
// vuelve a revisar). Se envía solo lo que cambió; sin cambios no se llama a la base.
function modalEditarMedidor(md, ctx) {
  if (!md) return;
  const m = $("#modal");
  const puedeEdificio = Number(md.num_cuartos) === 0 && !md.tiene_gastos;
  const opcionesEd = ctx.edificios.filter((e) => e.activo || e.codigo === md.edificio);
  m.innerHTML = `<form method="dialog" id="form-em">
    <h2>Editar medidor</h2>
    <label>Código <input value="${esc(md.codigo)}" readonly></label>
    <label>Edificio <select id="em-ed" ${puedeEdificio ? "" : "disabled"}>${opcionesEd.map((e) =>
      `<option value="${esc(e.codigo)}" ${e.codigo === md.edificio ? "selected" : ""}>${esc(e.nombre || "Edificio " + e.codigo)}</option>`).join("")}</select></label>
    ${puedeEdificio ? "" : '<p class="suave" style="margin-top:4px">No se puede cambiar: tiene cuartos o gastos.</p>'}
    <label>Notas <textarea id="em-notas" rows="2" maxlength="500" placeholder="Opcional">${esc(md.notas || "")}</textarea></label>
    <p class="error" id="em-error" role="alert"></p>
    <div class="acciones">
      <button class="btn primario" id="em-ok" type="submit">Guardar</button>
      <button class="btn" type="button" id="em-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  $("#em-cancel").onclick = () => m.close();
  $("#form-em").onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#em-error");
    err.textContent = "";
    const cambios = {};
    if (puedeEdificio && $("#em-ed").value !== md.edificio) cambios.edificio = $("#em-ed").value;
    const notas = $("#em-notas").value.trim() || null;
    if (notas !== (md.notas || null)) cambios.notas = notas; // null vacía las notas
    if (!Object.keys(cambios).length) return aviso("No hay cambios");
    const ok = $("#em-ok");
    ok.disabled = true;
    const { error } = await db.rpc("editar_medidor", { p_codigo: md.codigo, p_cambios: cambios });
    ok.disabled = false;
    if (error) { err.textContent = error.message || "No se pudo guardar."; return; }
    estado.catGastos = null;
    m.close();
    aviso(`Medidor ${md.codigo} actualizado`);
    irA("gestioncuartos");
  };
}

async function eliminarMedidor(md, boton) {
  if (!md || !md.se_puede_eliminar) return;
  if (!confirm(`¿Eliminar el medidor ${md.codigo}? No se puede deshacer.`)) return;
  boton.disabled = true;
  const { error } = await db.rpc("eliminar_medidor", { p_codigo: md.codigo });
  boton.disabled = false;
  if (error) return falla(error);
  estado.catGastos = null;
  aviso(`Medidor ${md.codigo} eliminado`);
  irA("gestioncuartos");
}

// Asignar cuartos a un medidor: casillas con los cuartos del MISMO edificio, agrupadas por piso.
// Marcados = los que tendrán este medidor. Los que tienen otro medidor y ya tienen historia se deshabilitan
// (cambiarlo alteraría el histórico de consumo; la base también lo impide y su mensaje manda).
// Al guardar: 1) asignar_medidor(medidor, cuartos nuevos) y 2) solo si la 1 salió bien,
// asignar_medidor(null, cuartos desmarcados que lo tenían).
function modalAsignarMedidor(md, ctx) {
  if (!md) return;
  const m = $("#modal");
  const edNombre = ctx.edificios.find((e) => e.codigo === md.edificio)?.nombre || "Edificio " + md.edificio;
  const propios = ctx.cuartos.filter((c) => c.edificio === md.edificio)
    .sort((a, b) => Number(a.piso) - Number(b.piso) || String(a.codigo).localeCompare(String(b.codigo)));
  if (!propios.length) {
    m.innerHTML = `<h2>Medidor ${esc(md.codigo)} · ${esc(edNombre)}</h2>
      <p class="vacio">Este edificio todavía no tiene cuartos para asignar.</p>
      <div class="acciones"><button class="btn" id="ga-cerrar" type="button">Cerrar</button></div>`;
    if (!m.open) m.showModal();
    $("#ga-cerrar").onclick = () => m.close();
    return;
  }
  const bloqueado = (c) => !!c.medidor && c.medidor !== md.codigo && c.tiene_historial;
  const pisos = new Map();
  propios.forEach((c) => {
    if (!pisos.has(c.piso)) pisos.set(c.piso, { nombre: c.piso_nombre || nombrePiso(c.piso), cuartos: [] });
    pisos.get(c.piso).cuartos.push(c);
  });
  m.innerHTML = `<form method="dialog" id="form-ga">
    <h2>Medidor ${esc(md.codigo)} · ${esc(edNombre)}</h2>
    <div class="acciones" style="margin-top:6px">
      <button class="btn" id="ga-sin" type="button">Marcar sin medidor</button>
      <button class="btn" id="ga-limpiar" type="button">Limpiar</button></div>
    ${[...pisos.entries()].map(([p, g]) => `
      <div class="fila ga-piso"><h3 class="gc-grupo">${esc(g.nombre)}</h3>
        <button class="btn texto" type="button" data-ga-piso="${esc(p)}">Marcar este piso</button></div>
      ${g.cuartos.map((c) => `<label class="casilla ga-cuarto">
        <input type="checkbox" data-ga-c="${esc(c.codigo)}" data-piso="${esc(c.piso)}" ${c.medidor === md.codigo ? "checked" : ""} ${bloqueado(c) ? "disabled" : ""}>
        <span><b>${esc(c.codigo)}</b> <span class="suave">· ${c.medidor ? "Medidor " + esc(c.medidor) : "Sin medidor"}${c.estado === "Inactivo" || c.estado === "Por abrir" ? " · " + esc(c.estado) : ""}</span>
          ${bloqueado(c) ? '<br><span class="suave">ya tiene cargos con su medidor</span>' : ""}</span></label>`).join("")}`).join("")}
    <div class="tarjeta" id="ga-resumen" style="margin-top:12px"></div>
    <p class="error" id="ga-error" role="alert"></p>
    <div class="acciones">
      <button class="btn primario" id="ga-ok" type="submit">Guardar</button>
      <button class="btn" type="button" id="ga-cancel">Cancelar</button></div>
  </form>`;
  if (!m.open) m.showModal();
  $("#ga-cancel").onclick = () => m.close();
  const casillas = [...m.querySelectorAll("[data-ga-c]")];
  const cuarto = (cod) => propios.find((c) => c.codigo === cod);
  // Cuartos que ganan el medidor (marcados que no lo tenían) y que lo pierden (desmarcados que lo tenían).
  const calcular = () => ({
    agregar: casillas.filter((x) => x.checked && cuarto(x.dataset.gaC).medidor !== md.codigo).map((x) => x.dataset.gaC),
    quitar: casillas.filter((x) => !x.checked && cuarto(x.dataset.gaC).medidor === md.codigo).map((x) => x.dataset.gaC),
  });
  const textoResumen = ({ agregar, quitar }) => [
    agregar.length ? `Se asignará ${md.codigo} a ${agregar.length} ${plural(agregar.length, "cuarto", "cuartos")}: ${agregar.join(", ")}` : "",
    quitar.length ? `Se le quitará a: ${quitar.join(", ")}` : "",
  ].filter(Boolean);
  const pintarResumen = () => {
    const t = textoResumen(calcular());
    $("#ga-resumen").innerHTML = t.length ? t.map((x) => `<p style="margin:0">${esc(x)}</p>`).join("") : '<p class="suave" style="margin:0">Sin cambios.</p>';
  };
  casillas.forEach((x) => x.addEventListener("change", pintarResumen));
  // Atajos: solo tocan casillas habilitadas.
  const marcar = (filtro, valor) => { casillas.filter((x) => !x.disabled && filtro(x)).forEach((x) => { x.checked = valor; }); pintarResumen(); };
  m.querySelectorAll("[data-ga-piso]").forEach((b) => b.addEventListener("click", () => marcar((x) => x.dataset.piso === b.dataset.gaPiso, true)));
  // "Marcar sin medidor": los mismos que cuenta el aviso (activos y no inactivos, sin medidor).
  $("#ga-sin").onclick = () => marcar((x) => esCuartoSinMedidor(cuarto(x.dataset.gaC)), true);
  $("#ga-limpiar").onclick = () => marcar(() => true, false);
  pintarResumen();

  $("#form-ga").onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#ga-error");
    err.textContent = "";
    const r = calcular();
    if (!r.agregar.length && !r.quitar.length) return aviso("No hay cambios");
    if (!confirm(textoResumen(r).join("\n") + "\n\n¿Confirmas?")) return;
    const ok = $("#ga-ok");
    ok.disabled = true;
    if (r.agregar.length) {
      const { error } = await db.rpc("asignar_medidor", { p_medidor: md.codigo, p_cuartos: r.agregar });
      if (error) { ok.disabled = false; err.textContent = error.message || "No se pudo asignar el medidor."; return; }
    }
    if (r.quitar.length) {
      const { error } = await db.rpc("asignar_medidor", { p_medidor: null, p_cuartos: r.quitar });
      if (error) {
        ok.disabled = false;
        // La asignación (si la hubo) ya quedó guardada; solo falló quitarlo de los desmarcados.
        err.textContent = (error.message || "No se pudo quitar el medidor.") + (r.agregar.length ? " La asignación a los cuartos nuevos sí se guardó." : "");
        irA("gestioncuartos");
        return;
      }
    }
    ok.disabled = false;
    m.close();
    aviso(`Medidor ${md.codigo}: cuartos actualizados`);
    irA("gestioncuartos");
  };
}

// ---------- 7a. Menú "Más" ----------
// Módulos de la Fase 2. Cada uno indica si es solo del propietario: al administrador no se le muestra
// (la base lo impide de todos modos por RLS).
// desc = descripción del propietario; descAdmin (T3) = la del administrador, solo con lo que ese rol puede hacer.
// Sin descAdmin, ambos roles ven la misma descripción.
const MODULOS = [
  { tab: "gastos", ico: "🧾", titulo: "Gastos", desc: "Recibos de luz, agua, internet y otros gastos", soloPropietario: true },
  { tab: "consumo", ico: "⚡", titulo: "Consumo", desc: "Luz por medidor, agua e internet: costo y variación", soloPropietario: true },
  { tab: "cierres", ico: "🔒", titulo: "Cierre de mes", desc: "Cerrar y reabrir meses; foto financiera del cierre", soloPropietario: true },
  // Actividad: la bitácora en frases (rpc fn_actividad). Solo propietario; la vista también revisa el rol.
  { tab: "actividad", ico: "🕒", titulo: "Actividad", desc: "Qué registró cada persona: quién, cuándo y qué", soloPropietario: true },
  // Parámetros (requiere 16_parametros.sql): cambiar recargo, días de gracia, Pronto Pago, etc. Solo propietario;
  // la vista también revisa el rol.
  { tab: "parametros", ico: "⚙️", titulo: "Parámetros", desc: "Recargo, días de gracia, Pronto Pago, alertas y recordatorios", soloPropietario: true },
  // Inquilinos: alta, salida y edición para ambos roles; cambio de renta solo propietario (se oculta el botón).
  { tab: "inquilinos", ico: "👤", titulo: "Inquilinos", desc: "Alta, salida, cambio de renta e historial de estancias", descAdmin: "Alta, salida e historial de estancias", soloPropietario: false },
  // Adelantar pago (4.7): ambos roles. También se abre con el botón "Adelantar pago" de la pestaña Pagos.
  { tab: "adelantos", ico: "⏩", titulo: "Adelantar pago", desc: "Cobrar la renta del mes siguiente si el mes en curso ya está pagado", soloPropietario: false },
  // Depósitos: ambos roles registran/corrigen lo recibido; liquidar y deshacer solo el propietario.
  { tab: "depositos", ico: "🔐", titulo: "Depósitos", desc: "Depósitos en guarda, pendientes de liquidar y liquidaciones", soloPropietario: false },
  // Resumen y cierre de año: solo propietario.
  { tab: "anio", ico: "📅", titulo: "Resumen del año", desc: "Ingresos, gastos y utilidad del año; cierre de año", soloPropietario: true },
  { tab: "respaldo", ico: "💾", titulo: "Respaldo", desc: "Descargar toda la información (JSON y Excel)", soloPropietario: true },
  // Gráficas: ambos roles; el administrador solo ve ocupación y cobranza.
  { tab: "graficas", ico: "📊", titulo: "Gráficas", desc: "Ingresos, ocupación, cobranza, luz y gastos (12 meses)", descAdmin: "Ocupación y cobranza (12 meses)", soloPropietario: false },
  // Pronto Pago: lo ven ambos roles; confirmar y retirar solo el propietario (se ocultan los botones).
  { tab: "prontopago", ico: "🏅", titulo: "Pronto Pago", desc: "Descuento de enero: quién lo gana y confirmar la lista", descAdmin: "Descuento de enero: quién lo gana (solo consulta)", soloPropietario: false },
  // Ayuda: todos los roles; cada uno ve solo las secciones de ayuda.js marcadas para su rol.
  { tab: "ayuda", ico: "❓", titulo: "Ayuda", desc: "Guía de uso: cómo cobrar, dar de alta, cambiar de cuarto y más", soloPropietario: false },
  // Mi cuenta: verificación en dos pasos (solo propietario; el administrador no la usa).
  { tab: "cuenta", ico: "🔑", titulo: "Mi cuenta", desc: "Verificación en dos pasos y cambio de teléfono", soloPropietario: true },
];
async function vistaMas() {
  const visibles = MODULOS.filter((m) => !m.soloPropietario || estado.rol === "propietario");
  const recordatorio = estado.recordarRespaldo
    ? `<div class="tarjeta" style="border-color: var(--ambar)"><span class="etq aviso">Recordatorio</span>
        <p style="margin:6px 0 0">Hace más de un mes que no descargas un respaldo (o nunca lo has hecho).</p>
        <div class="acciones"><button class="btn primario" data-mod="respaldo" type="button">💾 Respaldar ahora</button></div></div>` : "";
  $("#contenido").innerHTML = recordatorio + (visibles.length
    ? `<div class="lista">${visibles.map((m) => `
        <button class="tarjeta menu-item" data-mod="${m.tab}" type="button">
          <span><strong>${m.ico} ${esc(m.titulo)}</strong><br><span class="suave">${esc(estado.rol === "propietario" ? m.desc : m.descAdmin || m.desc)}</span></span>
          <span class="suave">${m.tab === "respaldo" && estado.recordarRespaldo ? '<span class="etq aviso">Pendiente</span> ' : ""}›</span></button>`).join("")}</div>`
    : '<p class="vacio">Por ahora no hay más módulos para tu rol.</p>');
  $("#contenido").querySelectorAll("[data-mod]").forEach((b) => b.addEventListener("click", () => irA(b.dataset.mod)));
}

// ---------- 7a-ter. Actividad (solo propietario · Fase 4) ----------
// La bitácora en frases legibles para validar lo que registran el administrador y el propietario. Solo lectura.
// Fuentes (NO se lee la tabla bitacora directamente):
//  · rpc fn_actividad({p_desde, p_hasta, p_usuario, p_tabla, p_limite, p_desplazar}) → fecha, fecha_texto (ya en
//    hora de México), usuario_id, usuario_nombre, rol, tabla, operacion, descripcion, cuarto, inquilino, eventos y
//    total_lineas (total con esos filtros, repetido en cada fila). Fechas 'YYYY-MM-DD' de México, ambas incluidas.
//  · rpc fn_actividad_usuarios() → usuario_id, nombre, rol (para el filtro Usuario).
// Paginación de 50 en 50 (p_limite fijo; la base acepta 1 a 200): "Cargar más" pide p_desplazar = filas cargadas
// y las AGREGA. Con 50 filas por página nunca se acerca al límite de 1,000 de la API.
// La descripción, el cuarto, el inquilino y el nombre del usuario son texto escrito por personas: siempre con esc().
const ACT_POR_PAGINA = 50;
// Filtro "Qué": texto que ve el usuario → valor de p_tabla.
const ACT_TABLAS = [
  ["pagos", "Pagos y cargos"], ["vigencias", "Condiciones de renta"], ["gastos", "Gastos"], ["inquilinos", "Inquilinos"],
  ["estancias", "Estancias (entradas y salidas)"], ["cuartos", "Cuartos"], ["edificios", "Edificios"],
  ["categorias_gasto", "Categorías de gasto"], ["cierres_mes", "Cierres de mes"], ["pronto_pago_aprobados", "Pronto Pago"],
  ["depositos", "Depósitos"], ["cobranza_seguimiento", "Seguimiento de cobranza"], ["cierres_anio", "Cierres de año"], ["parametros", "Parámetros"],
];
const filtroActividadInicial = () => ({ desde: diasAtrasISO(30), hasta: hoyISO(), usuario: "", tabla: "" });

async function vistaActividad() {
  // Misma guarda que las demás pantallas del propietario: el administrador no la abre ni llamando irA("actividad")
  // (la base también lo impide: fn_actividad responde "Solo el propietario puede ver la actividad.").
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">Esta sección es solo del propietario.</p>';
    return;
  }
  if (!estado.filtroActividad) estado.filtroActividad = filtroActividadInicial();
  const f = estado.filtroActividad;
  const { data: us, error: eu } = await conLimite(db.rpc("fn_actividad_usuarios"), "Actividad · usuarios");
  if (eu) throw eu;
  estado.usuariosActividad = us || [];

  $("#contenido").innerHTML = `
    <div class="filtros">
      <label>Desde <input type="date" id="act-desde" value="${esc(f.desde)}" max="${hoyISO()}"></label>
      <label>Hasta <input type="date" id="act-hasta" value="${esc(f.hasta)}" max="${hoyISO()}"></label>
      <label>Usuario <select id="act-usuario"><option value="">Todos</option>${estado.usuariosActividad.map((u) =>
        `<option value="${esc(u.usuario_id)}" ${u.usuario_id === f.usuario ? "selected" : ""}>${esc(u.nombre || "Sin nombre")}${u.rol ? ` (${esc(u.rol)})` : ""}</option>`).join("")}</select></label>
      <label>Qué <select id="act-tabla"><option value="">Todo</option>${ACT_TABLAS.map(([v, t]) =>
        `<option value="${v}" ${v === f.tabla ? "selected" : ""}>${t}</option>`).join("")}</select></label>
    </div>
    <div class="acciones"><button class="btn" id="act-limpiar" type="button">Limpiar filtros</button></div>
    <div class="lista" id="act-lista"><p class="vacio">Cargando…</p></div>
    <div class="act-pie" id="act-pie"></div>`;

  // Al cambiar un filtro se vuelve a pedir desde el principio (p_desplazar = 0).
  const cambio = (campo) => (e) => { f[campo] = e.target.value; cargarActividad(true); };
  $("#act-desde").onchange = cambio("desde");
  $("#act-hasta").onchange = cambio("hasta");
  $("#act-usuario").onchange = cambio("usuario");
  $("#act-tabla").onchange = cambio("tabla");
  $("#act-limpiar").onclick = () => { estado.filtroActividad = null; irA("actividad"); };
  await cargarActividad(true);
}

// Pide una página de actividad. reiniciar = true: filtros nuevos, empieza en 0 y reemplaza la lista;
// false ("Cargar más"): pide desde las filas ya cargadas y las agrega al final.
async function cargarActividad(reiniciar) {
  const lista = $("#act-lista"), pie = $("#act-pie");
  if (!lista) return; // el usuario ya cambió de pantalla
  const f = estado.filtroActividad;
  const marca = (cargarActividad._marca = {}); // descarta respuestas viejas si se cambian filtros rápido
  const desplazar = reiniciar ? 0 : lista.querySelectorAll("article").length;
  if (reiniciar) { lista.innerHTML = '<p class="vacio">Cargando…</p>'; pie.innerHTML = ""; }
  else { const b = $("#act-mas"); if (b) { b.disabled = true; b.textContent = "Cargando…"; } }

  const { data, error } = await conLimite(db.rpc("fn_actividad", {
    p_desde: f.desde || null, p_hasta: f.hasta || null, p_usuario: f.usuario || null, p_tabla: f.tabla || null,
    p_limite: ACT_POR_PAGINA, p_desplazar: desplazar,
  }), "Actividad");
  if (cargarActividad._marca !== marca || !$("#act-lista")) return;
  if (error) {
    // El mensaje de la base se muestra tal cual (por ejemplo "Solo el propietario puede ver la actividad.").
    if (reiniciar) lista.innerHTML = `<p class="vacio">${esc(error.message || "No se pudo leer la actividad.")}</p>`;
    else { const b = $("#act-mas"); if (b) { b.disabled = false; b.textContent = "Cargar más"; } }
    return falla(error);
  }
  const filas = data || [];
  if (reiniciar) lista.innerHTML = "";
  lista.insertAdjacentHTML("beforeend", filas.map(tarjetaActividad).join(""));
  const cargadas = lista.querySelectorAll("article").length;
  const total = filas.length ? Number(filas[0].total_lineas) : (reiniciar ? 0 : cargadas);
  if (!cargadas) { lista.innerHTML = '<p class="vacio">No hay actividad con esos filtros.</p>'; pie.innerHTML = ""; return; }
  pie.innerHTML = `<p class="suave">Mostrando ${cargadas.toLocaleString("es-MX")} de ${total.toLocaleString("es-MX")}</p>
    ${cargadas < total ? '<button class="btn" id="act-mas" type="button">Cargar más</button>' : ""}`;
  const mas = $("#act-mas");
  if (mas) mas.onclick = () => cargarActividad(false);
}

// Una línea de la bitácora: fecha, quién (rol entre paréntesis), la frase y etiquetas de cuarto e inquilino.
// Las altas de inquilino generan varias líneas seguidas (inquilino, estancia, condiciones, cargo): no se unen.
function tarjetaActividad(a) {
  const n = Number(a.eventos);
  return `<article class="tarjeta">
    <div class="suave act-quien">${esc(a.fecha_texto)} · ${esc(a.usuario_nombre || "Sin usuario")}${a.rol ? ` (${esc(a.rol)})` : ""}</div>
    <p class="act-frase">${esc(a.descripcion)}${n > 1 ? ` <span class="suave">(${esc(n)} cambios)</span>` : ""}</p>
    ${a.cuarto || a.inquilino ? `<div class="act-etqs">${a.cuarto ? `<span class="etq info">${esc(a.cuarto)}</span>` : ""}${a.inquilino ? `<span class="etq aviso">${esc(a.inquilino)}</span>` : ""}</div>` : ""}
  </article>`;
}

// ---------- 7a-quater. Parámetros (solo propietario · requiere 16_parametros.sql) ----------
// Cambiar desde la app los parámetros de negocio "no delicados" (recargo, días de gracia, Pronto Pago, alerta de
// consumo, recordatorio de respaldo…) sin ejecutar scripts. Fuentes (la lógica vive en la base):
//  · from("v_parametros_gestion") → una fila por parámetro: orden, clave, nombre, grupo, unidad (pesos, dias,
//    porcentaje, numero), minimo, maximo, solo_enteros, editable, aplica ('mes' u 'hoy'), ayuda, valor,
//    valor_texto, vigente_desde, valor_anterior, valor_anterior_texto, num_valores.
//  · rpc cambiar_parametro({p_clave, p_valor}) → {nombre, anterior_texto, nuevo_texto, vigente_desde, aplica, aviso}.
//    Un cambio SIEMPRE rige desde hoy; la base valida rango, enteros, "sin cambio" y que sea editable.
//  · rpc fn_historial_parametro({p_clave}) → vigente_desde, vigente_hasta, valor_texto, es_actual, cambiado_por, cambiado_en.
//  · rpc fn_parametro_texto({p_clave, p_valor}) → el valor con su unidad ("$60", "14 días", "30 %").
// Los parámetros con editable = false son delicados: solo se cambian por script (la app solo muestra su historial).
// Porcentajes: la base guarda una fracción (0.30); el usuario escribe 30 y la app lo divide entre 100 al guardar.
// Las validaciones en pantalla son solo para avisar antes: la base decide y su mensaje se muestra tal cual.

// Valor de la base → número que escribe el usuario (los porcentajes se muestran ×100, con hasta 2 decimales).
const paramAPantalla = (p, v) => (p.unidad === "porcentaje" ? Math.round(Number(v) * 10000) / 100 : Number(v));
// Número escrito → valor para la base (30 → 0.3). toFixed quita el ruido de punto flotante (0.07000000000000001).
const paramABase = (p, n) => (p.unidad === "porcentaje" ? Number((n / 100).toFixed(6)) : n);
// Texto de un valor con su unidad, solo para la ayuda del rango y como respaldo si fn_parametro_texto falla.
function paramTexto(p, v) {
  const n = Number(v);
  if (p.unidad === "pesos") return dinero(n);
  if (p.unidad === "dias") return `${n} ${plural(n, "día", "días")}`;
  if (p.unidad === "porcentaje") return `${paramAPantalla(p, n)} %`;
  return String(n);
}

async function vistaParametros() {
  // Misma guarda que las demás pantallas del propietario: el administrador no la abre ni llamando irA("parametros")
  // (la base también lo impide: la vista no le devuelve filas y cambiar_parametro responde "Solo el propietario…").
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">Esta sección es solo del propietario.</p>';
    return;
  }
  const { data, error } = await conLimite(db.from("v_parametros_gestion").select("*").order("orden"), "Parámetros");
  if (error) throw error;
  const lista = data || [];
  // Agrupar por grupo en el orden en que aparecen (la vista ya viene ordenada por "orden").
  const grupos = new Map();
  lista.forEach((p) => {
    const g = p.grupo || "Otros";
    if (!grupos.has(g)) grupos.set(g, []);
    grupos.get(g).push(p);
  });
  $("#contenido").innerHTML = `
    <p class="suave">Cada cambio rige <b>desde hoy</b> y queda en Actividad; el valor anterior se conserva en el historial.
      Los marcados como «Delicado» solo se cambian con un script de base de datos.</p>
    ${[...grupos.entries()].map(([g, ps]) => `
      <h3 class="gc-grupo">${esc(g)}</h3>
      <div class="lista" style="margin-top:6px">${ps.map(filaParametro).join("")}</div>`).join("")
      || '<p class="vacio">No hay parámetros para mostrar.</p>'}`;
  const porClave = (k) => lista.find((p) => p.clave === k);
  const cont = $("#contenido");
  cont.querySelectorAll("[data-par-cambiar]").forEach((b) => b.addEventListener("click", () => modalCambiarParametro(porClave(b.dataset.parCambiar))));
  cont.querySelectorAll("[data-par-hist]").forEach((b) => b.addEventListener("click", () => modalHistorialParametro(porClave(b.dataset.parHist))));
}

// Tarjeta de un parámetro: nombre, valor vigente, desde cuándo, valor anterior y la ayuda en letra chica.
function filaParametro(p) {
  return `<article class="tarjeta">
    <div class="fila"><strong>${esc(p.nombre)}</strong><span class="par-valor">${esc(p.valor_texto || "—")}</span></div>
    <p class="suave" style="margin:4px 0 0">${p.vigente_desde ? "desde " + esc(fechaNumerica(p.vigente_desde)) : "sin valor vigente"}${p.valor_anterior_texto ? " · antes: " + esc(p.valor_anterior_texto) : ""}</p>
    ${p.ayuda ? `<p class="suave par-ayuda">${esc(p.ayuda)}</p>` : ""}
    <div class="acciones">
      ${p.editable
        ? `<button class="btn" data-par-cambiar="${esc(p.clave)}" type="button">Cambiar</button>`
        : '<span class="etq gris">Delicado: solo por script</span>'}
      <button class="btn" data-par-hist="${esc(p.clave)}" type="button">Historial</button></div>
  </article>`;
}

// Hoja "Cambiar": valor actual, campo numérico con su unidad ($ o días) y el rango permitido como ayuda.
// Al continuar se abre la confirmación en el mismo diálogo (no se usa confirm() del navegador).
function modalCambiarParametro(p) {
  if (!p || !p.editable) return;
  const m = $("#modal");
  const pct = p.unidad === "porcentaje";
  const min = Number(p.minimo), max = Number(p.maximo);
  // Paso del campo: enteros con solo_enteros; si no, decimales (en % hasta centésimas).
  const paso = p.solo_enteros ? "1" : pct ? "0.01" : "any";
  const prefijo = p.unidad === "pesos" ? "$" : "";
  const sufijo = p.unidad === "dias" ? "días" : pct ? "%" : "";
  m.innerHTML = `<form method="dialog" id="form-par" novalidate>
    <h2>Cambiar parámetro</h2>
    <p style="margin:0"><b>${esc(p.nombre)}</b></p>
    <p class="suave" style="margin:4px 0 0">Valor actual: <b>${esc(p.valor_texto || "—")}</b>${p.vigente_desde ? " (desde " + esc(fechaNumerica(p.vigente_desde)) + ")" : ""}</p>
    <label>Valor nuevo
      <span class="campo-unidad">${prefijo ? `<span class="unidad">${prefijo}</span>` : ""}
        <input type="number" id="par-valor" step="${paso}" inputmode="${p.solo_enteros ? "numeric" : "decimal"}" autocomplete="off" required>
        ${sufijo ? `<span class="unidad">${sufijo}</span>` : ""}</span></label>
    <p class="suave" style="margin:4px 0 0">Permitido: de ${esc(paramTexto(p, min))} a ${esc(paramTexto(p, max))}${p.solo_enteros ? ", sin decimales" : ""}.</p>
    ${p.ayuda ? `<p class="suave par-ayuda">${esc(p.ayuda)}</p>` : ""}
    <p class="error" id="par-error" role="alert"></p>
    <div class="acciones">
      <button class="btn primario" id="par-ok" type="submit">Continuar</button>
      <button class="btn" type="button" id="par-cancel">Cancelar</button></div>
  </form>`;
  if (!m.open) m.showModal();
  $("#par-valor").focus();
  $("#par-cancel").onclick = () => m.close();
  $("#form-par").onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#par-error");
    err.textContent = "";
    const crudo = $("#par-valor").value.trim();
    // Revisiones previas (la base las repite y su mensaje manda).
    if (crudo === "") { err.textContent = "Escribe el valor nuevo."; return; }
    const escrito = Number(crudo);
    if (!Number.isFinite(escrito)) { err.textContent = "Escribe un número válido."; return; }
    if (p.solo_enteros && !Number.isInteger(escrito)) { err.textContent = "Este valor no admite decimales."; return; }
    const valor = paramABase(p, escrito);
    if (valor < min || valor > max) { err.textContent = `El valor debe estar entre ${paramTexto(p, min)} y ${paramTexto(p, max)}.`; return; }
    if (p.valor !== null && p.valor !== undefined && Math.abs(valor - Number(p.valor)) < 1e-9) {
      err.textContent = `El valor ya es ${p.valor_texto}. No hay cambio que guardar.`; return;
    }
    // Texto del valor nuevo con su unidad, tal como lo escribe la base.
    const ok = $("#par-ok");
    ok.disabled = true;
    const { data: txt, error } = await db.rpc("fn_parametro_texto", { p_clave: p.clave, p_valor: valor });
    ok.disabled = false;
    if (error) console.error(error); // solo es para mostrar: si falla se usa el texto local
    confirmarCambioParametro(p, valor, (typeof txt === "string" && txt) || paramTexto(p, valor));
  };
}

// Confirmación propia (no confirm()): explica desde cuándo aplica y que queda en Actividad e historial.
function confirmarCambioParametro(p, valor, nuevoTexto) {
  const m = $("#modal");
  const aplica = p.aplica === "mes"
    ? "Aplica a los cargos de los meses que empiezan desde hoy. El mes en curso y los anteriores conservan su valor."
    : "Aplica desde hoy.";
  m.innerHTML = `<form method="dialog" id="form-par-conf">
    <h2>Confirmar cambio</h2>
    <p>¿Seguro que quieres cambiar «${esc(p.nombre)}» de <b>${esc(p.valor_texto || "—")}</b> a <b>${esc(nuevoTexto)}</b>?</p>
    <p>${esc(aplica)}</p>
    <p class="suave">El cambio queda registrado en Actividad y el valor anterior se conserva en el historial.</p>
    ${p.clave === "descuento_pronto_pago" ? '<p class="suave">Los Pronto Pago ya confirmados conservan el monto con el que se confirmaron.</p>' : ""}
    <p class="error" id="parc-error" role="alert"></p>
    <div class="acciones">
      <button class="btn primario" id="parc-ok" type="submit">Sí, cambiar</button>
      <button class="btn" type="button" id="parc-cancel">Cancelar</button></div>
  </form>`;
  if (!m.open) m.showModal();
  $("#parc-cancel").onclick = () => m.close();
  $("#form-par-conf").onsubmit = async (e) => {
    e.preventDefault();
    const err = $("#parc-error");
    err.textContent = "";
    const ok = $("#parc-ok"), cancel = $("#parc-cancel");
    ok.disabled = true; cancel.disabled = true; // evita doble envío mientras guarda
    ok.textContent = "Guardando…";
    const { data, error } = await db.rpc("cambiar_parametro", { p_clave: p.clave, p_valor: valor });
    ok.disabled = false; cancel.disabled = false;
    ok.textContent = "Sí, cambiar";
    if (error) { err.textContent = error.message || "No se pudo cambiar el parámetro."; return; }
    m.close();
    aviso(data?.aviso || "Parámetro actualizado");
    irA("parametros"); // recarga solo esta lista
  };
}

// Historial de un parámetro (también para los delicados): valor, periodo en que rigió y quién lo cambió.
async function modalHistorialParametro(p) {
  if (!p) return;
  const m = $("#modal");
  m.innerHTML = `<h2>Historial · ${esc(p.nombre)}</h2><p class="vacio">Cargando…</p>`;
  if (!m.open) m.showModal();
  const { data, error } = await conLimite(db.rpc("fn_historial_parametro", { p_clave: p.clave }), "Historial de parámetro");
  const filas = data || [];
  const periodo = (h) => h.es_actual
    ? `desde ${fechaNumerica(h.vigente_desde)}`
    : h.vigente_hasta ? `del ${fechaNumerica(h.vigente_desde)} al ${fechaNumerica(h.vigente_hasta)}` : `desde ${fechaNumerica(h.vigente_desde)}`;
  m.innerHTML = `<h2>Historial · ${esc(p.nombre)}</h2>
    ${error ? `<p class="error" role="alert">${esc(error.message || "No se pudo leer el historial.")}</p>`
      : filas.length ? `<div class="lista" style="margin-top:6px">${filas.map((h) => `
        <div class="tarjeta">
          <div class="fila"><strong>${esc(h.valor_texto || "—")}</strong>${h.es_actual ? '<span class="etq ok">Vigente</span>' : ""}</div>
          <p class="suave" style="margin:4px 0 0">${esc(periodo(h))}</p>
          ${h.cambiado_por || h.cambiado_en ? `<p class="suave" style="margin:2px 0 0">Cambió: ${esc(h.cambiado_por || "—")}${h.cambiado_en ? " · " + esc(fechaHora(h.cambiado_en)) : ""}</p>` : ""}
        </div>`).join("")}</div>`
      : '<p class="vacio">Sin historial.</p>'}
    <div class="acciones"><button class="btn" id="parh-cerrar" type="button">Cerrar</button></div>`;
  $("#parh-cerrar").onclick = () => m.close();
}

// ---------- 7a-bis. Mi cuenta (solo propietario) ----------
// Estado de la verificación en dos pasos (factor TOTP de listFactors) y "Cambiar de teléfono".
// Las reglas y la puerta de entrada están en la sección 3b.
async function vistaCuenta() {
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">Esta sección es solo del propietario.</p>';
    return;
  }
  const { verificados } = await factoresTOTP();
  const f = verificados[0];
  $("#contenido").innerHTML = `<article class="tarjeta">
    <h3>🔑 Verificación en dos pasos</h3>
    <div class="fila" style="margin-top:8px"><span>Estado</span>
      ${f ? '<span class="etq ok">Activa</span>' : '<span class="etq mal">No activa</span>'}</div>
    ${f?.created_at ? `<p class="suave" style="margin:6px 0 0">Activada el ${fechaHora(f.created_at)}</p>` : ""}
    <p class="suave" style="margin:8px 0 0">Si cambias de teléfono, registra el nuevo aquí antes de quedarte sin el anterior.
      Si ya lo perdiste, la verificación se borra desde el panel de Supabase.</p>
    ${f ? '<div class="acciones"><button class="btn" id="cta-cambiar" type="button">Cambiar de teléfono</button></div>' : ""}
  </article>`;
  if (f) $("#cta-cambiar").onclick = () => modalCambiarTelefono(f);
}

// Cambiar de teléfono: pide el código actual (prueba que aún tiene el teléfono y deja la sesión en nivel 2,
// que Supabase exige para borrar el factor), advierte, borra el factor (unenroll) y lleva directo a la
// pantalla de activación para registrar el teléfono nuevo.
function modalCambiarTelefono(f) {
  const m = $("#modal");
  m.innerHTML = `<form method="dialog" id="form-tel" novalidate>
    <h2>Cambiar de teléfono</h2>
    <div class="tarjeta" style="border-color: var(--ambar); margin-top:10px"><span class="etq aviso">Importante</span>
      <p style="margin:6px 0 0">Quedarás sin verificación hasta registrar el nuevo teléfono; hazlo ahora mismo.
        Ten a la mano el teléfono nuevo con la app autenticadora instalada.</p></div>
    <p class="suave" style="margin-top:10px">Para confirmar, escribe el código actual de tu app autenticadora.</p>
    ${campoCodigo("tel-codigo")}
    <p class="error" id="tel-error" role="alert"></p>
    <div class="acciones">
      <button class="btn peligro" id="tel-ok" type="submit">Borrar y registrar el nuevo</button>
      <button class="btn" type="button" id="tel-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  const input = $("#tel-codigo"), leer = prepararCodigo(input), err = $("#tel-error"), ok = $("#tel-ok");
  input.focus();
  $("#tel-cancel").onclick = () => m.close();
  $("#form-tel").onsubmit = async (e) => {
    e.preventDefault();
    err.textContent = "";
    const code = leer();
    if (!code) { err.textContent = "Escribe los 6 dígitos del código."; input.focus(); return; }
    ok.disabled = true;
    let msg = null, cancelado = false;
    try {
      // 1) código actual (deja la sesión en nivel 2), 2) advertencia, 3) borrar el factor.
      msg = await confirmarCodigo(f.id, code);
      if (!msg) {
        cancelado = !confirm("Se borrará la verificación de tu teléfono actual.\n\nQuedarás sin verificación hasta registrar el nuevo teléfono; hazlo ahora mismo.\n\n¿Continuar?");
        if (!cancelado) {
          const { error } = await db.auth.mfa.unenroll({ factorId: f.id });
          if (error) msg = mensajeMFA(error);
        }
      }
    } catch (ex) { msg = mensajeMFA(ex); }
    ok.disabled = false;
    if (cancelado) { m.close(); return; } // no se borró nada
    if (msg) { err.textContent = msg; input.value = ""; input.focus(); return; }
    m.close();
    pantallaActivar(); // registra el teléfono nuevo; al activarla vuelve a la app
  };
}

// ---------- 7b. Gastos (solo propietario) ----------
// Fuente: vista v_gastos (tipo de la categoría, meses que cubre, monto mensual y alerta de consumo; todo lo
// calcula la base). Captura: insert/update/delete directo a la tabla gastos; la base valida:
//  · periodo_inicio y periodo_fin son día 1 del mes; periodo_fin null = solo ese mes,
//  · monto > 0 y la categoría Luz exige medidor,
//  · no se crean, editan ni borran gastos que cubran un mes cerrado.
// Un recibo de varios meses se reparte en partes iguales (monto_mensual de la vista).
// En v_gastos, periodo_fin ya viene relleno con periodo_inicio cuando es de un solo mes.

// Catálogos para el formulario: categorías (con su tipo), medidores de luz y cuartos activos.
async function catalogosGastos() {
  if (estado.catGastos) return estado.catGastos;
  const [cat, med, cua] = await Promise.all([
    conLimite(db.from("categorias_gasto").select("nombre,tipo").order("nombre"), "Categorías de gasto"),
    conLimite(db.from("medidores").select("codigo,edificio").order("codigo"), "Medidores"),
    // Cuartos activos que ya existen (un cuarto "Por abrir" no aparece en ningún selector), con edificio y piso
    // para agruparlos en el selector.
    conLimite(db.from("cuartos").select("codigo,edificio,piso").eq("activo", true)
      .or(`existe_desde.is.null,existe_desde.lte.${hoyISO()}`).order("codigo"), "Cuartos activos"),
  ]);
  if (cat.error) throw cat.error;
  if (med.error) throw med.error;
  if (cua.error) throw cua.error;
  estado.catGastos = { categorias: cat.data || [], medidores: med.data || [], cuartos: cua.data || [] };
  return estado.catGastos;
}

// Filtro por edificio en Gastos, Medidores y Gráficas (4.5): los gastos generales no se reparten por edificio.
const NOTA_GASTOS_GENERALES = "Los gastos generales (agua, internet, etc.) son de todo el inmueble y no se reparten por edificio.";
const AVISO_GASTOS_ED = "Con un edificio elegido se ven sus recibos de luz (por el edificio de su medidor) y los gastos de sus cuartos. " + NOTA_GASTOS_GENERALES + " Aparecen solo con “Todos”.";

// Categorías con duplicado BLOQUEADO por la base: un solo gasto por categoría, medidor y mes inicial.
// Las demás categorías (mantenimiento, compras…) pueden repetirse, por eso solo en estas se consulta
// fn_gasto_duplicado antes de guardar. La base lo impide de todos modos.
const CATEGORIAS_SIN_DUPLICADO = ["Luz", "Agua", "Internet"];

// Unidad del consumo según la categoría (solo para la etiqueta).
const unidadConsumo = (cat) => (cat === "Luz" ? "kWh" : cat === "Agua" ? "m³" : "");

async function vistaGastos() {
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">Los gastos solo los ve el propietario.</p>';
    return;
  }
  const [cat, catEd] = await Promise.all([catalogosGastos(), catalogoEdificios()]);
  if (estado.filtroGastos.mes === null) estado.filtroGastos.mes = primerDiaMesISO();
  const { mes, categoria } = estado.filtroGastos;

  // Filtro por mes: gastos cuyo periodo cubre ese mes (inicio ≤ mes ≤ fin).
  // Sin mes elegido = "Últimos 24 meses": recibos que cubren alguno de los últimos 24 meses (incluye los adelantados).
  // No hay opción de historial completo: con los años pasaría del límite de filas de la API.
  const desde24 = mesMas(primerDiaMesISO(), -23); // 24 meses contando el actual
  let q = db.from("v_gastos").select("*");
  if (mes) q = q.lte("periodo_inicio", mes).gte("periodo_fin", mes);
  else q = q.gte("periodo_fin", desde24);
  if (categoria) q = q.eq("categoria", categoria);
  // Filtro por edificio (4.5, sin piso): v_gastos.edificio = edificio del medidor o del cuarto; vacío = gasto general.
  q = aplicarFiltroEd(q, { soloEdificio: true });
  const { data, error } = await conLimite(q.order("fecha", { ascending: false }).order("id", { ascending: false }), "Gastos");
  if (error) throw error;
  const filas = data || [];

  // Totales de lo mostrado. Con un mes elegido se suma la parte mensual (monto_mensual de la base);
  // con "Últimos 24 meses" se suma el monto total de cada recibo de ese rango.
  const campo = mes ? "monto_mensual" : "monto";
  const suma = (tipo) => filas.filter((g) => g.tipo === tipo).reduce((s, g) => s + Number(g[campo] || 0), 0);
  const alertas = filas.filter((g) => g.alerta).length;

  // Meses del filtro: 2 hacia adelante (recibos adelantados) y 24 hacia atrás.
  const opcionesMes = [];
  for (let i = 2; i >= -24; i--) opcionesMes.push(mesMas(primerDiaMesISO(), i));

  $("#contenido").innerHTML = `
    ${filtroEdHTML(catEd, { soloEdificio: true })}
    ${hayFiltroEd(true) ? `<p class="suave nota-ed">${AVISO_GASTOS_ED}</p>` : ""}
    <div class="filtros">
      <label>Mes cubierto <select id="fg-mes">
        <option value="" ${!mes ? "selected" : ""}>Últimos 24 meses</option>
        ${opcionesMes.map((p) => `<option value="${p}" ${p === mes ? "selected" : ""}>${mesAnio(p)}</option>`).join("")}</select></label>
      <label>Categoría <select id="fg-cat"><option value="">Todas</option>
        ${cat.categorias.map((c) => `<option ${c.nombre === categoria ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select></label>
    </div>
    <div class="kpis" style="margin-top:12px">
      <div class="kpi"><small>Operativos${mes ? " de " + mesAnio(mes) : " · últimos 24 meses"}</small><b>${dinero(suma("Operativo"))}</b><small>Restan a la utilidad</small></div>
      <div class="kpi"><small>Inversiones${mes ? " de " + mesAnio(mes) : " · últimos 24 meses"}</small><b>${dinero(suma("Inversión"))}</b><small>No restan</small></div>
    </div>
    ${alertas ? `<p style="margin-top:10px"><span class="etq mal">⚠ ${alertas} ${plural(alertas, "recibo", "recibos")} con consumo fuera de lo normal</span></p>` : ""}
    <div class="acciones"><button class="btn primario" id="g-nuevo" type="button">＋ Nuevo gasto</button></div>
    <div class="lista">${filas.map((g) => {
      const periodo = Number(g.meses) > 1
        ? `${mesAnio(g.periodo_inicio)} – ${mesAnio(g.periodo_fin)} · ${g.meses} meses · ${dinero(g.monto_mensual)}/mes`
        : mesAnio(g.periodo_inicio);
      const detalle = [g.concepto, g.proveedor].filter(Boolean).map(esc).join(" · ");
      const u = unidadConsumo(g.categoria);
      return `<article class="tarjeta" data-g="${esc(g.id)}" style="cursor:pointer">
        <div class="fila"><div><strong>${esc(g.categoria)}</strong>${g.medidor ? " · Medidor " + esc(g.medidor) : ""}${g.cuarto ? " · " + esc(g.cuarto) : ""}<br>
          ${detalle ? `<span class="suave">${detalle}</span><br>` : ""}
          <span class="suave">${periodo}</span></div>
          <div style="text-align:right"><div class="monto">${dinero(g.monto)}</div>
          <span class="etq ${g.tipo === "Inversión" ? "info" : "aviso"}">${esc(g.tipo)}</span></div></div>
        <p class="suave" style="margin:6px 0 0">Pagado el ${fechaCorta(g.fecha)}${g.metodo ? " · " + esc(g.metodo) : ""}${g.consumo != null ? " · " + Number(g.consumo).toLocaleString("es-MX") + (u ? " " + u : "") : ""}${g.comprobante === true ? " · Con comprobante" : g.comprobante === false ? " · Sin comprobante" : ""}</p>
        ${g.alerta ? `<p style="margin:6px 0 0"><span class="etq mal">⚠ Consumo ${g.variacion != null ? "+" + Math.round(Number(g.variacion) * 100) + "% " : ""}sobre el promedio${g.promedio_previo != null ? " (" + Number(g.promedio_previo).toLocaleString("es-MX", { maximumFractionDigits: 1 }) + (u ? " " + u : "") + ")" : ""}</span></p>` : ""}
      </article>`;
    }).join("") || '<p class="vacio">Sin gastos con este filtro.</p>'}</div>`;

  activarFiltroEd("gastos");
  $("#fg-mes").onchange = (e) => { estado.filtroGastos.mes = e.target.value; irA("gastos"); };
  $("#fg-cat").onchange = (e) => { estado.filtroGastos.categoria = e.target.value; irA("gastos"); };
  $("#g-nuevo").onclick = () => modalGasto(null).catch(falla);
  $("#contenido").querySelectorAll("[data-g]").forEach((a) => a.addEventListener("click", () => {
    modalGasto(filas.find((x) => String(x.id) === a.dataset.g)).catch(falla);
  }));
}

// Alta / edición / borrado de un gasto. g = fila de v_gastos (edición) o null (alta).
async function modalGasto(g) {
  const cat = await catalogosGastos();
  const m = $("#modal");
  const opt = (lista, sel) => lista.map((v) => `<option value="${esc(v)}" ${v === sel ? "selected" : ""}>${esc(v)}</option>`).join("");
  // Al editar un gasto de un cuarto que ya no está en la lista (inactivo), se conserva como opción para no perderlo.
  const cuartosGasto = g?.cuarto && !cat.cuartos.some((c) => c.codigo === g.cuarto)
    ? [...cat.cuartos, { codigo: g.cuarto, edificio: g.edificio ?? null, piso: g.piso ?? null }] : cat.cuartos;
  // En la vista, un gasto de un solo mes trae periodo_fin = periodo_inicio: en el formulario se deja vacío.
  const finActual = g && g.periodo_fin !== g.periodo_inicio ? aMes(g.periodo_fin) : "";
  const comp = g ? (g.comprobante === true ? "si" : g.comprobante === false ? "no" : "") : "";

  m.innerHTML = `<form method="dialog" id="form-gasto">
    <h2>${g ? "Editar gasto" : "Nuevo gasto"}</h2>
    <label>Categoría <select id="g-categoria" required>
      ${g ? "" : '<option value="">Elige…</option>'}${opt(cat.categorias.map((c) => c.nombre), g?.categoria)}</select></label>
    <div class="dos-col">
      <label>Fecha de pago <input type="date" id="g-fecha" value="${esc(g?.fecha || hoyISO())}" required></label>
      <label>Monto total <input type="number" id="g-monto" min="0.01" step="0.01" inputmode="decimal" value="${g ? esc(g.monto) : ""}" required></label>
      <label>Mes inicial <input type="month" id="g-ini" value="${esc(aMes(g?.periodo_inicio || primerDiaMesISO()))}" required></label>
      <label>Mes final <input type="month" id="g-fin" value="${esc(finActual)}"></label>
    </div>
    <p class="suave" style="margin-top:4px">Deja el mes final vacío si el recibo es de un solo mes. Si cubre varios, el monto se reparte en partes iguales.</p>
    <label id="g-medidor-lbl">Medidor <select id="g-medidor">
      <option value="">General (sin medidor)</option>${opcionesMedidoresAgrupadas(cat.medidores, g?.medidor)}</select></label>
    <label>Consumo <span id="g-unidad"></span> <input type="number" id="g-consumo" min="0" step="0.01" inputmode="decimal" value="${g?.consumo != null ? esc(g.consumo) : ""}" placeholder="Opcional"></label>
    <label>Concepto <input id="g-concepto" maxlength="200" value="${esc(g?.concepto || "")}" placeholder="Opcional"></label>
    <label>Proveedor <input id="g-proveedor" maxlength="120" value="${esc(g?.proveedor || "")}" placeholder="Opcional"></label>
    <div class="dos-col">
      <label>Método <select id="g-metodo"><option value="">—</option>${opt(estado.metodos, g?.metodo)}</select></label>
      <label>Cuarto <select id="g-cuarto"><option value="">Ninguno</option>${opcionesCuartosAgrupadas(cuartosGasto, { valor: g?.cuarto })}</select></label>
    </div>
    <label>Comprobante <select id="g-comprobante">
      <option value="" ${comp === "" ? "selected" : ""}>Sin capturar</option>
      <option value="si" ${comp === "si" ? "selected" : ""}>Sí</option>
      <option value="no" ${comp === "no" ? "selected" : ""}>No</option></select></label>
    <div id="g-dup" role="alert"></div>
    <div class="acciones">
      <button class="btn primario" id="g-ok" type="submit">Guardar</button>
      <button class="btn" type="button" id="g-cancel">Cancelar</button>
      ${g ? '<button class="btn peligro" type="button" id="g-borrar">Borrar</button>' : ""}</div>
  </form>`;
  // Puede llamarse con la ventana ya abierta ("Editar el existente"): solo se reemplaza su contenido.
  if (!m.open) m.showModal();

  // La categoría Luz exige medidor (regla de la base); aquí solo se marca el campo como obligatorio.
  const ajustarCategoria = () => {
    const c = $("#g-categoria").value;
    $("#g-medidor").required = c === "Luz";
    $("#g-medidor-lbl").firstChild.textContent = c === "Luz" ? "Medidor (obligatorio para Luz) " : "Medidor ";
    const u = unidadConsumo(c);
    $("#g-unidad").textContent = u ? `(${u})` : "";
  };
  $("#g-categoria").onchange = ajustarCategoria;
  ajustarCategoria();
  $("#g-cancel").onclick = () => m.close();

  $("#form-gasto").onsubmit = async (e) => {
    e.preventDefault();
    const ini = $("#g-ini").value;
    const fin = $("#g-fin").value;
    // 'YYYY-MM' se compara bien como texto.
    if (fin && fin < ini) return aviso("El mes final no puede ser anterior al mes inicial.", true);
    const val = (id) => $(id).value.trim();
    const reg = {
      fecha: val("#g-fecha"),
      categoria: val("#g-categoria"),
      periodo_inicio: deMes(ini),
      periodo_fin: fin && fin !== ini ? deMes(fin) : null,
      medidor: val("#g-medidor") || null,
      cuarto: val("#g-cuarto") || null,
      monto: Number(val("#g-monto")),
      metodo: val("#g-metodo") || null,
      consumo: val("#g-consumo") === "" ? null : Number(val("#g-consumo")),
      concepto: val("#g-concepto") || null,
      proveedor: val("#g-proveedor") || null,
      comprobante: val("#g-comprobante") === "" ? null : val("#g-comprobante") === "si",
    };
    const ok = $("#g-ok");
    ok.disabled = true; // evita doble clic = doble registro
    $("#g-dup").innerHTML = "";
    try {
      // Duplicado bloqueado (Luz por medidor, Agua, Internet): si ya hay un gasto con la misma categoría,
      // medidor y mes inicial, NO se guarda: se avisa y se ofrece editar el existente (no hay "continuar").
      if (CATEGORIAS_SIN_DUPLICADO.includes(reg.categoria)) {
        const { data: dup, error: eDup } = await db.rpc("fn_gasto_duplicado", {
          p_categoria: reg.categoria, p_medidor: reg.medidor, p_periodo_inicio: reg.periodo_inicio,
        });
        if (eDup) return falla(eDup);
        if (dup != null && (!g || String(dup) !== String(g.id))) {
          const que = `${reg.categoria}${reg.medidor ? " del medidor " + reg.medidor : ""} que empieza en ${mesAnio(reg.periodo_inicio)}`;
          $("#g-dup").innerHTML = `<div class="tarjeta" style="margin-top:12px; border-color: var(--rojo)">
            <p style="margin:0"><span class="etq mal">Ya existe</span> Ya hay un gasto de ${esc(que)}. Solo se permite uno por mes: edita el existente.</p>
            <div class="acciones"><button class="btn primario" type="button" id="g-ir-dup">Editar el existente</button></div></div>`;
          $("#g-ir-dup").onclick = async () => {
            const { data: ex, error: eEx } = await db.from("v_gastos").select("*").eq("id", dup).maybeSingle();
            if (eEx) return falla(eEx);
            if (!ex) return aviso("No se encontró el gasto existente.", true);
            modalGasto(ex).catch(falla); // reemplaza este formulario por el del gasto existente
          };
          $("#g-dup").scrollIntoView({ behavior: "smooth", block: "nearest" });
          return;
        }
      }
      const { data: res, error } = g
        ? await db.from("gastos").update(reg).eq("id", g.id).select("id")
        : await db.from("gastos").insert(reg).select("id");
      if (error) return falla(error);
      if (!res || !res.length) return aviso("La base no guardó el gasto (revisa tus permisos).", true);
      m.close();
      aviso(g ? "Gasto actualizado" : "Gasto registrado");
      irA("gastos");
    } finally {
      ok.disabled = false;
    }
  };

  const b = $("#g-borrar");
  if (b) b.onclick = async () => {
    if (!confirm(`¿Borrar el gasto de ${g.categoria} por ${dinero(g.monto)} (${fechaCorta(g.fecha)})? Quedará en la bitácora.`)) return;
    b.disabled = true;
    const { data: res, error } = await db.from("gastos").delete().eq("id", g.id).select("id");
    b.disabled = false;
    if (error) return falla(error);
    if (!res || !res.length) return aviso("La base no borró el gasto (revisa tus permisos).", true);
    m.close();
    aviso("Gasto borrado");
    irA("gastos");
  };
}

// ---------- 7c. Consumo por medidor (solo propietario) ----------
// Fuente: vista v_consumo_medidor (una fila por mes, categoría y medidor). Todo lo calcula la base a partir
// de los recibos capturados en Gastos: monto y consumo del mes (un recibo de varios meses ya viene repartido),
// costo_unitario = monto / consumo, cuartos_atendidos (solo luz) y la comparación contra el promedio de los
// meses anteriores (promedio_previo y variacion se calculan SOLO sobre el MONTO en pesos).
// La alerta (fila en rojo) la decide la base: columna `alerta` = variacion > parámetro alerta_consumo_pct,
// y `umbral_alerta` trae ese porcentaje para mostrarlo (07_alerta_consumo.sql). La app no tiene el % fijo.
// No hay captura de lecturas: la captura sigue siendo el recibo en Gastos.
// Agua e Internet vienen con medidor 'General'.
const MXN2 = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: 2, maximumFractionDigits: 2 });

async function vistaConsumo() {
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">El consumo solo lo ve el propietario.</p>';
    return;
  }
  const cat = estado.filtroConsumo.categoria;
  const catEd = await catalogoEdificios();
  // Solo los últimos 24 meses (contando el actual; los recibos adelantados también entran). El promedio previo,
  // la variación y la alerta NO cambian: la vista los calcula con una ventana sobre TODO el historial de cada
  // medidor y el filtro por mes se aplica después. Orden por mes (lo más reciente arriba en cada medidor).
  // Filtro por edificio (4.5, sin piso): v_consumo_medidor.edificio = edificio del medidor de luz. Agua e
  // internet (medidor "General") no tienen edificio: solo aparecen con "Todos".
  const { data, error } = await conLimite(aplicarFiltroEd(db.from("v_consumo_medidor").select("*").eq("categoria", cat), { soloEdificio: true })
    .gte("mes", mesMas(primerDiaMesISO(), -23)).order("mes", { ascending: false }).order("medidor"), "Consumo");
  if (error) throw error;
  const filas = data || [];
  const u = unidadConsumo(cat); // kWh (luz), m³ (agua); internet no tiene consumo
  const num = (n, dec = 1) => Number(n).toLocaleString("es-MX", { maximumFractionDigits: dec });
  // Umbral vigente del parámetro (igual en todas las filas); null si la vista aún no trae la columna.
  const umbral = filas.find((f) => f.umbral_alerta != null)?.umbral_alerta;

  // Una tabla por medidor (luz) o una sola tabla 'General' (agua e internet).
  const grupos = [];
  filas.forEach((f) => {
    let gr = grupos.find((x) => x.medidor === f.medidor);
    if (!gr) grupos.push((gr = { medidor: f.medidor, cuartos: f.cuartos_atendidos, filas: [] }));
    gr.filas.push(f);
  });
  grupos.sort((a, b) => String(a.medidor).localeCompare(String(b.medidor), "es", { numeric: true })); // medidores en orden

  const tabla = (gr) => `
    <div class="tabla-scroll"><table>
      <thead><tr><th>Mes</th><th class="num">Monto</th>
        ${u ? `<th class="num">Consumo (${u})</th><th class="num">$/${u}</th>` : ""}
        <th class="num">Prom. previo</th><th class="num">Var.</th></tr></thead>
      <tbody>${gr.filas.map((f) => {
        const v = f.variacion != null ? Number(f.variacion) : null;
        const alerta = f.alerta === true; // decidido por la base
        return `<tr class="${alerta ? "alerta" : ""}">
          <td>${mesAnio(f.mes)}</td>
          <td class="num">${dinero(f.monto)}</td>
          ${u ? `<td class="num">${f.consumo != null ? num(f.consumo) : "—"}</td>
                 <td class="num">${f.costo_unitario != null ? MXN2.format(Number(f.costo_unitario)) : "—"}</td>` : ""}
          <td class="num">${f.promedio_previo != null ? dinero(f.promedio_previo) : "—"}</td>
          <td class="num">${v == null ? "—" : (alerta ? "⚠ " : "") + (v > 0 ? "+" : "") + Math.round(v * 100) + "%"}</td></tr>`;
      }).join("")}</tbody></table></div>`;

  $("#contenido").innerHTML = `
    ${filtroEdHTML(catEd, { soloEdificio: true })}
    ${hayFiltroEd(true) ? `<p class="suave nota-ed">${AVISO_GASTOS_ED}</p>` : ""}
    <div class="filtros">
      <label>Categoría <select id="fc-cat">
        ${["Luz", "Agua", "Internet"].map((c) => `<option ${c === cat ? "selected" : ""}>${c}</option>`).join("")}</select></label>
    </div>
    <p class="suave" style="margin-top:10px">Últimos 24 meses. Sale de los recibos capturados en Gastos. La variación compara en pesos el monto del mes contra el promedio de los meses anteriores.${umbral != null ? ` En rojo: más de ${Math.round(Number(umbral) * 100)}% arriba del promedio.` : ""}</p>
    ${grupos.length ? grupos.map((gr) => `
      <article class="tarjeta" style="margin-top:12px">
        <h3>${cat === "Luz" ? "Medidor " + esc(gr.medidor) : esc(cat) + " · " + esc(gr.medidor)}</h3>
        ${cat === "Luz" && gr.cuartos != null ? `<p class="suave">Atiende ${esc(gr.cuartos)} ${plural(gr.cuartos, "cuarto", "cuartos")}</p>` : ""}
        ${tabla(gr)}
      </article>`).join("") : hayFiltroEd(true) && cat !== "Luz"
        ? `<p class="vacio">${esc(cat)} es un gasto general del inmueble: elige “Todos” en Edificio para verlo.</p>`
        : `<p class="vacio">Sin recibos de ${esc(cat)} capturados${hayFiltroEd(true) ? " para este edificio" : ""}.</p>`}
    <div class="acciones"><button class="btn" id="fc-gastos" type="button">🧾 Capturar recibo en Gastos</button></div>`;

  activarFiltroEd("consumo");
  $("#fc-cat").onchange = (e) => { estado.filtroConsumo.categoria = e.target.value; irA("consumo"); };
  $("#fc-gastos").onclick = () => irA("gastos");
}

// ---------- 7d. Cierre y reapertura de mes (solo propietario) ----------
// Fuentes:
//  · v_estado_meses: un renglón por mes con cargos, pagados, pendientes, pagos_sin_cerrar, cerrado, cerrado_en
//    y recomendado_cerrar (mes ya terminado con pagos cobrados sin congelar). La base decide la recomendación.
//  · v_cierres: la "foto financiera" guardada al cerrar (renta facturada/cobrada, recargos, retenciones de
//    depósito, gastos, inversiones y utilidad). Desde 07_fase3.sql la utilidad es
//    renta cobrada + recargos + retenciones de depósito − gastos operativos (la calcula la base).
//  · v_metricas_mensuales: los mismos números HOY, para comparar contra la foto y detectar cambios posteriores.
// Acciones: rpc cerrar_mes(p_periodo) y reabrir_mes(p_periodo), siempre con confirmación. El cierre es manual.
// Reglas (las hace cumplir la base): cerrar congela los pagos cobrados; los cargos pendientes se pueden seguir
// cobrando y después el mes vuelve a quedar "recomendado cerrar" para congelarlos; reabrir es para corregir,
// borra la foto, y al volver a cerrar se regenera.

// Fecha y hora local de un timestamptz (es un instante absoluto, aquí sí aplica Date).
function fechaHora(ts) {
  if (!ts) return "—";
  const d = new Date(ts);
  return `${d.getDate()} ${MESES[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// Conceptos de la foto financiera: [columna, etiqueta]. Mismos nombres en v_cierres y v_metricas_mensuales.
const CONCEPTOS_FOTO = [
  ["renta_facturada", "Renta facturada"], ["renta_cobrada", "Renta cobrada"], ["recargos_cobrados", "Recargos cobrados"],
  ["retenciones_deposito", "Retenciones de depósito"], ["gastos_operativos", "Gastos operativos"], ["inversiones", "Inversiones"], ["utilidad_operativa", "Utilidad operativa"],
];
// v_cierres trae una fila por cada mes cerrado; las columnas de dinero vienen vacías si el cierre no tiene foto
// (cierres hechos antes de que existiera la foto financiera).
const conFoto = (f) => !!f && f.renta_facturada != null;

// Bloque "Controles automáticos" de Cierre de mes. Filas n = 1 (renta contra vigencia) y n = 2 (cuartos sin
// cargo el mes anterior) de v_revision. Son SOLO advertencias: no bloquean el cierre (la base valida lo que debe
// impedir). Si la consulta falla se avisa en el bloque y el resto de la pantalla sigue funcionando.
function bloqueControles({ data, error }) {
  if (error) console.error(error);
  const filas = data || [];
  if (!error && !filas.length) return "";
  return `<section class="tarjeta" id="controles" style="margin-bottom:10px"><b>Controles automáticos</b>
    ${error ? '<p class="suave" style="margin:6px 0 0">No se pudieron consultar los controles.</p>' : filas.map((r) => {
      const ok = Number(r.resultado) === 0;
      return `<div class="fila" style="margin-top:8px"><span>${esc(r.control)}</span>
        ${ok ? '<span style="white-space:nowrap">✅ 0</span>' : `<span class="etq ${r.tipo === "Error" ? "mal" : "aviso"}" style="white-space:nowrap">⚠ ${esc(r.resultado)}</span>`}</div>`;
    }).join("")}
    ${filas.some((r) => Number(r.resultado) > 0) ? '<p class="suave" style="margin:8px 0 0">Conviene corregirlo antes de cerrar. No impide el cierre.</p>' : ""}</section>`;
}

async function vistaCierres() {
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">El cierre de mes solo lo hace el propietario.</p>';
    return;
  }
  const [em, ci, mt, ctrl] = await Promise.all([
    conLimite(db.from("v_estado_meses").select("*").order("periodo", { ascending: false }), "Cierre · meses"),
    conLimite(db.from("v_cierres").select("*"), "Cierre · fotos"),
    conLimite(db.from("v_metricas_mensuales").select("*"), "Cierre · métricas"),
    conLimite(db.from("v_revision").select("*").in("n", [1, 2]).order("n"), "Cierre · controles"), // controles automáticos (solo advertencias)
  ]);
  if (em.error) throw em.error;
  if (ci.error) throw ci.error;
  if (mt.error) throw mt.error;
  const meses = em.data || [];
  const fotoDe = (p) => (ci.data || []).find((c) => c.periodo === p);
  const hoyDe = (p) => (mt.data || []).find((x) => x.mes === p);
  const actual = primerDiaMesISO();
  const recomendados = meses.filter((x) => x.recomendado_cerrar);

  $("#contenido").innerHTML = `
    ${bloqueControles(ctrl)}
    ${recomendados.length ? `<div class="tarjeta" style="border-color: var(--ambar)">
      <span class="etq aviso">Recordatorio</span>
      <p style="margin:6px 0 0">${recomendados.length === 1 ? "Este mes ya terminó y tiene" : "Estos meses ya terminaron y tienen"} pagos cobrados sin congelar:
        <b>${recomendados.map((x) => mesCompleto(x.periodo)).join(", ")}</b>. Ciérralos cuando ya se haya cobrado lo esperado.</p></div>`
      : '<div class="kpi"><small>Cierres</small><b>✅ Sin meses pendientes de cerrar</b></div>'}
    <div class="lista">${meses.map((x) => {
      const enCurso = x.periodo >= actual; // texto 'YYYY-MM-DD' se compara bien
      const etq = x.cerrado
        ? '<span class="etq info">🔒 Cerrado</span>'
        : enCurso ? '<span class="etq ok">Mes en curso</span>' : '<span class="etq aviso">Abierto</span>';
      const foto = x.cerrado ? fotoDe(x.periodo) : null;
      return `<article class="tarjeta">
        <div class="fila"><div><strong>${mesCompleto(x.periodo)}</strong><br>
          <span class="suave">${x.cerrado ? "Cerrado el " + fechaHora(x.cerrado_en) : "Sin cerrar"}</span></div>
          <div style="text-align:right">${etq}${x.recomendado_cerrar ? '<br><span class="etq aviso" style="margin-top:4px">Recomendado cerrar</span>' : ""}</div></div>
        <p class="suave" style="margin:6px 0 0">${x.cargos} ${plural(x.cargos, "cargo", "cargos")} · ${x.pagados} ${plural(x.pagados, "pagado", "pagados")} · ${x.pendientes} ${plural(x.pendientes, "pendiente", "pendientes")}${Number(x.pagos_sin_cerrar) > 0 ? ` · <b>${x.pagos_sin_cerrar} ${plural(x.pagos_sin_cerrar, "pago", "pagos")} sin congelar</b>` : ""}</p>
        <div class="acciones">
          ${!x.cerrado ? `<button class="btn${enCurso ? "" : " primario"}" data-cerrar="${esc(x.periodo)}" type="button">Cerrar mes</button>` : ""}
          ${x.cerrado && (Number(x.pagos_sin_cerrar) > 0 || !conFoto(foto)) ? `<button class="btn primario" data-cerrar="${esc(x.periodo)}" type="button">Volver a cerrar</button>` : ""}
          ${x.cerrado ? `<button class="btn" data-foto="${esc(x.periodo)}" type="button">${conFoto(foto) ? "Ver foto" : "Sin foto"}</button>` : ""}
          ${x.cerrado ? `<button class="btn peligro" data-reabrir="${esc(x.periodo)}" type="button">Reabrir</button>` : ""}
        </div></article>`;
    }).join("") || '<p class="vacio">Aún no hay meses con cargos.</p>'}</div>`;

  const porPeriodo = (p) => meses.find((x) => x.periodo === p);

  // Cerrar (o volver a cerrar). Si el mes aún no termina se advierte antes.
  $("#contenido").querySelectorAll("[data-cerrar]").forEach((b) => b.addEventListener("click", async () => {
    const x = porPeriodo(b.dataset.cerrar);
    const aviso1 = x.periodo >= actual
      ? `⚠ ${mesCompleto(x.periodo)} todavía no termina. Lo normal es cerrarlo cuando termine y ya se haya cobrado lo esperado.\n\n` : "";
    const texto = `${aviso1}¿${x.cerrado ? "Volver a cerrar" : "Cerrar"} ${mesCompleto(x.periodo)}?\n\n` +
      `· ${x.pagos_sin_cerrar} ${plural(x.pagos_sin_cerrar, "pago cobrado quedará congelado", "pagos cobrados quedarán congelados")} como historial fijo.\n` +
      `· ${x.pendientes} ${plural(x.pendientes, "cargo pendiente se podrá", "cargos pendientes se podrán")} seguir cobrando.\n` +
      `· Se guardará la foto financiera del mes.`;
    if (!confirm(texto)) return;
    b.disabled = true;
    const { error } = await db.rpc("cerrar_mes", { p_periodo: x.periodo });
    b.disabled = false;
    if (error) return falla(error);
    aviso(`${mesCompleto(x.periodo)} cerrado`);
    irA("cierres");
  }));

  // Reabrir: solo para corregir; borra la foto y hay que volver a cerrar.
  $("#contenido").querySelectorAll("[data-reabrir]").forEach((b) => b.addEventListener("click", async () => {
    const x = porPeriodo(b.dataset.reabrir);
    const texto = `¿Reabrir ${mesCompleto(x.periodo)}?\n\n` +
      `Reabrir es SOLO para corregir un error:\n` +
      `· Los pagos del mes dejarán de estar congelados.\n` +
      `· Se borrará la foto financiera del cierre.\n` +
      `· Al terminar la corrección, vuelve a cerrar el mes (la foto se regenera).\n\nQuedará registrado en la bitácora.`;
    if (!confirm(texto)) return;
    b.disabled = true;
    const { error } = await db.rpc("reabrir_mes", { p_periodo: x.periodo });
    b.disabled = false;
    if (error) return falla(error);
    aviso(`${mesCompleto(x.periodo)} reabierto: corrige y vuelve a cerrarlo`);
    irA("cierres");
  }));

  // Foto financiera del cierre contra los números de hoy.
  $("#contenido").querySelectorAll("[data-foto]").forEach((b) => b.addEventListener("click", () => {
    const x = porPeriodo(b.dataset.foto);
    modalFotoCierre(x, fotoDe(x.periodo), hoyDe(x.periodo));
  }));
}

// Ventana con la foto financiera guardada al cerrar y los números actuales del mismo mes.
// La diferencia solo se resta para señalar qué cambió después del cierre (ambos valores vienen de la base).
function modalFotoCierre(x, foto, hoy) {
  const m = $("#modal");
  const filas = CONCEPTOS_FOTO.map(([col, etiqueta]) => {
    const a = foto?.[col], h = hoy?.[col];
    const dif = a != null && h != null ? Number(h) - Number(a) : null;
    const cambio = dif != null && Math.abs(dif) >= 0.5;
    return `<tr class="${cambio ? "cambio" : ""}"><td>${etiqueta}</td>
      <td class="num">${a != null ? dinero(a) : "—"}</td>
      <td class="num">${h != null ? dinero(h) : "—"}</td>
      <td class="num">${dif == null ? "—" : cambio ? (dif > 0 ? "+" : "−") + dinero(Math.abs(dif)) : "="}</td></tr>`;
  }).join("");
  const tieneFoto = conFoto(foto);
  const hayCambios = tieneFoto && CONCEPTOS_FOTO.some(([col]) => foto?.[col] != null && hoy?.[col] != null && Math.abs(Number(hoy[col]) - Number(foto[col])) >= 0.5);
  m.innerHTML = `<h2>Foto de ${mesCompleto(x.periodo)}</h2>
    <p class="suave">Cerrado el ${fechaHora(x.cerrado_en)}${foto ? ` · ${foto.pagos_cerrados} ${plural(foto.pagos_cerrados, "pago congelado", "pagos congelados")}, ${foto.pagos_pendientes} ${plural(foto.pagos_pendientes, "pendiente", "pendientes")} al cerrar` : ""}</p>
    ${tieneFoto ? `<div class="tabla-scroll"><table>
      <thead><tr><th>Concepto</th><th class="num">Al cerrar</th><th class="num">Hoy</th><th class="num">Dif.</th></tr></thead>
      <tbody>${filas}</tbody></table></div>
      <p class="suave" style="margin-top:8px">${hayCambios
        ? "⚠ Hay cambios después del cierre (por ejemplo, un pendiente que se cobró o un gasto corregido). Si son correctos, vuelve a cerrar el mes para actualizar la foto."
        : "✅ Los números de hoy coinciden con la foto del cierre."}</p>`
      : '<p class="vacio">Este cierre no tiene foto financiera (se hizo antes de que existiera). Vuelve a cerrar el mes para generarla.</p>'}
    <div class="acciones"><button class="btn" id="foto-cerrar" type="button">Regresar</button></div>`;
  m.showModal();
  $("#foto-cerrar").onclick = () => m.close();
}

// ---------- 7e. Pronto Pago ----------
// Fuentes (todo lo calcula la base; la app no evalúa puntualidad ni antigüedad):
//  · rpc fn_pronto_pago_resumen(p_anio) → [{anio, elegibles, perdieron, incompletos, no_aplica,
//    monto_confirmado, monto_potencial, aprobados, monto_aprobado}]. Sin p_anio evalúa el próximo enero.
//  · rpc fn_pronto_pago_panel(p_anio) → una fila por cuarto: estado (Elegible / Perdió / Incompleto /
//    No aplica (antigüedad)), meses (12 símbolos), conteos, descuento y si ya está aprobado.
// Reglas: el descuento NO se aplica solo; el propietario confirma la lista (aprobar_pronto_pago aprueba a
// todos los Elegibles) y puede retirar uno (retirar_pronto_pago) mientras su enero no se cobre con descuento.
// Si se vuelve a confirmar, los Elegibles retirados regresan. El administrador solo consulta.

// Significado de cada símbolo de la columna meses (lo genera la base).
const SIMBOLOS_PP = {
  "✔": ["ok", "a tiempo"], "✘": ["mal", "tarde"], "?": ["aviso", "sin registro"],
  "…": ["info", "pendiente a tiempo"], "·": ["", "futuro"], "—": ["", "antes de llegar"],
};
const ETQ_ESTADO_PP = { Elegible: "ok", "Perdió": "mal", Incompleto: "aviso" }; // "No aplica…" → info

async function vistaProntoPago() {
  const esProp = estado.rol === "propietario";
  // Primero el resumen: trae el año evaluado (si no se eligió, la base decide el próximo enero).
  const { data: rs, error: e1 } = await db.rpc("fn_pronto_pago_resumen", estado.ppAnio ? { p_anio: estado.ppAnio } : {});
  if (e1) throw e1;
  const r = Array.isArray(rs) ? rs[0] : rs;
  if (!r) { $("#contenido").innerHTML = '<p class="vacio">Sin datos de Pronto Pago.</p>'; return; }
  const anio = Number(r.anio);
  if (estado.ppAnioDef == null && !estado.ppAnio) estado.ppAnioDef = anio; // año por omisión (próximo enero)
  const { data: filas, error: e2 } = await conLimite(db.rpc("fn_pronto_pago_panel", { p_anio: anio }), "Pronto Pago · panel");
  if (e2) throw e2;
  const lista = filas || [];
  const def = estado.ppAnioDef ?? anio;
  const anios = [def, def - 1, def - 2];

  $("#contenido").innerHTML = `
    <div class="filtros">
      <label>Descuento de enero <select id="pp-anio">${anios.map((a) => `<option value="${a}" ${a === anio ? "selected" : ""}>${a}</option>`).join("")}</select></label>
    </div>
    <div class="kpis" style="margin-top:12px">
      <div class="kpi"><small>Elegibles</small><b>${r.elegibles}</b><small>${dinero(r.monto_confirmado)} si se confirman</small></div>
      <div class="kpi"><small>Aprobados</small><b>${r.aprobados}</b><small>${dinero(r.monto_aprobado)} confirmado</small></div>
      <div class="kpi"><small>Incompletos</small><b>${r.incompletos}</b><small>Potencial total ${dinero(r.monto_potencial)}</small></div>
      <div class="kpi"><small>Perdieron · No aplica</small><b>${r.perdieron} · ${r.no_aplica}</b><small>No reciben descuento</small></div>
    </div>
    ${esProp ? `<div class="acciones">
      <button class="btn primario" id="pp-aprobar" type="button" ${Number(r.elegibles) > 0 ? "" : "disabled"}>Confirmar lista de ${anio}</button></div>
      <p class="suave" style="margin-top:6px">El descuento no se aplica solo: solo lo reciben en su cargo de enero los inquilinos aprobados.</p>` : ""}
    <p class="suave" style="margin-top:10px">${Object.entries(SIMBOLOS_PP).map(([s, [, t]]) => `${s} ${t}`).join(" · ")}</p>
    <div class="lista">${lista.map((f) => {
      const ventana = f.ventana_inicio ? `${mesAnio(f.ventana_inicio)} – ${mesAnio(mesMas(f.ventana_inicio, 11))}` : "";
      const simbolos = [...String(f.meses || "")];
      const celdas = simbolos.map((s, i) => {
        const [cls, txt] = SIMBOLOS_PP[s] || ["", ""];
        const mes = f.ventana_inicio ? mesAnio(mesMas(f.ventana_inicio, i)) : "";
        return `<span class="pp-mes ${cls}" title="${esc(mes)}: ${esc(txt)}"><small>${f.ventana_inicio ? esc(mes.slice(0, 3)) : ""}</small>${esc(s)}</span>`;
      }).join("");
      const cls = ETQ_ESTADO_PP[f.estado] || "info";
      return `<article class="tarjeta">
        <div class="fila"><div><strong>${esc(f.cuarto)}</strong> · ${esc(f.inquilino)}<br>
          <span class="suave">Desde ${fechaCorta(f.inicio)}${f.cumple_antiguedad ? "" : " · sin antigüedad suficiente"}</span></div>
          <div style="text-align:right"><span class="etq ${cls}">${esc(f.estado)}</span>
            ${Number(f.descuento) > 0 ? `<div class="monto" style="margin-top:4px">${dinero(f.descuento)}</div>` : ""}</div></div>
        <div class="pp-meses" aria-label="Meses evaluados ${esc(ventana)}">${celdas}</div>
        <p class="suave" style="margin:6px 0 0">${esc(ventana)} · ${f.a_tiempo} a tiempo · ${f.tarde} tarde · ${f.por_completar} por completar${f.perdio_en ? ` · perdió en ${mesAnio(f.perdio_en)}` : ""}</p>
        ${f.aprobado ? `<div class="fila" style="margin-top:8px"><span class="etq ok">✅ Aprobado ${dinero(f.monto_aprobado)}${f.aprobado_en ? " · " + fechaHora(f.aprobado_en) : ""}</span>
          ${esProp ? `<button class="btn peligro" data-retirar="${esc(f.cuarto)}" type="button">Retirar</button>` : ""}</div>` : ""}
      </article>`;
    }).join("") || '<p class="vacio">No hay inquilinos vigentes.</p>'}</div>`;

  $("#pp-anio").onchange = (e) => { estado.ppAnio = Number(e.target.value); irA("prontopago"); };
  if (!esProp) return;

  // Confirmar la lista: aprueba a todos los Elegibles del año (los ya aprobados no se repiten).
  $("#pp-aprobar").onclick = async () => {
    const texto = `¿Confirmar la lista de Pronto Pago para enero de ${anio}?\n\n` +
      `· Se aprueba el descuento ${plural(r.elegibles, "a", "a los")} ${r.elegibles} ${plural(r.elegibles, "inquilino Elegible", "inquilinos Elegibles")} (${dinero(r.monto_confirmado)}).\n` +
      `· Solo los aprobados lo reciben en su cargo de enero; los ya aprobados no se repiten.\n` +
      `· Si retiraste a alguien Elegible, al confirmar de nuevo regresa a la lista.`;
    if (!confirm(texto)) return;
    const b = $("#pp-aprobar");
    b.disabled = true;
    const { data: res, error } = await db.rpc("aprobar_pronto_pago", { p_anio: anio });
    b.disabled = false;
    if (error) return falla(error);
    aviso(`${res.nuevos} ${plural(res.nuevos, "nuevo", "nuevos")} · ${res.total_aprobados} ${plural(res.total_aprobados, "aprobado", "aprobados")} · ${dinero(res.monto_total)}`);
    const pagados = res.ya_pagados || [];
    if (pagados.length) modalYaPagados(anio, pagados);
    irA("prontopago");
  };

  // Retirar el descuento de un cuarto (la base lo impide si su enero ya se cobró con descuento).
  $("#contenido").querySelectorAll("[data-retirar]").forEach((b) => b.addEventListener("click", async () => {
    const cuarto = b.dataset.retirar;
    const texto = `¿Retirar el descuento de Pronto Pago de ${cuarto} para enero de ${anio}?\n\n` +
      `Aviso: si después vuelves a confirmar la lista, los Elegibles retirados regresan. ` +
      `Retira después de la última confirmación.`;
    if (!confirm(texto)) return;
    b.disabled = true;
    const { error } = await db.rpc("retirar_pronto_pago", { p_anio: anio, p_cuarto: cuarto });
    b.disabled = false;
    if (error) return falla(error);
    aviso(`Descuento de ${cuarto} retirado`);
    irA("prontopago");
  }));
}

// Cuartos que pagaron enero ANTES de aprobarse: ese pago salió sin descuento y hay que compensarlo a mano.
function modalYaPagados(anio, cuartos) {
  const m = $("#modal");
  m.innerHTML = `<h2>Compensar a mano</h2>
    <p style="margin-top:8px">Estos cuartos pagaron enero de ${anio} <b>antes</b> de que se aprobara su descuento,
      así que ese pago ya salió sin descuento:</p>
    <p style="margin-top:8px">${cuartos.map((c) => `<span class="etq aviso" style="margin:2px">${esc(c)}</span>`).join(" ")}</p>
    <p class="suave" style="margin-top:8px">Compensa el descuento a mano con cada inquilino.</p>
    <div class="acciones"><button class="btn primario" id="yp-ok" type="button">Entendido</button></div>`;
  m.showModal();
  $("#yp-ok").onclick = () => m.close();
}

// ---------- 7f. Inquilinos y estancias ----------
// Fuentes:
//  · v_vigencia_actual: una fila por cuarto activo con la renta vigente este mes (renta_base, refrigerador,
//    internet_adicional, total) y fin_estancia si el inquilino ya salió pero su último mes aún corre.
//  · v_estancias: historial (estancia_id, cuarto, inquilino_id, inquilino, telefono, inicio, fin, deposito,
//    pronto_pago_previo, notas, estado 'Vigente'/'Terminada', meses_estancia).
// Un cuarto está OCUPADO si tiene una estancia 'Vigente' (sin fecha de salida); si no, está LIBRE y admite alta
// (también cuando el anterior ya salió este mes: relevo; cada uno tiene su propio cargo ese mes).
// Acciones (todas validadas por la base; sus mensajes se muestran tal cual con falla()):
//  · rpc alta_inquilino: crea inquilino + estancia + vigencia + PRIMER cargo (prorrateo sin recargo si llega
//    después del día 1). La vista previa del primer cargo la calcula rpc fn_prorrateo_ingreso.
//  · rpc registrar_salida: el monto del último mes es OBLIGATORIO (0 = ese mes no se cobra).
//  · rpc cambiar_renta: solo propietario.
//  · update a inquilinos (teléfono) y estancias (notas, depósito): ambos roles.
//  · rpc cambiar_cuarto (Fase 3): ver modalCambioCuarto. Nunca se simula con salida + alta.

// Texto → número o null (campos opcionales).
const numONull = (v) => (String(v ?? "").trim() === "" ? null : Number(v));

async function vistaInquilinos() {
  const esProp = estado.rol === "propietario";
  // Filtro por edificio y piso (4.5) en ambas consultas (las dos vistas traen edificio y piso).
  const cat = await catalogoEdificios();
  const [va, ve] = await Promise.all([
    conLimite(aplicarFiltroEd(db.from("v_vigencia_actual").select("*")).order("cuarto"), "Inquilinos · vigencias"),
    conLimite(aplicarFiltroEd(db.from("v_estancias").select("*")), "Inquilinos · estancias"),
  ]);
  if (va.error) throw va.error;
  if (ve.error) throw ve.error;
  const cuartos = va.data || [];
  const estancias = ve.data || [];
  const vigentePor = (c) => estancias.find((e) => e.cuarto === c && e.estado === "Vigente");
  const { vista, filtro, q } = estado.inq;

  const selector = `<div class="filtros">
      <button class="btn pestana ${vista === "cuartos" ? "primario" : ""}" aria-pressed="${vista === "cuartos"}" data-sub="cuartos" type="button">Por cuarto</button>
      <button class="btn pestana ${vista === "historial" ? "primario" : ""}" aria-pressed="${vista === "historial"}" data-sub="historial" type="button">Historial</button></div>`;

  let cuerpo;
  if (vista === "cuartos") {
    const libres = cuartos.filter((c) => !vigentePor(c.cuarto)).length;
    cuerpo = `<p class="suave" style="margin-top:10px">${cuartos.length - libres} ${plural(cuartos.length - libres, "ocupado", "ocupados")} · ${libres} ${plural(libres, "libre", "libres")}</p>
      <div class="lista">${cuartos.map((c) => {
        const e = vigentePor(c.cuarto);
        if (!e) {
          // Libre: sin estancia vigente. Si el anterior salió este mes, se avisa (relevo).
          return `<article class="tarjeta"><div class="fila"><div><strong>${esc(c.cuarto)}</strong> · <span class="suave">Libre</span><br>
              ${c.fin_estancia ? `<span class="suave">${esc(c.inquilino || "")} salió el ${fechaCorta(c.fin_estancia)}</span>` : '<span class="suave">Sin inquilino</span>'}</div>
              <span class="etq aviso">Libre</span></div>
            <div class="acciones"><button class="btn primario" data-alta="${esc(c.cuarto)}" type="button">＋ Dar de alta</button></div></article>`;
        }
        return `<article class="tarjeta"><div class="fila"><div><strong>${esc(c.cuarto)}</strong> · ${esc(e.inquilino)}<br>
            <span class="suave">Desde ${fechaCorta(e.inicio)} · ${e.meses_estancia ?? "—"} ${plural(e.meses_estancia, "mes", "meses")} · Tel. ${esc(e.telefono || "—")}</span></div>
            <div style="text-align:right"><div class="monto">${c.total != null ? dinero(c.total) : "—"}</div><span class="etq ok">Ocupado</span></div></div>
          <div class="acciones">
            <button class="btn" data-editar="${esc(e.estancia_id)}" type="button">Editar datos</button>
            ${esProp ? `<button class="btn" data-renta="${esc(c.cuarto)}" type="button">Cambiar renta</button>` : ""}
            <button class="btn" data-cambio="${esc(c.cuarto)}" type="button">Cambiar de cuarto</button>
            <button class="btn peligro" data-salida="${esc(c.cuarto)}" type="button">Registrar salida</button></div></article>`;
      }).join("") || '<p class="vacio">Sin cuartos activos.</p>'}</div>`;
  } else {
    const qq = q.trim().toLowerCase();
    const lista = estancias
      .filter((e) => !filtro || e.estado === filtro)
      .filter((e) => !qq || String(e.cuarto).toLowerCase().includes(qq) || String(e.inquilino || "").toLowerCase().includes(qq));
    cuerpo = `<div class="filtros" style="margin-top:12px">
        <label>Estado <select id="inq-filtro">
          ${[["Vigente", "Vigentes"], ["Terminada", "Terminadas"], ["", "Todas"]].map(([v, t]) => `<option value="${v}" ${v === filtro ? "selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Buscar <input id="inq-q" placeholder="Cuarto o nombre" value="${esc(q)}"></label></div>
      <p class="suave" style="margin-top:10px">${lista.length} ${plural(lista.length, "estancia", "estancias")}</p>
      <div class="lista">${lista.map((e) => `
        <article class="tarjeta"><div class="fila"><div><strong>${esc(e.cuarto)}</strong> · ${esc(e.inquilino)}<br>
            <span class="suave">${fechaCorta(e.inicio)} – ${e.fin ? fechaCorta(e.fin) : "hoy"} · ${e.meses_estancia ?? "—"} ${plural(e.meses_estancia, "mes", "meses")}</span><br>
            <span class="suave">Tel. ${esc(e.telefono || "—")} · Depósito ${e.deposito != null ? dinero(e.deposito) : "no registrado"}</span>
            ${e.notas ? `<br><span class="suave">📝 ${esc(e.notas)}</span>` : ""}</div>
            <span class="etq ${e.estado === "Vigente" ? "ok" : "info"}">${esc(e.estado)}</span></div>
          <div class="acciones"><button class="btn" data-editar="${esc(e.estancia_id)}" type="button">Editar datos</button></div></article>`).join("")
        || '<p class="vacio">Sin estancias con este filtro.</p>'}</div>`;
  }
  $("#contenido").innerHTML = filtroEdHTML(cat) + selector + cuerpo;
  activarFiltroEd("inquilinos");

  const cont = $("#contenido");
  cont.querySelectorAll("[data-sub]").forEach((b) => b.addEventListener("click", () => { estado.inq.vista = b.dataset.sub; irA("inquilinos"); }));
  const f = $("#inq-filtro");
  if (f) f.onchange = (e) => { estado.inq.filtro = e.target.value; irA("inquilinos"); };
  const qi = $("#inq-q");
  if (qi) qi.oninput = (e) => {
    estado.inq.q = e.target.value;
    clearTimeout(vistaInquilinos._t);
    vistaInquilinos._t = setTimeout(() => irA("inquilinos"), 350);
  };
  const cuartoDe = (c) => cuartos.find((x) => x.cuarto === c);
  cont.querySelectorAll("[data-alta]").forEach((b) => b.addEventListener("click", () => modalAlta(cuartoDe(b.dataset.alta))));
  cont.querySelectorAll("[data-salida]").forEach((b) => b.addEventListener("click", () => modalSalida(cuartoDe(b.dataset.salida), vigentePor(b.dataset.salida))));
  cont.querySelectorAll("[data-cambio]").forEach((b) => b.addEventListener("click", () => modalCambioCuarto(cuartoDe(b.dataset.cambio), "inquilinos")));
  cont.querySelectorAll("[data-renta]").forEach((b) => b.addEventListener("click", () => modalRenta(cuartoDe(b.dataset.renta), vigentePor(b.dataset.renta))));
  cont.querySelectorAll("[data-editar]").forEach((b) => b.addEventListener("click", () => modalEditarEstancia(estancias.find((e) => String(e.estancia_id) === b.dataset.editar))));
}

// Alta de inquilino. Campos = parámetros de alta_inquilino (no se piden correo, escuela ni contacto de emergencia).
// La renta se sugiere con la del cuarto si la hay (el anterior inquilino); se puede cambiar.
function modalAlta(c) {
  const m = $("#modal");
  m.innerHTML = `<form method="dialog" id="form-alta">
    <h2>Alta en ${esc(c.cuarto)}</h2>
    ${c.fin_estancia ? `<p class="suave">${esc(c.inquilino || "El inquilino anterior")} salió el ${fechaCorta(c.fin_estancia)}. Si llega este mismo mes, cada uno tendrá su propio cargo.</p>` : ""}
    <label>Nombre completo <input id="al-nombre" maxlength="120" required autocomplete="off"></label>
    <label>Teléfono (10 dígitos) <input id="al-tel" type="tel" inputmode="tel" maxlength="20" placeholder="Opcional" autocomplete="off"></label>
    <div class="dos-col">
      <label>Fecha de ingreso <input type="date" id="al-inicio" value="${hoyISO()}" required></label>
      <label>Depósito <input type="number" id="al-deposito" min="0" step="1" inputmode="decimal" placeholder="Opcional"></label>
      <label>Renta base <input type="number" id="al-renta" min="1" step="1" inputmode="decimal" value="${c.renta_base != null ? esc(c.renta_base) : ""}" required></label>
      <label>Refrigerador <input type="number" id="al-refri" min="0" step="1" inputmode="decimal" value="${c.refrigerador != null ? esc(c.refrigerador) : 0}"></label>
      <label>Internet adicional <input type="number" id="al-inter" min="0" step="1" inputmode="decimal" value="${c.internet_adicional != null ? esc(c.internet_adicional) : 0}"></label>
      <label>Primer mes de cobro <input type="month" id="al-mes"></label>
    </div>
    <p class="suave" style="margin-top:4px">Deja el primer mes vacío para cobrar desde el mes de ingreso.</p>
    <div class="tarjeta" style="margin-top:10px"><b id="al-preview">Primer cargo: —</b>
      <p class="suave" id="al-preview-nota" style="margin-top:4px"></p></div>
    <label>Monto del primer mes (solo si quieres otro) <input type="number" id="al-monto" min="0" step="1" inputmode="decimal" placeholder="Opcional: sustituye el calculado"></label>
    <label>Pronto Pago antes del sistema <select id="al-pp">
      <option value="">Sin capturar</option><option value="si">Sí cumplió</option><option value="no">No cumplió</option></select></label>
    <p class="suave" style="margin-top:4px">Solo para quien ya vivía aquí antes de usar la app.</p>
    <label>Notas <input id="al-notas" maxlength="300" placeholder="Opcional"></label>
    <div class="acciones">
      <button class="btn primario" id="al-ok" type="submit">Dar de alta</button>
      <button class="btn" type="button" id="al-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  $("#al-cancel").onclick = () => m.close();

  // Vista previa del primer cargo. El monto lo calcula la base (fn_prorrateo_ingreso); aquí solo se arma
  // p_total = renta + refrigerador + internet, como indica el contrato.
  const total = () => (Number($("#al-renta").value) || 0) + (Number($("#al-refri").value) || 0) + (Number($("#al-inter").value) || 0);
  let tPrev, nPrev = 0;
  const previa = () => {
    clearTimeout(tPrev);
    tPrev = setTimeout(async () => {
      const ini = $("#al-inicio").value, mes = $("#al-mes").value, override = $("#al-monto").value, t = total();
      const out = $("#al-preview"), nota = $("#al-preview-nota");
      if (!ini || !(t > 0)) { out.textContent = "Primer cargo: —"; nota.textContent = "Captura fecha de ingreso y renta."; return; }
      const mesIngreso = ini.slice(0, 7);
      if (override !== "") { out.textContent = `Primer cargo: ${dinero(override)}`; nota.textContent = "Monto capturado a mano."; return; }
      if (mes && mes > mesIngreso) {
        out.textContent = `Primer cargo (${mesAnio(mes + "-01")}): ${dinero(t)}`;
        nota.textContent = "Renta completa, con las reglas normales de recargo.";
        return;
      }
      const n = ++nPrev; // descarta respuestas viejas si el usuario sigue escribiendo
      const { data, error } = await db.rpc("fn_prorrateo_ingreso", { p_total: t, p_inicio: ini });
      if (n !== nPrev) return;
      if (error) { out.textContent = "Primer cargo: —"; nota.textContent = error.message; return; }
      out.textContent = `Primer cargo (${mesAnio(mesIngreso + "-01")}): ${dinero(data)}`;
      nota.textContent = Number(data) !== t ? `Prorrateo de los días que quedan del mes, sin recargo (renta mensual ${dinero(t)}).` : "Renta completa del mes.";
    }, 300);
  };
  ["#al-inicio", "#al-renta", "#al-refri", "#al-inter", "#al-mes", "#al-monto"].forEach((id) => $(id).addEventListener("input", previa));
  previa();

  $("#form-alta").onsubmit = async (e) => {
    e.preventDefault();
    const pp = $("#al-pp").value;
    const args = {
      p_cuarto: c.cuarto,
      p_nombre: $("#al-nombre").value.trim(),
      p_telefono: $("#al-tel").value.trim() || null,
      p_inicio: $("#al-inicio").value,
      p_renta_base: Number($("#al-renta").value),
      p_refrigerador: numONull($("#al-refri").value) ?? 0,
      p_internet_adicional: numONull($("#al-inter").value) ?? 0,
      p_deposito: numONull($("#al-deposito").value),
      p_primer_mes: deMes($("#al-mes").value),
      p_monto_primer_mes: numONull($("#al-monto").value),
      p_pronto_pago_previo: pp === "" ? null : pp === "si",
      p_notas: $("#al-notas").value.trim() || null,
    };
    if (!confirm(`¿Dar de alta a ${args.p_nombre} en ${c.cuarto} desde el ${fechaCorta(args.p_inicio)}?\n\n${$("#al-preview").textContent}`)) return;
    const ok = $("#al-ok");
    ok.disabled = true; // evita doble alta
    const { data: r, error } = await db.rpc("alta_inquilino", args);
    ok.disabled = false;
    if (error) return falla(error);
    m.close();
    aviso(r && r.cargo_id
      ? `Alta en ${c.cuarto}: primer cargo de ${mesAnio(r.primer_mes)} por ${dinero(r.monto_primer_cargo)}`
      : `Alta en ${c.cuarto} registrada`);
    irA("inquilinos");
  };
}

// Salida. El monto del último mes SIEMPRE se pide (regla de la base): renta completa, otro importe o 0
// (0 = ese mes no se cobra y el cuarto queda libre ese mes). Se confirma antes de registrar.
function modalSalida(c, e) {
  const m = $("#modal");
  m.innerHTML = `<form method="dialog" id="form-salida">
    <h2>Salida de ${esc(c.cuarto)}</h2>
    <p class="suave">${esc(e.inquilino)} · desde ${fechaCorta(e.inicio)} · renta mensual ${c.total != null ? dinero(c.total) : "—"}</p>
    <div class="dos-col">
      <label>Fecha de salida <input type="date" id="sa-fecha" value="${hoyISO()}" required></label>
      <label>Último mes a cobrar <input type="month" id="sa-mes"></label>
    </div>
    <p class="suave" style="margin-top:4px">Deja el último mes vacío para usar el mes de salida.</p>
    <label>Monto a cobrar del último mes <input type="number" id="sa-monto" min="0" step="1" inputmode="decimal" required placeholder="Obligatorio (puede ser 0)"></label>
    <div class="acciones" style="margin-top:6px">
      ${c.total != null ? `<button class="btn" type="button" id="sa-completa">Renta completa (${dinero(c.total)})</button>` : ""}
      <button class="btn" type="button" id="sa-cero">No cobrar ($0)</button></div>
    <p class="suave" style="margin-top:6px">Con $0 ese mes no se cobra: el último mes cobrado pasa a ser el anterior. Los cargos pendientes posteriores se eliminan; las deudas anteriores siguen en cobranza.</p>
    <div class="acciones">
      <button class="btn peligro" id="sa-ok" type="submit">Registrar salida</button>
      <button class="btn" type="button" id="sa-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  $("#sa-cancel").onclick = () => m.close();
  const bc = $("#sa-completa");
  if (bc) bc.onclick = () => { $("#sa-monto").value = c.total; };
  $("#sa-cero").onclick = () => { $("#sa-monto").value = 0; };

  $("#form-salida").onsubmit = async (ev) => {
    ev.preventDefault();
    const fecha = $("#sa-fecha").value, mes = $("#sa-mes").value, monto = $("#sa-monto").value;
    if (monto === "") return aviso("Indica el monto a cobrar del último mes (puede ser 0).", true);
    const mesTxt = mesAnio((mes || fecha.slice(0, 7)) + "-01");
    if (!confirm(`¿Registrar la salida de ${e.inquilino} (${c.cuarto}) el ${fechaCorta(fecha)}?\n\n` +
      `Último mes (${mesTxt}): ${Number(monto) === 0 ? "no se cobra" : "se cobra " + dinero(monto)}.\n` +
      `Los cargos pendientes posteriores se eliminarán.`)) return;
    const ok = $("#sa-ok");
    ok.disabled = true;
    const { data: r, error } = await db.rpc("registrar_salida", {
      p_cuarto: c.cuarto, p_fecha_salida: fecha, p_monto_ultimo_mes: Number(monto), p_ultimo_mes: deMes(mes),
    });
    ok.disabled = false;
    if (error) return falla(error);
    // Resultado: último mes cobrado, si ya estaba pagado (el monto no se aplicó) y cargos eliminados.
    m.innerHTML = `<h2>Salida registrada</h2>
      <div class="tarjeta" style="margin-top:10px">
        <div class="fila"><span class="suave">Último mes cobrado</span><b>${r.ultimo_mes_cobrado ? mesAnio(r.ultimo_mes_cobrado) : "—"}</b></div>
        <div class="fila"><span class="suave">Cargos pendientes eliminados</span><b>${esc(r.cargos_eliminados)}</b></div></div>
      ${r.ultimo_mes_ya_pagado ? `<p style="margin-top:10px"><span class="etq aviso">Aviso</span> El cargo de ese mes <b>ya estaba pagado</b>: el monto capturado no se aplicó.</p>` : ""}
      <div class="acciones"><button class="btn primario" id="sa-fin" type="button">Listo</button></div>`;
    $("#sa-fin").onclick = () => m.close();
    irA("inquilinos");
  };
}

// ---------- Cambio de cuarto (Fase 3 · propietario y administrador) ----------
// rpc cambiar_cuarto mueve a la MISMA persona a un cuarto libre: cierra la estancia de origen (como una
// salida, con su último mes = mes del cambio) y abre la de destino con su propia vigencia y primer cargo
// (prorrateo sin recargo si el cambio no es día 1). Todo o nada: si algo falla, la base no cambia nada.
// Sigue a la persona: depósito, antigüedad, historial y descuento aprobado de Pronto Pago.
// NUNCA simular esto con salida + alta (reiniciaría la antigüedad).
// Fuentes para el formulario: v_vigencia_actual (renta que tuvo el cuarto destino, solo como sugerencia) y
// v_estancias 'Vigente' (un cuarto sin estancia vigente está libre). La base valida que esté libre y activo.
// c = fila de v_vigencia_actual del cuarto de origen; tabRegreso = pestaña que se refresca al terminar.
async function modalCambioCuarto(c, tabRegreso) {
  const [va, ve] = await Promise.all([
    conLimite(db.from("v_vigencia_actual").select("*").order("cuarto"), "Cambio de cuarto · vigencias"),
    conLimite(db.from("v_estancias").select("cuarto,inquilino,inicio,estado").eq("estado", "Vigente"), "Cambio de cuarto · estancias"),
  ]);
  if (va.error) return falla(va.error);
  if (ve.error) return falla(ve.error);
  const ocupados = new Set((ve.data || []).map((e) => e.cuarto));
  const e = (ve.data || []).find((x) => x.cuarto === c.cuarto);
  if (!e) return aviso(`${c.cuarto} no tiene un inquilino vigente.`, true);
  const libres = (va.data || []).filter((x) => !ocupados.has(x.cuarto));
  if (!libres.length) return aviso("No hay cuartos libres para hacer el cambio.", true);

  const m = $("#modal");
  m.innerHTML = `<form method="dialog" id="form-cc">
    <h2>Cambiar de cuarto</h2>
    <p class="suave">${esc(e.inquilino)} · ${esc(c.cuarto)} desde ${fechaCorta(e.inicio)} · renta mensual ${c.total != null ? dinero(c.total) : "—"}</p>
    <div class="dos-col">
      <label>Cuarto nuevo <select id="cc-destino" required>
        ${opcionesCuartosAgrupadas(libres, { etiqueta: (x) => esc(x.cuarto) + (x.fin_estancia ? " (salió " + fechaCorta(x.fin_estancia) + ")" : "") })}</select></label>
      <label>Fecha del cambio <input type="date" id="cc-fecha" value="${hoyISO()}" required></label>
    </div>

    <h3 style="margin-top:14px">Cuarto que deja (${esc(c.cuarto)})</h3>
    <label>Monto a cobrar del último mes <input type="number" id="cc-ultimo" min="0" step="1" inputmode="decimal" required placeholder="Obligatorio (puede ser 0)"></label>
    <div class="acciones" style="margin-top:6px">
      ${c.total != null ? `<button class="btn" type="button" id="cc-completa">Renta completa (${dinero(c.total)})</button>` : ""}
      <button class="btn" type="button" id="cc-cero">No cobrar ($0)</button></div>
    <p class="suave" style="margin-top:6px" id="cc-nota-ultimo"></p>

    <h3 style="margin-top:14px">Cuarto nuevo</h3>
    <p class="suave">Renta propia del cuarto nuevo (no se copia la del anterior).</p>
    <div class="dos-col">
      <label>Renta base <input type="number" id="cc-renta" min="1" step="1" inputmode="decimal" required></label>
      <label>Refrigerador <input type="number" id="cc-refri" min="0" step="1" inputmode="decimal" value="0"></label>
      <label>Internet adicional <input type="number" id="cc-inter" min="0" step="1" inputmode="decimal" value="0"></label>
    </div>
    <div class="tarjeta" style="margin-top:10px"><b id="cc-preview">Primer cargo en el cuarto nuevo: —</b>
      <p class="suave" id="cc-preview-nota" style="margin-top:4px"></p></div>
    <label>Monto del primer mes (solo si quieres otro) <input type="number" id="cc-monto" min="0" step="1" inputmode="decimal" placeholder="Opcional: sustituye el calculado"></label>
    <label>Notas <input id="cc-notas" maxlength="300" placeholder="Opcional"></label>
    <p class="suave" style="margin-top:6px">Se conservan depósito, antigüedad e historial de Pronto Pago. En el mes del cambio Cobranza mostrará dos cargos de la misma persona (cuarto anterior y nuevo): es correcto.</p>
    <div class="acciones">
      <button class="btn primario" id="cc-ok" type="submit">Cambiar de cuarto</button>
      <button class="btn" type="button" id="cc-cancel">Cancelar</button></div>
  </form>`;
  if (!m.open) m.showModal();
  $("#cc-cancel").onclick = () => m.close();
  const bc = $("#cc-completa");
  if (bc) bc.onclick = () => { $("#cc-ultimo").value = c.total; };
  $("#cc-cero").onclick = () => { $("#cc-ultimo").value = 0; };

  // Sugerencia de renta: la última vigencia que tuvo el cuarto destino (si la hay). Se puede cambiar.
  const sugerir = () => {
    const d = libres.find((x) => x.cuarto === $("#cc-destino").value) || {};
    $("#cc-renta").value = d.renta_base != null ? d.renta_base : "";
    $("#cc-refri").value = d.refrigerador != null ? d.refrigerador : 0;
    $("#cc-inter").value = d.internet_adicional != null ? d.internet_adicional : 0;
  };
  // Texto informativo: el último mes en el cuarto de origen es el mes de la fecha del cambio (regla de la base).
  const notaUltimo = () => {
    const f = $("#cc-fecha").value;
    $("#cc-nota-ultimo").textContent = f
      ? `Es el cargo de ${mesAnio(f.slice(0, 7) + "-01")} en ${c.cuarto}. Con $0 ese mes no se cobra ahí. Los cargos pendientes posteriores de ${c.cuarto} se eliminan.`
      : "";
  };

  // Vista previa del primer cargo en el cuarto nuevo: la calcula la base con fn_prorrateo_ingreso
  // (p_total = renta + refrigerador + internet del cuarto nuevo). No se calcula en JavaScript.
  const total = () => (Number($("#cc-renta").value) || 0) + (Number($("#cc-refri").value) || 0) + (Number($("#cc-inter").value) || 0);
  let tPrev, nPrev = 0;
  const previa = () => {
    clearTimeout(tPrev);
    tPrev = setTimeout(async () => {
      const f = $("#cc-fecha").value, override = $("#cc-monto").value, t = total();
      const out = $("#cc-preview"), nota = $("#cc-preview-nota");
      if (!f || !(t > 0)) { out.textContent = "Primer cargo en el cuarto nuevo: —"; nota.textContent = "Captura la fecha y la renta del cuarto nuevo."; return; }
      const mesTxt = mesAnio(f.slice(0, 7) + "-01");
      if (override !== "") { out.textContent = `Primer cargo en el cuarto nuevo (${mesTxt}): ${dinero(override)}`; nota.textContent = "Monto capturado a mano."; return; }
      const n = ++nPrev; // descarta respuestas viejas
      const { data, error } = await db.rpc("fn_prorrateo_ingreso", { p_total: t, p_inicio: f });
      if (n !== nPrev) return;
      if (error) { out.textContent = "Primer cargo en el cuarto nuevo: —"; nota.textContent = error.message; return; }
      out.textContent = `Primer cargo en el cuarto nuevo (${mesTxt}): ${dinero(data)}`;
      nota.textContent = Number(data) !== t ? `Prorrateo de los días que quedan del mes, sin recargo (renta mensual ${dinero(t)}).` : "Renta completa del mes.";
    }, 300);
  };
  $("#cc-destino").addEventListener("change", () => { sugerir(); previa(); });
  $("#cc-fecha").addEventListener("input", () => { notaUltimo(); previa(); });
  ["#cc-renta", "#cc-refri", "#cc-inter", "#cc-monto"].forEach((id) => $(id).addEventListener("input", previa));
  sugerir(); notaUltimo(); previa();

  $("#form-cc").onsubmit = async (ev) => {
    ev.preventDefault();
    const ultimo = $("#cc-ultimo").value;
    if (ultimo === "") return aviso("Indica el monto a cobrar del último mes en el cuarto que deja (puede ser 0).", true);
    const args = {
      p_cuarto_origen: c.cuarto,
      p_cuarto_destino: $("#cc-destino").value,
      p_fecha_cambio: $("#cc-fecha").value,
      p_monto_ultimo_mes: Number(ultimo),
      p_renta_base: Number($("#cc-renta").value),
      p_refrigerador: numONull($("#cc-refri").value) ?? 0,
      p_internet_adicional: numONull($("#cc-inter").value) ?? 0,
      p_monto_primer_mes: numONull($("#cc-monto").value),
      p_notas: $("#cc-notas").value.trim() || null,
    };
    const mesTxt = mesAnio(args.p_fecha_cambio.slice(0, 7) + "-01");
    if (!confirm(`¿Cambiar a ${e.inquilino} de ${c.cuarto} a ${args.p_cuarto_destino} el ${fechaCorta(args.p_fecha_cambio)}?\n\n` +
      `${c.cuarto} · ${mesTxt}: ${args.p_monto_ultimo_mes === 0 ? "no se cobra" : "se cobra " + dinero(args.p_monto_ultimo_mes)}.\n` +
      `${$("#cc-preview").textContent}.`)) return;
    const ok = $("#cc-ok");
    ok.disabled = true; // evita doble envío
    const { data: r, error } = await db.rpc("cambiar_cuarto", args);
    ok.disabled = false;
    if (error) return falla(error);
    // Resultado. Si el último mes del cuarto anterior ya estaba pagado, la base no lo toca y NO genera
    // saldo a favor: el ajuste es manual (p. ej. bajar el primer cargo del cuarto nuevo).
    m.innerHTML = `<h2>Cambio registrado</h2>
      <p class="suave">${esc(e.inquilino)}: ${esc(c.cuarto)} → ${esc(args.p_cuarto_destino)}</p>
      <div class="tarjeta" style="margin-top:10px">
        <div class="fila"><span class="suave">Último mes cobrado en ${esc(c.cuarto)}</span><b>${r.ultimo_mes_cobrado_origen ? mesAnio(r.ultimo_mes_cobrado_origen) : "—"}</b></div>
        <div class="fila"><span class="suave">Cargos pendientes eliminados</span><b>${esc(r.cargos_eliminados ?? 0)}</b></div>
        <div class="fila"><span class="suave">Primer cargo en ${esc(args.p_cuarto_destino)}</span><b>${r.primer_mes ? mesAnio(r.primer_mes) + " · " : ""}${dinero(r.monto_primer_cargo)}</b></div></div>
      ${r.ultimo_mes_ya_pagado ? `<p style="margin-top:10px"><span class="etq aviso">Aviso</span> El cargo de ${esc(c.cuarto)} de ese mes <b>ya estaba pagado completo</b> y no se modificó. No hay saldos a favor: si corresponde, ajusta a mano (por ejemplo, bajando el primer cargo del cuarto nuevo).</p>` : ""}
      <div class="acciones"><button class="btn primario" id="cc-fin" type="button">Listo</button></div>`;
    $("#cc-fin").onclick = () => m.close();
    irA(tabRegreso);
  };
}

// Cambio de renta (solo propietario). p_desde = primer mes con la nueva renta. Refrigerador/internet vacíos
// conservan el valor actual (se envían como null).
function modalRenta(c, e) {
  const m = $("#modal");
  m.innerHTML = `<form method="dialog" id="form-renta">
    <h2>Cambiar renta de ${esc(c.cuarto)}</h2>
    <p class="suave">${esc(e?.inquilino || c.inquilino || "")} · actual: renta ${dinero(c.renta_base)} + refrigerador ${dinero(c.refrigerador)} + internet ${dinero(c.internet_adicional)} = <b>${dinero(c.total)}</b></p>
    <label>Desde el mes <input type="month" id="re-desde" value="${aMes(mesMas(primerDiaMesISO(), 1))}" required></label>
    <div class="dos-col">
      <label>Renta base nueva <input type="number" id="re-renta" min="1" step="1" inputmode="decimal" value="${esc(c.renta_base ?? "")}" required></label>
      <label>Refrigerador <input type="number" id="re-refri" min="0" step="1" inputmode="decimal" placeholder="Igual (${esc(c.refrigerador ?? 0)})"></label>
      <label>Internet adicional <input type="number" id="re-inter" min="0" step="1" inputmode="decimal" placeholder="Igual (${esc(c.internet_adicional ?? 0)})"></label>
    </div>
    <label>Motivo <input id="re-motivo" maxlength="200" placeholder="Cambio de renta"></label>
    <p class="suave" style="margin-top:6px">Los cargos pendientes desde ese mes se actualizan (salvo los ajustados). No se permite si ya hay pagos registrados desde ese mes.</p>
    <div class="acciones">
      <button class="btn primario" id="re-ok" type="submit">Cambiar renta</button>
      <button class="btn" type="button" id="re-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  $("#re-cancel").onclick = () => m.close();
  $("#form-renta").onsubmit = async (ev) => {
    ev.preventDefault();
    const desde = deMes($("#re-desde").value);
    const args = {
      p_cuarto: c.cuarto, p_desde: desde, p_renta_base: Number($("#re-renta").value),
      p_refrigerador: numONull($("#re-refri").value), p_internet_adicional: numONull($("#re-inter").value),
      p_motivo: $("#re-motivo").value.trim() || "Cambio de renta",
    };
    if (!confirm(`¿Cambiar la renta base de ${c.cuarto} a ${dinero(args.p_renta_base)} desde ${mesAnio(desde)}?`)) return;
    const ok = $("#re-ok");
    ok.disabled = true;
    const { data: r, error } = await db.rpc("cambiar_renta", args);
    ok.disabled = false;
    if (error) return falla(error);
    m.close();
    aviso(`Nueva renta de ${c.cuarto}: ${dinero(r.total_nuevo)} desde ${mesAnio(desde)} · ${r.cargos_actualizados} ${plural(r.cargos_actualizados, "cargo actualizado", "cargos actualizados")}`);
    irA("inquilinos");
  };
}

// Editar teléfono (tabla inquilinos), notas y depósito (tabla estancias). Solo se envía lo que cambió.
// La base valida el teléfono a 10 dígitos (acepta 52, espacios y guiones) y lo guarda normalizado.
function modalEditarEstancia(e) {
  const m = $("#modal");
  m.innerHTML = `<form method="dialog" id="form-est">
    <h2>${esc(e.cuarto)} · ${esc(e.inquilino)}</h2>
    <p class="suave">${fechaCorta(e.inicio)} – ${e.fin ? fechaCorta(e.fin) : "hoy"} · ${esc(e.estado)}</p>
    <label>Teléfono (10 dígitos) <input id="ed-tel" type="tel" inputmode="tel" maxlength="20" value="${esc(e.telefono || "")}"></label>
    <label>Depósito <input id="ed-dep" type="number" min="0" step="1" inputmode="decimal" value="${e.deposito != null ? esc(e.deposito) : ""}" placeholder="No registrado"></label>
    <label>Notas <input id="ed-notas" maxlength="300" value="${esc(e.notas || "")}"></label>
    <div class="acciones">
      <button class="btn primario" id="ed-ok" type="submit">Guardar</button>
      <button class="btn" type="button" id="ed-cancel">Cancelar</button></div>
  </form>`;
  m.showModal();
  $("#ed-cancel").onclick = () => m.close();
  $("#form-est").onsubmit = async (ev) => {
    ev.preventDefault();
    const tel = $("#ed-tel").value.trim() || null;
    const dep = numONull($("#ed-dep").value);
    const notas = $("#ed-notas").value.trim() || null;
    const cambiosInq = tel !== (e.telefono || null) ? { telefono: tel } : null;
    const cambiosEst = {};
    if (dep !== (e.deposito != null ? Number(e.deposito) : null)) cambiosEst.deposito = dep;
    if (notas !== (e.notas || null)) cambiosEst.notas = notas;
    if (!cambiosInq && !Object.keys(cambiosEst).length) { m.close(); return; }
    const ok = $("#ed-ok");
    ok.disabled = true;
    try {
      if (cambiosInq) {
        const { data, error } = await db.from("inquilinos").update(cambiosInq).eq("id", e.inquilino_id).select("id");
        if (error) return falla(error);
        if (!data || !data.length) return aviso("La base no guardó el teléfono (revisa tus permisos).", true);
      }
      if (Object.keys(cambiosEst).length) {
        const { data, error } = await db.from("estancias").update(cambiosEst).eq("id", e.estancia_id).select("id");
        if (error) return falla(error);
        if (!data || !data.length) return aviso("La base no guardó los datos de la estancia (revisa tus permisos).", true);
      }
      m.close();
      aviso("Datos actualizados");
      irA("inquilinos");
    } finally {
      ok.disabled = false;
    }
  };
}

// ---------- 7g. Gráficas y métricas ----------
// Fuentes (la lógica ya viene calculada por la base; aquí solo se dibuja):
//  · v_metricas_mensuales: ocupación, renta facturada/cobrada, recargos, % cobranza, vencido y (solo propietario)
//    gastos operativos, inversiones, retenciones_deposito y
//    utilidad_operativa = renta cobrada + recargos + retenciones de depósito − gastos operativos.
//  · v_consumo_medidor (categoria = 'Luz'): monto y costo por kWh de cada medidor. Solo propietario.
//  · v_gasto_por_categoria: monto por mes y categoría. Solo propietario.
// Se muestran los últimos 12 meses. El administrador solo ve Ocupación y Cobranza (las otras tres se ocultan).
// Dibujo: SVG propio, sin librerías. Cada CONCEPTO tiene siempre el mismo color (COLORES_GRAFICAS, variables
// --g-* de styles.css, validadas en claro y oscuro). Además del color: leyenda, marcadores distintos por
// medidor y la tabla de cada gráfica ("Ver tabla").
// El mes en curso se dibuja más claro (columnas) o punteado (líneas) con la etiqueta "en curso": aún no termina.
// Al tocar un mes, su detalle aparece fijo arriba de la gráfica (no tapa las marcas); se cierra al tocar fuera.
// Las gráficas se dibujan al ancho real de la pantalla (para que el texto no se encoja en el celular).

// Paleta única por concepto (ver styles.css). Luz/Agua/Internet tienen color propio en Gasto por categoría;
// los medidores de luz NO usan esta paleta: tienen su propio objeto COLORES_MEDIDORES (abajo) y un marcador cada uno.
const COLORES_GRAFICAS = {
  cobrado: "var(--g-cobrado)",          // Renta cobrada / ingresos: verde
  facturada: "var(--g-facturada)",      // Renta facturada: gris azulado
  gastos: "var(--g-gastos)",            // Gastos operativos: rojo
  utilidad: "var(--g-utilidad)",        // Utilidad operativa (línea): azul
  recargos: "var(--g-recargos)",        // Recargos: ámbar
  retenciones: "var(--g-retenciones)",  // Retenciones de depósito: morado
  vencido: "var(--g-vencido)",          // Vencido: rojo intenso
  ocupacion: "var(--g-ocupacion)",      // Ocupación: azul
  categorias: { Luz: "var(--g-luz)", Agua: "var(--g-agua)", Internet: "var(--g-internet)" },
  otrasCategorias: ["var(--g-cat1)", "var(--g-cat2)", "var(--g-cat3)"],
  otras: "var(--g-otras)",
  medidores: ["var(--g-med1)", "var(--g-med2)", "var(--g-med3)", "var(--g-med4)"],
};
// Marcador de cada medidor (en la línea, en la leyenda y en el detalle): círculo, cuadro, rombo y triángulo.

// Colores de los medidores de luz (solo las dos gráficas de Luz). Cada medidor conocido tiene su color fijo,
// en tema claro y en tema oscuro (versión más clara). Un medidor nuevo toma el siguiente color libre de
// "respaldo", sin repetir ninguno ya usado. El color sigue al medidor, no a su posición en la lista.
const COLORES_MEDIDORES = {
  conocidos: {
    "645": { claro: "#0072B2", oscuro: "#56B4E9" },
    "646": { claro: "#009E73", oscuro: "#2FC4A0" },
    "688": { claro: "#CC79A7", oscuro: "#E7A3C9" },
    "689": { claro: "#E69F00", oscuro: "#F5B83D" },
  },
  respaldo: [
    { claro: "#D55E00", oscuro: "#F08A4B" },
    { claro: "#56B4E9", oscuro: "#A9C8F5" }, // en oscuro no repite el #56B4E9 del 645
    { claro: "#F0E442", oscuro: "#F0E442" },
    { claro: "#999999", oscuro: "#B0B0B0" },
  ],
};
const temaOscuro = () => window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;

// Asigna a cada medidor su par de colores {claro, oscuro}: los conocidos el suyo; los nuevos, en orden,
// el primer color de respaldo que no esté ya en uso.
function coloresMedidores(medidores) {
  const usados = new Set(medidores.map((m) => COLORES_MEDIDORES.conocidos[m]?.claro).filter(Boolean));
  const libres = COLORES_MEDIDORES.respaldo.filter((p) => !usados.has(p.claro));
  const asignado = {};
  let k = 0;
  medidores.forEach((m) => {
    asignado[m] = COLORES_MEDIDORES.conocidos[m] || libres[k++] || COLORES_MEDIDORES.respaldo[(k++) % COLORES_MEDIDORES.respaldo.length];
  });
  return asignado;
}

const pesosCorto = (n) => {
  const v = Number(n) || 0, a = Math.abs(v), s = v < 0 ? "−" : "";
  return a >= 1000 ? `${s}$${(a / 1000).toLocaleString("es-MX", { maximumFractionDigits: a >= 10000 ? 0 : 1 })}K` : `${s}$${Math.round(a)}`;
};
const pctTxt = (x) => (x == null ? "—" : Math.round(Number(x) * 100) + "%");
const mesCorto = (iso) => MESES[+String(iso).slice(5, 7) - 1];

// Escala del eje Y con pasos "redondos" (1, 2, 2.5, 5 × 10ⁿ; solo enteros si se pide).
function escalaY(min, max, enteros = false, n = 4) {
  if (max <= min) max = min + 1;
  const crudo = (max - min) / n;
  const mag = Math.pow(10, Math.floor(Math.log10(crudo)));
  const pasos = (enteros ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10]).map((k) => Math.max(enteros ? 1 : 0, k * mag));
  const paso = pasos.find((p) => p >= crudo) || pasos[pasos.length - 1];
  const lo = Math.floor(min / paso) * paso, hi = Math.ceil(max / paso) * paso;
  const ticks = [];
  for (let v = lo; v <= hi + paso / 2; v += paso) ticks.push(Math.round(v * 1e6) / 1e6);
  return { lo, hi: hi > lo ? hi : lo + paso, ticks };
}

// Barra con la punta redondeada (4px) y la base recta, como pide la guía de marcas.
function barraRedondeada(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

// Marcador SVG centrado en (x, y) con "radio" r. Los colores son de la paleta (no vienen de la base).
function marcadorSVG(forma, x, y, r, relleno, borde, grosor) {
  const st = `fill="${relleno}" stroke="${borde}" stroke-width="${grosor}"`;
  if (forma === "cuadro") return `<rect x="${x - r * 0.9}" y="${y - r * 0.9}" width="${r * 1.8}" height="${r * 1.8}" ${st}/>`;
  if (forma === "rombo") return `<path d="M${x},${y - r * 1.25}L${x + r * 1.25},${y}L${x},${y + r * 1.25}L${x - r * 1.25},${y}Z" ${st}/>`;
  if (forma === "triangulo") return `<path d="M${x},${y - r * 1.25}L${x + r * 1.15},${y + r * 0.85}L${x - r * 1.15},${y + r * 0.85}Z" ${st}/>`;
  return `<circle cx="${x}" cy="${y}" r="${r}" ${st}/>`;
}
// Muestra de color para leyenda y detalle: línea con su marcador, o cuadrito para columnas.
function muestraSerie(s) {
  if (s.tipo === "linea") {
    // Medidores de luz: marcador un poco más grande con borde de 1.5 px del color de la tarjeta.
    const r = s.par ? 4.5 : 3.5, borde = s.par ? 1.5 : 1, alto = s.par ? 14 : 12, ancho = s.par ? 20 : 18;
    return `<svg width="${ancho}" height="${alto}" aria-hidden="true"><line x1="0" x2="${ancho}" y1="${alto / 2}" y2="${alto / 2}" stroke="${s.color}" stroke-width="2"/>` +
      (s.marcador ? marcadorSVG(s.marcador, ancho / 2, alto / 2, r, s.color, "var(--card)", borde) : "") + "</svg>";
  }
  return `<svg width="12" height="12" aria-hidden="true"><rect width="10" height="10" y="1" rx="2" fill="${s.color}"/></svg>`;
}

// Tarjeta de una gráfica: título, subtítulo, cifra destacada, leyenda, lienzo (se dibuja después) y tabla.
function tarjetaGrafica(g, k) {
  // En las gráficas de medidores cada elemento de la leyenda es un botón (≥ 44 px) que resalta ese medidor.
  const itemLeyenda = (s) => g.resaltable
    ? `<button type="button" class="leyenda-btn" data-k="${k}" data-serie="${esc(s.key)}" aria-pressed="${g.resaltado === s.key}">${muestraSerie(s)}${esc(s.nombre)}</button>`
    : `<span>${muestraSerie(s)}${esc(s.nombre)}</span>`;
  const leyenda = g.series.length >= 2
    ? `<div class="viz-leyenda${g.resaltable ? " resaltable" : ""}">${g.series.map(itemLeyenda).join("")}</div>` : "";
  const extras = g.extra ? g.extra(0).map(([e]) => e) : [];
  const tabla = `<details><summary>Ver tabla</summary><div class="tabla-scroll"><table>
    <thead><tr><th>Mes</th>${g.series.map((s) => `<th class="num">${esc(s.nombre)}</th>`).join("")}${extras.map((e) => `<th class="num">${esc(e)}</th>`).join("")}</tr></thead>
    <tbody>${g.meses.map((mes, i) => `<tr><td>${mesAnio(mes)}${i === g.iCurso ? " (en curso)" : ""}</td>
      ${g.series.map((s) => { const v = g.valor(i, s.key); return `<td class="num">${v == null ? "—" : esc(g.fmtValor(Number(v), i, s.key))}</td>`; }).join("")}
      ${g.extra ? g.extra(i).map(([, t]) => `<td class="num">${t == null ? "—" : esc(t)}</td>`).join("") : ""}</tr>`).join("")}</tbody></table></div></details>`;
  return `<article class="tarjeta viz-card"><h3>${esc(g.titulo)}</h3>
    ${g.subtitulo ? `<p class="suave">${esc(g.subtitulo)}</p>` : ""}${g.destacado || ""}${leyenda}
    ${g.vacio ? `<p class="vacio">${esc(g.vacio)}</p>` : `<div class="viz" data-viz="${k}"></div>${tabla}`}</article>`;
}

// Dibuja una gráfica de columnas (agrupadas y/o apiladas) y líneas en un solo eje Y.
// g = { meses, series:[{key, nombre, color, tipo:'barra'|'linea', grupo, marcador?}], valor(i,key), fmtEje, fmtValor,
//       extra?(i) → [[etiqueta, texto|null]], etiqueta? (key de la serie cuyo último valor se rotula), yMax?, enteros?,
//       sinCero?, totalPila? (rotula el total encima de cada pila), iCurso (índice del mes en curso o -1) }
function dibujarGrafica(g, caja) {
  const W = Math.max(260, Math.floor(caja.clientWidth || 320));
  const iC = g.iCurso ?? -1;
  // Las gráficas de medidores dejan espacio a la derecha para la etiqueta corta de cada línea.
  const H = 230, m = { l: 46, r: g.resaltable ? 36 : 12, t: g.totalPila ? 22 : 16, b: iC >= 0 ? 34 : 24 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b, n = g.meses.length;
  const barras = g.series.filter((s) => s.tipo === "barra");
  const lineas = g.series.filter((s) => s.tipo === "linea");
  const grupos = [...new Set(barras.map((s) => s.grupo))];
  const num = (i, key) => { const v = g.valor(i, key); return v == null ? null : Number(v); };
  const pila = (i, gr) => barras.filter((s) => s.grupo === gr).reduce((a, s) => a + Math.max(0, num(i, s.key) || 0), 0);

  // Rango del eje: incluye el 0 (columnas y montos). Con g.sinCero (tarifas como $/kWh) se ajusta a los datos
  // para que las diferencias se vean; solo aplica a gráficas de líneas.
  let vmin = g.sinCero ? Infinity : 0, vmax = g.sinCero ? -Infinity : (g.yMax ?? 0);
  for (let i = 0; i < n; i++) {
    grupos.forEach((gr) => { vmax = Math.max(vmax, pila(i, gr)); });
    lineas.forEach((s) => { const v = num(i, s.key); if (v != null) { vmax = Math.max(vmax, v); vmin = Math.min(vmin, v); } });
  }
  if (!isFinite(vmin) || !isFinite(vmax)) { vmin = 0; vmax = 1; }
  if (g.sinCero) { const holgura = (vmax - vmin) * 0.15 || Math.abs(vmax) * 0.1 || 0.1; vmin -= holgura; vmax += holgura; }
  const sc = escalaY(vmin, vmax, !!g.enteros);
  // Punto más alto de las marcas de un mes (para colocar rótulos sin encimarlos).
  const cima = (i) => Math.max(0, ...grupos.map((gr) => pila(i, gr)), ...lineas.map((s) => num(i, s.key) ?? -Infinity));
  const y = (v) => m.t + ph * (1 - (v - sc.lo) / (sc.hi - sc.lo));
  const band = pw / n;
  const cx = (i) => m.l + band * i + band / 2;
  let svg = "";

  // Rejilla y eje Y (líneas finas y discretas; el 0 es la base).
  sc.ticks.forEach((t) => {
    svg += `<line class="${t === 0 ? "base" : "grid"}" x1="${m.l}" x2="${W - m.r}" y1="${y(t)}" y2="${y(t)}"/>` +
      `<text x="${m.l - 6}" y="${y(t) + 4}" text-anchor="end">${esc(g.fmtEje(t))}</text>`;
  });
  // Meses en el eje X (uno sí y uno no si no caben; el mes en curso siempre, con su etiqueta "en curso").
  const yMes = H - m.b + 16;
  g.meses.forEach((mes, i) => {
    if (band >= 24 || (n - 1 - i) % 2 === 0 || i === iC) svg += `<text x="${cx(i)}" y="${yMes}" text-anchor="middle">${mesCorto(mes)}</text>`;
  });
  if (iC >= 0) svg += `<text class="en-curso" x="${Math.min(cx(iC), W - m.r - 18)}" y="${yMes + 11}" text-anchor="middle">en curso</text>`;

  // Columnas: ≤ 24px, separación de 2px entre grupos y entre segmentos apilados, punta redondeada.
  // Mes en curso: relleno más claro con contorno del mismo color (aún no termina; no es una caída).
  const ng = grupos.length;
  if (ng) {
    const bw = Math.max(3, Math.min(24, (band * 0.72 - 2 * (ng - 1)) / ng));
    const gw = bw * ng + 2 * (ng - 1);
    for (let i = 0; i < n; i++) grupos.forEach((gr, j) => {
      const x = m.l + band * i + (band - gw) / 2 + j * (bw + 2);
      const segs = barras.filter((s) => s.grupo === gr).map((s) => ({ s, v: Math.max(0, num(i, s.key) || 0) })).filter((o) => o.v > 0);
      let base = 0;
      segs.forEach((o, k) => {
        const y1 = y(base + o.v), y0 = y(base) - (k > 0 ? 2 : 0), h = y0 - y1;
        const extra = i === iC ? ` fill-opacity="0.4" stroke="${o.s.color}" stroke-width="1"` : "";
        if (h > 0.5) svg += k === segs.length - 1
          ? `<path d="${barraRedondeada(x, y1, bw, h, 4)}" fill="${o.s.color}"${extra}/>`
          : `<rect x="${x}" y="${y1}" width="${bw}" height="${h}" fill="${o.s.color}"${extra}/>`;
        base += o.v;
      });
      // Total encima de la pila (Gasto por categoría).
      if (g.totalPila && base > 0 && (band >= 30 || (n - 1 - i) % 2 === 0)) {
        svg += `<text class="total" x="${x + bw / 2}" y="${Math.max(10, y(base) - 4)}" text-anchor="middle">${esc(pesosCorto(base))}</text>`;
      }
    });
  }
  // Líneas de 2px; el tramo hacia el mes en curso va punteado. Marcadores de 8px (forma según la serie) con
  // anillo del color de la tarjeta; el del mes en curso va hueco.
  // Gráficas de medidores (g.resaltable): halo del color de la tarjeta bajo cada línea (se ve el cruce donde
  // dos valores coinciden), marcador más grande con borde de 1.5 px, etiqueta con el código al final de la línea
  // y, si hay un medidor resaltado, los demás al 25 % y el resaltado dibujado encima.
  const med = !!g.resaltable;
  const rMarca = med ? 5 : 4, bordeMarca = med ? 1.5 : 2;
  const capas = {}; // svg de cada serie (se ordena al final para poner encima la resaltada)
  const etiquetas = [];
  lineas.forEach((s) => {
    let d = "", pluma = false, ultimoCerrado = null, out = "";
    for (let i = 0; i < n; i++) {
      const v = num(i, s.key);
      if (i === iC) continue;
      if (v == null) { pluma = false; continue; }
      d += `${pluma ? "L" : "M"}${cx(i)},${y(v)}`;
      pluma = true;
      if (i === iC - 1) ultimoCerrado = v;
    }
    const vC = iC >= 0 ? num(iC, s.key) : null;
    const dC = vC != null && ultimoCerrado != null ? `M${cx(iC - 1)},${y(ultimoCerrado)}L${cx(iC)},${y(vC)}` : "";
    if (med) {
      const halo = (dd) => `<path d="${dd}" fill="none" stroke="var(--card)" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;
      if (d) out += halo(d);
      if (dC) out += halo(dC);
    }
    if (d) out += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    if (dC) out += `<path d="${dC}" fill="none" stroke="${s.color}" stroke-width="2" stroke-dasharray="4 3" stroke-linecap="round"/>`;
    let ultimo = -1;
    for (let i = 0; i < n; i++) {
      const v = num(i, s.key);
      if (v == null) continue;
      ultimo = i;
      out += i === iC
        ? marcadorSVG(s.marcador || "circulo", cx(i), y(v), rMarca, "var(--card)", s.color, 2)
        : marcadorSVG(s.marcador || "circulo", cx(i), y(v), rMarca, s.color, "var(--card)", bordeMarca);
    }
    capas[s.key] = out;
    if (med && ultimo >= 0) etiquetas.push({ key: s.key, texto: s.corto || s.nombre, x: cx(ultimo) + rMarca + 4, y: y(num(ultimo, s.key)) });
  });
  if (med) {
    // Etiquetas: ordenadas de arriba abajo; si dos quedan a menos de 12 px se separan verticalmente,
    // y si la última se sale por abajo se suben todas lo necesario.
    etiquetas.sort((a, b) => a.y - b.y);
    for (let k = 1; k < etiquetas.length; k++) etiquetas[k].y = Math.max(etiquetas[k].y, etiquetas[k - 1].y + 12);
    const tope = m.t + ph;
    if (etiquetas.length && etiquetas[etiquetas.length - 1].y > tope) {
      const sube = etiquetas[etiquetas.length - 1].y - tope;
      etiquetas.forEach((e) => { e.y -= sube; });
    }
    etiquetas.forEach((e) => {
      capas[e.key] += `<text class="etq-serie" x="${e.x}" y="${e.y + 4}">${esc(e.texto)}</text>`;
    });
  }
  // Orden de dibujo: las demás primero (al 25 % si hay resalte) y la resaltada al final, encima de todas.
  const hayResalte = med && g.resaltado != null && capas[g.resaltado] != null;
  lineas.forEach((s) => {
    if (hayResalte && s.key === g.resaltado) return;
    svg += hayResalte ? `<g opacity="0.25">${capas[s.key]}</g>` : capas[s.key];
  });
  if (hayResalte) svg += capas[g.resaltado];
  // Rótulo directo selectivo: solo el último valor de la serie principal.
  if (g.etiqueta) {
    const s = g.series.find((x) => x.key === g.etiqueta);
    let i = n - 1;
    while (s && i >= 0 && num(i, s.key) == null) i--;
    if (s && i >= 0) {
      // Encima de lo más alto de ese mes y del anterior (el texto se extiende hacia la izquierda), alineado al borde.
      const v = num(i, s.key), arriba = Math.max(cima(i), i > 0 ? cima(i - 1) : 0);
      const texto = (g.fmtEtiqueta || g.fmtValor)(v, i, s.key);
      svg += `<text x="${Math.min(cx(i) + band / 2, W - m.r)}" y="${Math.max(11, y(Math.min(arriba, sc.hi)) - 6)}" text-anchor="end" style="fill:var(--txt);font-weight:600">${esc(texto)}</text>`;
    }
  }
  // Retícula vertical y zonas de toque (todo el ancho del mes; más grandes que la marca).
  // Un mes sin ningún dato no tiene zona de toque (no hay nada que mostrar).
  const conDato = (i) => g.series.some((s) => num(i, s.key) != null);
  svg += `<line class="cruz" x1="0" x2="0" y1="${m.t}" y2="${m.t + ph}" visibility="hidden"/>`;
  for (let i = 0; i < n; i++) {
    if (!conDato(i)) continue;
    const resumen = `${mesAnio(g.meses[i])}${i === iC ? " (en curso)" : ""}: ` + g.series.filter((s) => num(i, s.key) != null)
      .map((s) => `${s.nombre} ${g.fmtValor(num(i, s.key), i, s.key)}`).join(", ");
    svg += `<rect class="hit" data-i="${i}" x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ph + m.b}" tabindex="0" role="button" aria-label="${esc(resumen)}"/>`;
  }
  caja.innerHTML = `<div class="viz-tip" hidden></div><svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-label="${esc(g.titulo)}">${svg}</svg>`;

  // Detalle del mes: fijo arriba de la gráfica. Solo series con dato. Texto con textContent (datos de la base).
  const tip = caja.querySelector(".viz-tip"), cruz = caja.querySelector(".cruz");
  const marcarCruz = (i) => {
    cruz.setAttribute("x1", cx(i)); cruz.setAttribute("x2", cx(i)); cruz.setAttribute("visibility", "visible");
  };
  const mostrar = (i) => {
    cerrarDetalles(caja); // el detalle abierto en otra gráfica se cierra
    tip.replaceChildren();
    const t = document.createElement("div");
    t.className = "t";
    t.textContent = mesAnio(g.meses[i]) + (i === iC ? " · en curso" : "");
    tip.append(t);
    const fila = (muestra, valor, nombre) => {
      const r = document.createElement("div"); r.className = "r";
      if (muestra) r.insertAdjacentHTML("beforeend", muestra); // SVG de la paleta, sin datos
      const b = document.createElement("b"); b.textContent = valor;
      const sp = document.createElement("span"); sp.textContent = nombre;
      r.append(b, sp);
      tip.append(r);
    };
    g.series.forEach((s) => { const v = num(i, s.key); if (v != null) fila(muestraSerie(s), g.fmtValor(v, i, s.key), s.nombre); });
    if (g.extra) g.extra(i).forEach(([e, txt]) => { if (txt != null) fila("", txt, e); });
    tip.hidden = false;
    caja.dataset.abierto = i;
    marcarCruz(i);
  };
  caja.cerrar = () => { tip.hidden = true; delete caja.dataset.abierto; cruz.setAttribute("visibility", "hidden"); };
  caja.querySelectorAll(".hit").forEach((h) => {
    const i = +h.dataset.i;
    // Con mouse, pasar por encima solo mueve la retícula; tocar/clic (o Enter con teclado) abre el detalle.
    h.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") marcarCruz(i); });
    h.addEventListener("click", () => mostrar(i));
    h.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); mostrar(i); } });
  });
  caja.addEventListener("pointerleave", () => {
    if (caja.dataset.abierto != null) marcarCruz(+caja.dataset.abierto); else cruz.setAttribute("visibility", "hidden");
  });
}

// Cierra los detalles abiertos de todas las gráficas (menos la indicada).
function cerrarDetalles(excepto) {
  document.querySelectorAll(".viz").forEach((c) => { if (c !== excepto && c.cerrar) c.cerrar(); });
}
// Tocar fuera de las zonas de un mes cierra el detalle.
document.addEventListener("pointerdown", (e) => {
  if (!e.target.closest || !e.target.closest(".viz .hit, .viz .viz-tip")) cerrarDetalles(null);
  // Tocar fuera de la leyenda y del área de la gráfica quita el resalte de medidor.
  if (estado.tab === "graficas" && (!e.target.closest || !e.target.closest(".leyenda-btn, .viz"))) quitarResaltes();
});

// Resalte de un medidor (gráficas de Luz): actualiza la leyenda y vuelve a dibujar solo esa gráfica.
function resaltarSerie(k, key) {
  const g = (estado.graficas || [])[k];
  if (!g || !g.resaltable) return;
  g.resaltado = g.resaltado === key ? null : key; // tocarlo otra vez lo quita
  document.querySelectorAll(`.leyenda-btn[data-k="${k}"]`).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.serie === g.resaltado)));
  const c = document.querySelector(`[data-viz="${k}"]`);
  if (c) dibujarGrafica(g, c);
}
function quitarResaltes() {
  (estado.graficas || []).forEach((g, k) => { if (g.resaltable && g.resaltado != null) resaltarSerie(k, g.resaltado); });
}

function dibujarGraficas() {
  estado.graficas.forEach((g, k) => { const c = document.querySelector(`[data-viz="${k}"]`); if (c) dibujarGrafica(g, c); });
}
// Pinta las tarjetas (con su leyenda) y dibuja las gráficas con los datos ya leídos (no vuelve a consultar).
function pintarGraficas() {
  const gs = estado.graficas, meses = gs[0].meses;
  const rango = `${mesAnio(meses[0])} – ${mesAnio(meses[meses.length - 1])}`;
  $("#contenido").innerHTML = `${estado.graficasCab || ""}<p class="suave">${meses.length < 12 ? `${meses.length} ${plural(meses.length, "mes", "meses")} con datos` : "Últimos 12 meses"}: ${rango}. Toca un mes para ver su detalle.</p>
    ${gs.map(tarjetaGrafica).join("")}`;
  activarFiltroEd("graficas");
  $("#contenido").querySelectorAll(".leyenda-btn").forEach((b) => b.addEventListener("click", () => resaltarSerie(+b.dataset.k, b.dataset.serie)));
  dibujarGraficas();
}
// Al cambiar el tema del sistema, los medidores toman su color de ese tema (los demás usan variables CSS).
if (window.matchMedia) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const alCambiar = () => { if (estado.tab === "graficas" && estado.graficas?.length) pintarGraficas(); };
  if (mq.addEventListener) mq.addEventListener("change", alCambiar); else if (mq.addListener) mq.addListener(alCambiar);
}
// Al girar el celular o cambiar el tamaño de la ventana se vuelven a dibujar al nuevo ancho.
window.addEventListener("resize", () => {
  clearTimeout(dibujarGraficas._t);
  dibujarGraficas._t = setTimeout(() => { if (estado.tab === "graficas") dibujarGraficas(); }, 200);
});

// Filtro por edificio y piso (4.5):
//  · Sin filtro: exactamente lo de antes (v_metricas_mensuales, luz por medidor y gasto por categoría).
//  · Con filtro: v_metricas_mensuales_ed con las filas del edificio/piso elegido, SUMADAS por mes con
//    sumarResumenEd (ocupación % = ocupados / totales y cobranza % = cobrada / facturada de las sumas). No se
//    muestran utilidad ni gastos generales (no se reparten por edificio): solo ingresos (propietario), ocupación,
//    cobranza y la luz del edificio (v_gastos_mensual_ed, categoría Luz, solo propietario). La luz solo se separa
//    por edificio: con un piso elegido no se muestra.
async function vistaGraficas() {
  const esProp = estado.rol === "propietario";
  const actual = primerDiaMesISO(), desde = mesMas(actual, -11);
  const catEd = await catalogoEdificios();
  const conFiltro = hayFiltroEd();
  const verLuzEd = conFiltro && esProp && estado.filtroEd.piso === "";
  // Nota con filtro: qué se ve. Al administrador (que nunca ve utilidad ni gastos) solo se le dice qué gráficas son.
  const vistas = [esProp && "ingresos", "ocupación", "cobranza", verLuzEd && "luz"].filter(Boolean);
  const listaVistas = vistas.slice(0, -1).join(", ") + " y " + vistas.at(-1);
  estado.graficasCab = filtroEdHTML(catEd) + (conFiltro
    ? `<p class="suave nota-ed">Con filtro se muestran ${listaVistas} del edificio o piso elegido.${esProp
      ? ` No se muestran utilidad ni gastos generales.${!verLuzEd ? " La luz solo se separa por edificio: con un piso elegido no se muestra." : ""} ${NOTA_GASTOS_GENERALES}` : ""}</p>`
    : "");
  const consultas = [conFiltro
    ? conLimite(aplicarFiltroEd(db.from("v_metricas_mensuales_ed").select("*").gte("mes", desde).lte("mes", actual)).order("mes"), "Gráficas · métricas por edificio")
    : conLimite(db.from("v_metricas_mensuales").select("*").gte("mes", desde).lte("mes", actual).order("mes"), "Gráficas · métricas")];
  if (esProp && !conFiltro) consultas.push(
    conLimite(db.from("v_consumo_medidor").select("mes,medidor,monto,consumo,costo_unitario").eq("categoria", "Luz").gte("mes", desde).lte("mes", actual), "Gráficas · luz"),
    conLimite(db.from("v_gasto_por_categoria").select("mes,categoria,tipo,monto").gte("mes", desde).lte("mes", actual), "Gráficas · gasto por categoría"),
  );
  if (verLuzEd) consultas.push(
    conLimite(db.from("v_gastos_mensual_ed").select("mes,monto_mensual").eq("categoria", "Luz").eq("edificio", estado.filtroEd.edificio).gte("mes", desde).lte("mes", actual), "Gráficas · luz del edificio"),
  );
  const res = await Promise.all(consultas);
  res.forEach((r) => { if (r.error) throw r.error; });
  let met = res[0].data || [];
  if (conFiltro) {
    // Una fila por mes: suma de los edificios/pisos elegidos (los % se recalculan con las sumas).
    const porMes = {};
    met.forEach((x) => { (porMes[x.mes] = porMes[x.mes] || []).push(x); });
    met = Object.keys(porMes).sort().map((mes) => ({ mes, ...sumarResumenEd(porMes[mes]) }));
  }
  if (!met.length) { $("#contenido").innerHTML = `${estado.graficasCab}<p class="vacio">Aún no hay meses con datos.</p>`; activarFiltroEd("graficas"); return; }
  const meses = met.map((x) => x.mes);
  const iCurso = meses.indexOf(actual); // el mes actual aún no termina
  const C = COLORES_GRAFICAS;
  const gs = [];

  // 1 (con filtro). Ingresos del edificio/piso: renta y recargos cobrados, sin gastos ni utilidad (solo propietario).
  if (esProp && conFiltro) gs.push({
    titulo: "Ingresos", subtitulo: "Renta y recargos cobrados del edificio o piso elegido. Sin gastos ni utilidad.",
    meses, valor: (i, k) => met[i][k], fmtEje: pesosCorto, fmtValor: (v) => dinero(v),
    series: [
      { key: "renta_cobrada", nombre: "Renta cobrada", color: C.cobrado, tipo: "barra", grupo: "ingresos" },
      { key: "recargos_cobrados", nombre: "Recargos cobrados", color: C.recargos, tipo: "barra", grupo: "ingresos" },
    ],
  });

  // 1. Ingresos contra gastos y utilidad (solo propietario y sin filtro).
  if (esProp && !conFiltro) gs.push({
    titulo: "Ingresos, gastos y utilidad",
    subtitulo: "Columna izquierda: ingresos (renta + recargos + lo retenido de depósitos). Derecha: gastos operativos. Las inversiones no restan.",
    meses, valor: (i, k) => met[i][k], fmtEje: pesosCorto, fmtValor: (v) => dinero(v), etiqueta: "utilidad_operativa",
    fmtEtiqueta: (v) => `Utilidad ${pesosCorto(v)}`,
    series: [
      { key: "utilidad_operativa", nombre: "Utilidad operativa", color: C.utilidad, tipo: "linea" },
      { key: "renta_cobrada", nombre: "Renta cobrada", color: C.cobrado, tipo: "barra", grupo: "ingresos" },
      { key: "recargos_cobrados", nombre: "Recargos cobrados", color: C.recargos, tipo: "barra", grupo: "ingresos" },
      { key: "retenciones_deposito", nombre: "Retenciones de depósito", color: C.retenciones, tipo: "barra", grupo: "ingresos" },
      { key: "gastos_operativos", nombre: "Gastos operativos", color: C.gastos, tipo: "barra", grupo: "gastos" },
    ],
  });

  // 2. Ocupación (ambos roles).
  const totales = Math.max(...met.map((x) => Number(x.cuartos_totales) || 0));
  gs.push({
    titulo: "Ocupación", subtitulo: `Cuartos con renta vigente cada mes (de ${totales}).`,
    meses, valor: (i, k) => met[i][k], enteros: true, yMax: totales,
    fmtEje: (v) => String(v), fmtValor: (v, i) => `${v} de ${met[i].cuartos_totales}`, etiqueta: "cuartos_ocupados",
    fmtEtiqueta: (v, i) => pctTxt(met[i].ocupacion_pct),
    extra: (i) => [["Ocupación", pctTxt(met[i].ocupacion_pct)]],
    series: [{ key: "cuartos_ocupados", nombre: "Cuartos ocupados", color: C.ocupacion, tipo: "barra", grupo: "o" }],
  });

  // 3. Cobranza (ambos roles): facturado contra cobrado. Lo vencido es mucho menor que la renta y quedaría
  // pegado al cero: se muestra como cifra destacada (último mes) y en el detalle y la tabla de cada mes.
  const ult = met[met.length - 1];
  gs.push({
    titulo: "Cobranza", subtitulo: "Renta facturada contra cobrada de cada mes.",
    destacado: `<p class="viz-destacado"><span class="etq mal">Vencido</span><b>${dinero(ult.vencido)}</b>
      <span class="suave">${mesAnio(ult.mes)}${ult.mes === actual ? " (en curso)" : ""}</span></p>`,
    meses, valor: (i, k) => met[i][k], fmtEje: pesosCorto, fmtValor: (v) => dinero(v),
    extra: (i) => [["Vencido", met[i].vencido == null ? null : dinero(met[i].vencido)], ["% cobranza", met[i].pct_cobranza == null ? null : pctTxt(met[i].pct_cobranza)]],
    series: [
      { key: "renta_facturada", nombre: "Facturada", color: C.facturada, tipo: "barra", grupo: "f" },
      { key: "renta_cobrada", nombre: "Cobrada", color: C.cobrado, tipo: "barra", grupo: "c" },
    ],
  });

  // 4 (con filtro y sin piso). Luz del edificio: suma mensual de sus recibos de luz (solo propietario).
  if (verLuzEd) {
    const luzEd = res[1].data || [];
    const montoLuz = (i) => {
      const l = luzEd.filter((x) => x.mes === meses[i]);
      return l.length ? l.reduce((a, x) => a + Number(x.monto_mensual || 0), 0) : null;
    };
    gs.push({
      titulo: "Luz del edificio", subtitulo: "Monto mensual de los recibos de luz de los medidores de este edificio.",
      vacio: luzEd.length ? null : "Sin recibos de luz de este edificio en estos meses.",
      meses, valor: (i) => montoLuz(i), fmtEje: pesosCorto, fmtValor: (v) => dinero(v),
      series: [{ key: "luz", nombre: "Luz", color: C.categorias.Luz, tipo: "barra", grupo: "l" }],
    });
  }

  if (esProp && !conFiltro) {
    // 4. Luz por medidor: monto y costo por kWh en DOS gráficas (escalas distintas: nunca doble eje).
    // Cada medidor: su color de COLORES_MEDIDORES (según el tema) + su propio marcador (no depende solo del color).
    // Leyenda tocable para resaltar un medidor (g.resaltable) y etiqueta con el código al final de cada línea.
    const luz = res[1].data || [];
    const medidores = [...new Set(luz.map((x) => x.medidor))].sort();
    const filaLuz = (i, med) => luz.find((x) => x.mes === meses[i] && x.medidor === med);
    const pares = coloresMedidores(medidores);
    const seriesLuz = () => medidores.map((med, j) => ({
      key: med, nombre: `Medidor ${med}`, corto: String(med), tipo: "linea", par: pares[med],
      get color() { return temaOscuro() ? this.par.oscuro : this.par.claro; },
    }));
    const sinLuz = medidores.length ? null : "Sin recibos de luz en estos meses.";
    gs.push({
      titulo: "Luz: costo por medidor", subtitulo: "Monto mensual del recibo de cada medidor. Toca un medidor en la leyenda para resaltarlo.", vacio: sinLuz,
      resaltable: true, resaltado: null,
      meses, series: seriesLuz(), valor: (i, med) => filaLuz(i, med)?.monto ?? null, fmtEje: pesosCorto, fmtValor: (v) => dinero(v),
    });
    gs.push({
      titulo: "Luz: costo por kWh", subtitulo: "Pesos por kWh de cada medidor (solo meses con consumo capturado).", vacio: sinLuz,
      resaltable: true, resaltado: null,
      meses, series: seriesLuz(), valor: (i, med) => filaLuz(i, med)?.costo_unitario ?? null, sinCero: true,
      fmtEje: (v) => "$" + Number(v).toFixed(2), fmtValor: (v) => MXN2.format(v),
    });

    // 5. Gasto por categoría: columnas apiladas con el total encima. Luz, Agua e Internet con su color propio;
    // las demás por monto (hasta 3 con color) y el resto se junta en "Otras".
    const gpc = res[2].data || [];
    const total = {};
    gpc.forEach((x) => { total[x.categoria] = (total[x.categoria] || 0) + Number(x.monto || 0); });
    const SISTEMA = ["Luz", "Agua", "Internet"];
    const resto = Object.keys(total).filter((c) => !SISTEMA.includes(c)).sort((a, b) => total[b] - total[a] || a.localeCompare(b));
    const conColor = resto.slice(0, C.otrasCategorias.length);
    const otras = resto.filter((c) => !conColor.includes(c));
    const montoCat = (i, cat) => {
      const filas = gpc.filter((x) => x.mes === meses[i] && (cat === "__otras" ? otras.includes(x.categoria) : x.categoria === cat));
      return filas.length ? filas.reduce((a, x) => a + Number(x.monto || 0), 0) : null;
    };
    gs.push({
      titulo: "Gasto por categoría", subtitulo: "Gasto de cada mes por categoría y su total (un recibo de varios meses cuenta su parte).",
      vacio: Object.keys(total).length ? null : "Sin gastos en estos meses.",
      meses, valor: montoCat, fmtEje: pesosCorto, fmtValor: (v) => dinero(v), totalPila: true,
      series: [
        ...SISTEMA.filter((c) => c in total).map((c) => ({ key: c, nombre: c, color: C.categorias[c], tipo: "barra", grupo: "g" })),
        ...conColor.map((c, j) => ({ key: c, nombre: c, color: C.otrasCategorias[j], tipo: "barra", grupo: "g" })),
        ...(otras.length ? [{ key: "__otras", nombre: "Otras", color: C.otras, tipo: "barra", grupo: "g" }] : []),
      ],
    });
  }

  // Cada gráfica: mes en curso y solo las series con monto en algún mes del periodo (leyenda, detalle y tabla).
  gs.forEach((g) => {
    g.iCurso = iCurso;
    g.series = g.series.filter((s) => g.meses.some((_, i) => { const v = g.valor(i, s.key); return v != null && Number(v) !== 0; }));
    if (!g.vacio && !g.series.length) g.vacio = "Sin datos en estos meses.";
  });

  estado.graficas = gs;
  pintarGraficas();
}

// ---------- 7h. Respaldo (solo propietario) ----------
// Fuentes:
//  · rpc ultimo_respaldo() → {fecha, dias, recordar}. recordar lo decide la base (nunca se respaldó o pasaron
//    los días del parámetro dias_recordatorio_respaldo). Al administrador siempre le llega false.
//  · rpc exportar_respaldo() → JSON con una clave por tabla + generado_en. La base deja registro de cada
//    exportación (así se reinicia el recordatorio).
// Una sola llamada alimenta DOS descargas:
//  · respaldo_AAAA-MM-DD.json: el que sirve para RESTAURAR.
//  · respaldo_AAAA-MM-DD.xlsx: una hoja por tabla, para abrir y consultar (no sirve para restaurar). Se arma
//    en el navegador con SheetJS desde CDN con versión fija e integridad (SRI); si no carga, queda el JSON.
// Los archivos tienen datos personales: se guardan en el dispositivo, NUNCA en el repositorio.

const SHEETJS = {
  src: "https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js",
  integrity: "sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw",
};
// Carga SheetJS solo cuando se necesita (es pesado). El navegador rechaza el archivo si no coincide el hash.
function cargarSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  return new Promise((ok, ko) => {
    const s = document.createElement("script");
    s.src = SHEETJS.src;
    s.integrity = SHEETJS.integrity;
    s.crossOrigin = "anonymous";
    s.onload = () => (window.XLSX ? ok(window.XLSX) : ko(new Error("La librería de Excel no se inicializó.")));
    s.onerror = () => { s.remove(); ko(new Error("No se pudo cargar la librería de Excel (¿sin conexión?).")); };
    document.head.append(s);
  });
}

// Descarga un Blob con un nombre de archivo y devuelve su URL (para dejar también un enlace visible).
function descargarArchivo(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombre;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10 * 60 * 1000); // el enlace sirve 10 minutos
  return url;
}

// Consulta si toca respaldar y marca la pestaña "Más" con un punto. Solo para el propietario.
// Es el ÚNICO recordatorio de respaldo (mensual): lo decide la base con ultimo_respaldo().recordar (el plazo es el
// parámetro dias_recordatorio_respaldo); la app no guarda fechas ni cuenta días.
async function revisarRespaldo() {
  if (estado.rol !== "propietario") return;
  const { data, error } = await db.rpc("ultimo_respaldo");
  if (error) return; // el recordatorio no debe estorbar si falla
  estado.recordarRespaldo = !!data?.recordar;
  marcarRecordatorio();
  if (estado.recordarRespaldo) aviso("💾 Toca descargar el respaldo mensual (Más → Respaldo)");
}
function marcarRecordatorio() {
  const b = document.querySelector('.tabs [data-tab="mas"]');
  if (b) b.classList.toggle("punto", estado.recordarRespaldo);
}

async function vistaRespaldo() {
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">El respaldo solo lo descarga el propietario.</p>';
    return;
  }
  const { data: u, error } = await db.rpc("ultimo_respaldo");
  if (error) throw error;
  estado.recordarRespaldo = !!u?.recordar;
  marcarRecordatorio();

  const estadoTxt = (x) => x?.fecha
    ? `Último respaldo: <b>${fechaHora(x.fecha)}</b> (hace ${esc(x.dias)} ${plural(x.dias, "día", "días")}).`
    : "Todavía no se ha descargado ningún respaldo.";
  $("#contenido").innerHTML = `
    <div class="tarjeta" id="rp-estado" style="${u?.recordar ? "border-color: var(--ambar)" : ""}">
      ${u?.recordar ? '<span class="etq aviso">Toca respaldar</span>' : '<span class="etq ok">Al día</span>'}
      <p style="margin:6px 0 0" id="rp-texto">${estadoTxt(u)}</p></div>
    <div class="tarjeta" style="margin-top:12px">
      <h3>Qué se descarga</h3>
      <p class="suave" style="margin-top:6px">Toda la información de la base, en dos archivos:</p>
      <p style="margin:6px 0 0">📄 <b>respaldo_${hoyISO()}.json</b> — el que sirve para <b>restaurar</b>.</p>
      <p style="margin:4px 0 0">📊 <b>respaldo_${hoyISO()}.xlsx</b> — una hoja por tabla, para abrir y consultar.</p>
      <p class="suave" style="margin-top:8px">⚠ Contienen datos personales de los inquilinos. Guárdalos en un lugar privado
        (tu computadora, una USB o tu nube personal) y nunca los subas a GitHub ni los compartas.</p>
      <div class="acciones"><button class="btn primario" id="rp-ir" type="button">💾 Descargar respaldo</button></div>
      <div id="rp-res" role="status"></div></div>`;

  $("#rp-ir").onclick = async () => {
    const b = $("#rp-ir");
    b.disabled = true;
    try {
      if (!(await descargarRespaldo($("#rp-res")))) return;
      $("#rp-texto").innerHTML = estadoTxt(estado.ultimoRespaldo || { fecha: new Date().toISOString(), dias: 0 });
      $("#rp-estado").style.borderColor = "";
      $("#rp-estado .etq").className = "etq ok";
      $("#rp-estado .etq").textContent = "Al día";
    } finally {
      b.disabled = false;
    }
  };
}

// Genera y descarga el respaldo (JSON + Excel) y deja en `res` el resultado con enlaces de descarga.
// La usan la pantalla Respaldo y el éxito del Cierre de año. Devuelve true si se descargó.
async function descargarRespaldo(res) {
  res.innerHTML = '<p class="suave" style="margin-top:8px">Generando respaldo…</p>';
  const { data, error: e } = await db.rpc("exportar_respaldo");
  if (e) { res.innerHTML = ""; falla(e); return false; }
  const fecha = hoyISO();
  // 1) JSON (para restaurar): tal cual lo entrega la base.
  const urlJson = descargarArchivo(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), `respaldo_${fecha}.json`);
  const tablas = Object.keys(data || {}).filter((k) => Array.isArray(data[k]));
  const filas = tablas.reduce((a, k) => a + data[k].length, 0);
  let enlaces = `<a class="btn" href="${urlJson}" download="respaldo_${fecha}.json">📄 JSON</a>`;
  let notaExcel = "";
  // 2) Excel (para consultar): una hoja por tabla + hoja "info". Si SheetJS no carga, se avisa y queda el JSON.
  try {
    const XLSX = await cargarSheetJS();
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Respaldo HabitaERP"], ["Generado en", String(data.generado_en || "")],
      ["Uso", "Solo consulta. Para restaurar se usa el archivo .json"]]), "info");
    tablas.forEach((k) => {
      // Valores anidados (si los hubiera) se guardan como texto JSON para que no salgan como [object Object].
      const rows = data[k].map((r) => Object.fromEntries(Object.entries(r).map(([c, v]) => [c, v !== null && typeof v === "object" ? JSON.stringify(v) : v])));
      XLSX.utils.book_append_sheet(wb, rows.length ? XLSX.utils.json_to_sheet(rows) : XLSX.utils.aoa_to_sheet([["(sin registros)"]]), k.slice(0, 31));
    });
    const bin = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const urlXlsx = descargarArchivo(new Blob([bin], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `respaldo_${fecha}.xlsx`);
    enlaces += ` <a class="btn" href="${urlXlsx}" download="respaldo_${fecha}.xlsx">📊 Excel</a>`;
  } catch (ex) {
    console.error(ex);
    notaExcel = `<p style="margin-top:8px"><span class="etq aviso">Aviso</span> Se descargó el JSON, pero el Excel no se pudo generar: ${esc(ex.message)}</p>`;
  }
  res.innerHTML = `<p style="margin-top:10px"><span class="etq ok">Listo</span> ${tablas.length} ${plural(tablas.length, "tabla", "tablas")} · ${filas} ${plural(filas, "registro", "registros")}.</p>
    ${notaExcel}
    <p class="suave" style="margin-top:6px">Si tu navegador no descargó algún archivo, tócalo aquí:</p>
    <div class="acciones">${enlaces}</div>`;
  aviso("Respaldo descargado");
  // La base registró la exportación: se actualiza el estado y se quita el recordatorio.
  const { data: u2 } = await db.rpc("ultimo_respaldo");
  estado.ultimoRespaldo = u2 || null;
  estado.recordarRespaldo = !!u2?.recordar;
  marcarRecordatorio();
  return true;
}

// ---------- 7i. Depósitos (Fase 3) ----------
// El depósito es de la PERSONA (se mueve con ella al cambiar de cuarto). Fuente: v_depositos
// (deposito_id, inquilino_id, inquilino, telefono, cuarto, inicio, fecha_salida, ya_salio, monto_recibido,
// fecha_recibido, estado, fecha_liquidacion, devuelto, retenido, metodo_devolucion, concepto_retencion,
// notas, pendiente_liquidar). Estados: Retenido (en guarda) · Devuelto (se devolvió todo o parte) ·
// Aplicado (se quedó completo por deducciones).
// Acciones (las reglas las aplica la base; sus mensajes se muestran con falla()):
//  · rpc registrar_deposito: registrar o corregir lo recibido, solo mientras esté Retenido. Ambos roles.
//  · rpc liquidar_deposito: solo propietario y solo si el inquilino ya salió. devuelto + retenido = recibido;
//    concepto obligatorio si se retiene, método si se devuelve. Lo retenido es ingreso del mes de la
//    liquidación (por eso no se liquida con retención en un mes cerrado).
//  · rpc reabrir_deposito: deshacer la liquidación (solo propietario).
// El depósito NO suma a la utilidad; solo lo retenido (columna retenciones_deposito).
async function vistaDepositos() {
  const esProp = estado.rol === "propietario";
  // Filtro por edificio y piso (4.5) en la consulta (v_depositos: edificio y piso del último cuarto de la persona).
  const cat = await catalogoEdificios();
  const [vd, ve] = await Promise.all([
    conLimite(aplicarFiltroEd(db.from("v_depositos").select("*")), "Depósitos"),
    conLimite(aplicarFiltroEd(db.from("v_estancias").select("inquilino_id,inquilino,cuarto,inicio,estado").eq("estado", "Vigente")), "Depósitos · estancias vigentes"),
  ]);
  if (vd.error) throw vd.error;
  if (ve.error) throw ve.error;
  const deps = vd.data || [];
  const { filtro, q } = estado.dep;

  // Inquilinos vigentes sin depósito registrado: se les puede registrar desde aquí.
  const conDep = new Set(deps.map((d) => String(d.inquilino_id)));
  const sinDep = (ve.data || []).filter((e) => !conDep.has(String(e.inquilino_id)));

  const retenidos = deps.filter((d) => d.estado === "Retenido");
  const pendientes = deps.filter((d) => d.pendiente_liquidar);
  const enGuarda = retenidos.reduce((s, d) => s + Number(d.monto_recibido || 0), 0); // suma para mostrar

  const FILTROS = [["pendientes", "Pendientes de liquidar"], ["Retenido", "En guarda (Retenido)"], ["liquidados", "Liquidados"], ["", "Todos"]];
  const qq = q.trim().toLowerCase();
  const lista = deps
    .filter((d) => filtro === "" ? true
      : filtro === "pendientes" ? d.pendiente_liquidar
      : filtro === "liquidados" ? d.estado !== "Retenido"
      : d.estado === filtro)
    .filter((d) => !qq || String(d.cuarto || "").toLowerCase().includes(qq) || String(d.inquilino || "").toLowerCase().includes(qq));

  const etqEstado = (d) => d.pendiente_liquidar ? '<span class="etq mal">Por liquidar</span>'
    : d.estado === "Retenido" ? '<span class="etq info">Retenido</span>'
    : d.estado === "Devuelto" ? '<span class="etq ok">Devuelto</span>'
    : `<span class="etq aviso">${esc(d.estado)}</span>`;

  $("#contenido").innerHTML = `
    ${filtroEdHTML(cat)}
    <div class="kpis">
      <div class="kpi"><small>En guarda</small><b>${dinero(enGuarda)}</b><small>${retenidos.length} ${plural(retenidos.length, "depósito", "depósitos")}</small></div>
      <div class="kpi"><small>Pendientes de liquidar</small><b>${pendientes.length}</b><small>ya salieron</small></div>
    </div>
    ${pendientes.length && esProp && filtro !== "pendientes" ? `<p style="margin-top:10px"><span class="etq aviso">Aviso</span> Hay ${pendientes.length} ${plural(pendientes.length, "depósito de un inquilino que ya salió", "depósitos de inquilinos que ya salieron")} sin liquidar.</p>` : ""}
    <div class="filtros" style="margin-top:12px">
      <label>Mostrar <select id="dep-filtro">${FILTROS.map(([v, t]) => `<option value="${v}" ${v === filtro ? "selected" : ""}>${t}</option>`).join("")}</select></label>
      <label>Buscar <input id="dep-q" placeholder="Cuarto o nombre" value="${esc(q)}"></label></div>
    ${sinDep.length ? `<div class="acciones"><button class="btn" id="dep-nuevo" type="button">＋ Registrar depósito</button></div>` : ""}
    <p class="suave" style="margin-top:10px">${lista.length} ${plural(lista.length, "depósito", "depósitos")}</p>
    <div class="lista">${lista.map((d) => `
      <article class="tarjeta">
        <div class="fila"><div><strong>${esc(d.cuarto || "—")}</strong> · ${esc(d.inquilino)}<br>
          <span class="suave">Recibido ${d.fecha_recibido ? fechaCorta(d.fecha_recibido) : "—"}${d.ya_salio ? " · salió el " + fechaCorta(d.fecha_salida) : ""}</span></div>
          <div style="text-align:right"><div class="monto">${dinero(d.monto_recibido)}</div>${etqEstado(d)}</div></div>
        ${d.estado !== "Retenido" ? `<p class="suave" style="margin:6px 0 0">Liquidado el ${fechaCorta(d.fecha_liquidacion)}:
            ${Number(d.devuelto) > 0 ? `devuelto ${dinero(d.devuelto)}${d.metodo_devolucion ? " (" + esc(d.metodo_devolucion) + ")" : ""}` : ""}
            ${Number(d.devuelto) > 0 && Number(d.retenido) > 0 ? " · " : ""}
            ${Number(d.retenido) > 0 ? `retenido ${dinero(d.retenido)} — ${esc(d.concepto_retencion || "")}` : ""}</p>` : ""}
        ${d.notas ? `<p class="suave" style="margin:4px 0 0">📝 ${esc(d.notas)}</p>` : ""}
        ${!esProp && d.pendiente_liquidar ? '<p class="suave" style="margin:4px 0 0">La liquidación la hace el propietario.</p>' : ""}
        <div class="acciones">
          ${d.estado === "Retenido" ? `<button class="btn" data-corregir="${esc(d.inquilino_id)}" type="button">Corregir monto</button>` : ""}
          ${esProp && d.pendiente_liquidar ? `<button class="btn primario" data-liquidar="${esc(d.inquilino_id)}" type="button">Liquidar</button>` : ""}
          ${esProp && d.estado !== "Retenido" ? `<button class="btn peligro" data-reabrir="${esc(d.inquilino_id)}" type="button">Deshacer liquidación</button>` : ""}
        </div>
      </article>`).join("") || '<p class="vacio">Sin depósitos con este filtro.</p>'}</div>`;

  activarFiltroEd("depositos");
  $("#dep-filtro").onchange = (e) => { estado.dep.filtro = e.target.value; irA("depositos"); };
  $("#dep-q").oninput = (e) => {
    estado.dep.q = e.target.value;
    clearTimeout(vistaDepositos._t);
    vistaDepositos._t = setTimeout(() => irA("depositos"), 350);
  };
  const deDe = (id) => deps.find((d) => String(d.inquilino_id) === id);
  const nuevo = $("#dep-nuevo");
  if (nuevo) nuevo.onclick = () => modalDeposito(null, sinDep);
  const cont = $("#contenido");
  cont.querySelectorAll("[data-corregir]").forEach((b) => b.addEventListener("click", () => modalDeposito(deDe(b.dataset.corregir))));
  cont.querySelectorAll("[data-liquidar]").forEach((b) => b.addEventListener("click", () => modalLiquidar(deDe(b.dataset.liquidar))));
  cont.querySelectorAll("[data-reabrir]").forEach((b) => b.addEventListener("click", async () => {
    const d = deDe(b.dataset.reabrir);
    if (!confirm(`¿Deshacer la liquidación del depósito de ${d.inquilino}?\n\nVuelve a quedar Retenido (${dinero(d.monto_recibido)}) y se borra lo devuelto y retenido` +
      `${Number(d.retenido) > 0 ? `; la retención de ${dinero(d.retenido)} deja de contar como ingreso de ${mesAnio(d.fecha_liquidacion.slice(0, 7) + "-01")}` : ""}.`)) return;
    b.disabled = true;
    const { error } = await db.rpc("reabrir_deposito", { p_inquilino_id: d.inquilino_id });
    b.disabled = false;
    if (error) return falla(error);
    aviso("Liquidación deshecha: el depósito vuelve a estar Retenido");
    irA("depositos");
  }));
}

// Registrar (d = null: elegir de los inquilinos vigentes sin depósito) o corregir lo recibido (d = fila de v_depositos).
function modalDeposito(d, candidatos = []) {
  const m = $("#modal");
  m.innerHTML = `<form method="dialog" id="form-dep">
    <h2>${d ? "Corregir depósito" : "Registrar depósito"}</h2>
    ${d ? `<p class="suave">${esc(d.inquilino)} · ${esc(d.cuarto || "")}</p>`
      : `<label>Inquilino <select id="dp-inq" required>${candidatos.map((e) => `<option value="${esc(e.inquilino_id)}">${esc(e.cuarto)} · ${esc(e.inquilino)}</option>`).join("")}</select></label>`}
    <div class="dos-col">
      <label>Monto recibido <input type="number" id="dp-monto" min="1" step="1" inputmode="decimal" required value="${d ? esc(d.monto_recibido) : ""}"></label>
      <label>Fecha en que se recibió <input type="date" id="dp-fecha" max="${hoyISO()}" value="${d?.fecha_recibido ? esc(d.fecha_recibido) : ""}"></label>
    </div>
    <p class="suave" style="margin-top:4px">${d ? "" : "Sin fecha se toma la de ingreso. "}El monto varía por inquilino.</p>
    <div class="acciones">
      <button class="btn primario" id="dp-ok" type="submit">Guardar</button>
      <button class="btn" type="button" id="dp-cancel">Cancelar</button></div>
  </form>`;
  if (!m.open) m.showModal();
  $("#dp-cancel").onclick = () => m.close();
  $("#form-dep").onsubmit = async (ev) => {
    ev.preventDefault();
    const ok = $("#dp-ok");
    ok.disabled = true;
    const { error } = await db.rpc("registrar_deposito", {
      p_inquilino_id: d ? d.inquilino_id : Number($("#dp-inq").value),
      p_monto: Number($("#dp-monto").value),
      p_fecha: $("#dp-fecha").value || null,
    });
    ok.disabled = false;
    if (error) return falla(error);
    m.close();
    aviso(d ? "Depósito corregido" : "Depósito registrado");
    irA("depositos");
  };
}

// Liquidar (solo propietario). Lo devuelto + lo retenido debe sumar lo recibido: al escribir uno, el formulario
// completa el otro como ayuda de captura (la base vuelve a validar la suma y todas las reglas).
function modalLiquidar(d) {
  const m = $("#modal");
  const recibido = Number(d.monto_recibido);
  m.innerHTML = `<form method="dialog" id="form-liq">
    <h2>Liquidar depósito</h2>
    <p class="suave">${esc(d.inquilino)} · ${esc(d.cuarto || "")} · salió el ${fechaCorta(d.fecha_salida)} · recibido <b>${dinero(recibido)}</b></p>
    <label>Fecha de liquidación <input type="date" id="lq-fecha" value="${hoyISO()}" max="${hoyISO()}" required></label>
    <div class="acciones" style="margin-top:8px">
      <button class="btn" type="button" id="lq-todo">Devolver todo</button>
      <button class="btn" type="button" id="lq-nada">Retener todo</button></div>
    <div class="dos-col">
      <label>Devuelto <input type="number" id="lq-dev" min="0" step="1" inputmode="decimal" value="${recibido}" required></label>
      <label>Retenido <input type="number" id="lq-ret" min="0" step="1" inputmode="decimal" value="0" required></label>
    </div>
    <label id="lq-metodo-l">Método de devolución <select id="lq-metodo"><option value="">—</option>${estado.metodos.map((n) => `<option>${esc(n)}</option>`).join("")}</select></label>
    <label id="lq-concepto-l">Concepto de la retención <input id="lq-concepto" maxlength="200" placeholder="Daños, renta pendiente…"></label>
    <label>Notas <input id="lq-notas" maxlength="300" placeholder="Opcional"></label>
    <p class="suave" style="margin-top:6px" id="lq-nota"></p>
    <div class="acciones">
      <button class="btn primario" id="lq-ok" type="submit">Liquidar</button>
      <button class="btn" type="button" id="lq-cancel">Cancelar</button></div>
  </form>`;
  if (!m.open) m.showModal();
  $("#lq-cancel").onclick = () => m.close();
  const dev = $("#lq-dev"), ret = $("#lq-ret");
  // Muestra/oculta método y concepto según lo capturado y explica el efecto en la utilidad.
  const refrescar = () => {
    const v = Number(dev.value) || 0, r = Number(ret.value) || 0, f = $("#lq-fecha").value;
    $("#lq-metodo-l").hidden = !(v > 0);
    $("#lq-concepto-l").hidden = !(r > 0);
    const descuadre = Math.round((v + r - recibido) * 100) !== 0;
    $("#lq-nota").innerHTML = descuadre
      ? `<span class="etq mal">Revisa</span> Devuelto + retenido debe sumar ${dinero(recibido)}.`
      : r > 0 && f ? `Lo retenido (${dinero(r)}) cuenta como ingreso de ${mesAnio(f.slice(0, 7) + "-01")}. Ese mes no debe estar cerrado.` : "Se devuelve completo: no afecta la utilidad.";
  };
  dev.addEventListener("input", () => { if (dev.value !== "" && Number(dev.value) <= recibido) ret.value = recibido - Number(dev.value); refrescar(); });
  ret.addEventListener("input", () => { if (ret.value !== "" && Number(ret.value) <= recibido) dev.value = recibido - Number(ret.value); refrescar(); });
  $("#lq-fecha").addEventListener("input", refrescar);
  $("#lq-todo").onclick = () => { dev.value = recibido; ret.value = 0; refrescar(); };
  $("#lq-nada").onclick = () => { dev.value = 0; ret.value = recibido; refrescar(); };
  refrescar();

  $("#form-liq").onsubmit = async (ev) => {
    ev.preventDefault();
    const args = {
      p_inquilino_id: d.inquilino_id,
      p_fecha: $("#lq-fecha").value,
      p_devuelto: Number(dev.value) || 0,
      p_retenido: Number(ret.value) || 0,
      p_metodo: $("#lq-metodo").value || null,
      p_concepto: $("#lq-concepto").value.trim() || null,
      p_notas: $("#lq-notas").value.trim() || null,
    };
    if (!confirm(`¿Liquidar el depósito de ${d.inquilino} el ${fechaCorta(args.p_fecha)}?\n\n` +
      `Devuelto: ${dinero(args.p_devuelto)}${args.p_metodo ? " (" + args.p_metodo + ")" : ""}\n` +
      `Retenido: ${dinero(args.p_retenido)}${args.p_concepto ? " — " + args.p_concepto : ""}`)) return;
    const ok = $("#lq-ok");
    ok.disabled = true;
    const { data: r, error } = await db.rpc("liquidar_deposito", args);
    ok.disabled = false;
    if (error) return falla(error);
    m.close();
    aviso(`Depósito ${r?.estado ? r.estado.toLowerCase() : "liquidado"}`);
    irA("depositos");
  };
}

// ---------- 7j. Resumen y cierre de año (Fase 3 · solo propietario) ----------
// Fuentes:
//  · v_estado_anios: años del sistema (anio, cerrado, cerrado_en, meses_cerrados, ingresos, gastos_operativos,
//    utilidad_operativa) para el selector.
//  · rpc fn_resumen_anio(p_anio) → jsonb {anio, cerrado, cerrado_en, meses[], totales{}, gasto_por_categoria[],
//    cargos_pendientes{cargos, monto}, verificacion{puede_cerrar, motivo, meses_faltantes[], …},
//    pronto_pago_siguiente{}, depositos_pendientes, generado_en}. Si el año está cerrado es la FOTO guardada al
//    cerrar, más cobrado_despues_del_cierre y foto_desactualizada.
//  · rpc cerrar_anio(p_anio) → el mismo resumen ya cerrado + respaldo {fecha, dias, recordar}.
//  · rpc reabrir_anio(p_anio): solo el año cerrado más reciente.
// Reglas (las aplica la base): solo se cierra un año terminado, con todos sus meses cerrados y el anterior
// cerrado. Aquí NO se recalcula nada: el botón se habilita con verificacion.puede_cerrar y se muestra motivo.

// Fracción → porcentaje con un decimal (para el peso de cada categoría de gasto).
const pct1 = (x) => (x == null ? "—" : (Number(x) * 100).toFixed(1) + "%");

async function vistaAnio() {
  if (estado.rol !== "propietario") {
    $("#contenido").innerHTML = '<p class="vacio">El resumen del año solo lo ve el propietario.</p>';
    return;
  }
  const { data: anios, error } = await conLimite(db.from("v_estado_anios").select("*"), "Resumen del año · años");
  if (error) throw error;
  if (!anios || !anios.length) { $("#contenido").innerHTML = '<p class="vacio">Todavía no hay años con información.</p>'; return; }
  // Año sugerido: el más antiguo de los ya terminados que sigue abierto (el que toca cerrar); si no hay, el más reciente.
  const anioHoy = Number(hoyISO().slice(0, 4));
  if (estado.anioRes == null || !anios.some((a) => a.anio === estado.anioRes)) {
    const porCerrar = anios.filter((a) => !a.cerrado && a.anio < anioHoy).map((a) => a.anio).sort((a, b) => a - b);
    estado.anioRes = porCerrar.length ? porCerrar[0] : Math.max(...anios.map((a) => a.anio));
  }
  const anio = estado.anioRes;
  const selector = `<label>Año <select id="an-anio">${anios.map((a) =>
    `<option value="${esc(a.anio)}" ${a.anio === anio ? "selected" : ""}>${esc(a.anio)}${a.cerrado ? " · 🔒 cerrado" : ` · ${esc(a.meses_cerrados)} ${plural(a.meses_cerrados, "mes cerrado", "meses cerrados")}`}</option>`).join("")}</select></label>`;

  const { data: r, error: e2 } = await db.rpc("fn_resumen_anio", { p_anio: anio });
  if (e2) {
    $("#contenido").innerHTML = selector + `<p class="vacio">${esc(e2.message)}</p>`;
    $("#an-anio").onchange = (e) => { estado.anioRes = Number(e.target.value); irA("anio"); };
    return;
  }
  const t = r.totales || {};
  const meses = r.meses || [];
  const gcat = r.gasto_por_categoria || [];
  const v = r.verificacion || {};
  const pend = r.cargos_pendientes || {};

  // Estado del año: abierto (cálculo en vivo) o cerrado (foto), y si la foto quedó desactualizada.
  const estadoAnio = r.cerrado
    ? `<div class="tarjeta" style="margin-top:12px${r.foto_desactualizada ? "; border-color: var(--ambar)" : ""}">
        <span class="etq info">🔒 Año cerrado</span> <span class="suave">el ${fechaHora(r.cerrado_en)} · cifras de la foto del cierre</span>
        ${r.foto_desactualizada ? `<p style="margin:8px 0 0"><span class="etq aviso">Foto desactualizada</span>
            Se cobraron <b>${dinero(r.cobrado_despues_del_cierre)}</b> después del cierre.</p>
          <p class="suave" style="margin-top:4px">Para actualizar la foto, reabre el año y vuelve a cerrarlo.</p>
          <div class="acciones"><button class="btn peligro" id="an-reabrir" type="button">Reabrir año</button></div>` : ""}
      </div>`
    : `<div class="tarjeta" style="margin-top:12px"><span class="etq aviso">Abierto</span>
        <span class="suave">cifras en vivo al ${fechaHora(r.generado_en)}</span></div>`;

  const avisos = [];
  if (Number(pend.cargos) > 0) avisos.push(`<p style="margin:8px 0 0"><span class="etq mal">Pendiente</span> ${esc(pend.cargos)} ${plural(pend.cargos, "cargo", "cargos")} del año sin pagar por <b>${dinero(pend.monto)}</b>.</p>`);
  if (Number(r.depositos_pendientes) > 0) avisos.push(`<p style="margin:8px 0 0"><span class="etq aviso">Depósitos</span> ${esc(r.depositos_pendientes)} ${plural(r.depositos_pendientes, "depósito pendiente", "depósitos pendientes")} de liquidar.
      <button class="btn texto" data-ir-dep type="button">Ver depósitos</button></p>`);

  const kpis = `<div class="kpis" style="margin-top:12px">
      <div class="kpi"><small>Ingresos</small><b>${dinero(t.ingresos)}</b><small>renta + recargos + retenciones</small></div>
      <div class="kpi"><small>Gastos operativos</small><b>${dinero(t.gastos_operativos)}</b><small>Inversiones ${dinero(t.inversiones)} (no restan)</small></div>
      <div class="kpi${Number(t.utilidad_operativa) < 0 ? " kpi-alerta" : ""}" style="grid-column: span 2"><small>Utilidad operativa</small><b>${dinero(t.utilidad_operativa)}</b>
        <small>${esc(t.meses_con_datos ?? meses.length)} ${plural(t.meses_con_datos ?? meses.length, "mes", "meses")} con datos</small></div>
      <div class="kpi"><small>Ocupación promedio</small><b>${pctTxt(t.ocupacion_promedio)}</b></div>
      <div class="kpi"><small>% de cobranza</small><b>${pctTxt(t.pct_cobranza)}</b><small>${dinero(t.renta_cobrada)} de ${dinero(t.renta_facturada)}</small></div>
    </div>`;

  const tablaMeses = `<div class="tarjeta viz-card"><h3>Mes por mes</h3>
    <div class="tabla-scroll"><table>
      <thead><tr><th>Mes</th><th class="num">Ocupación</th><th class="num">Facturado</th><th class="num">Cobrado</th><th class="num">Recargos</th>
        <th class="num">Retenciones</th><th class="num">% cobranza</th><th class="num">Gastos op.</th><th class="num">Inversiones</th><th class="num">Utilidad</th></tr></thead>
      <tbody>${meses.map((m) => `<tr>
        <td>${m.cerrado ? "🔒 " : ""}${mesAnio(m.periodo)}</td>
        <td class="num">${pctTxt(m.ocupacion_pct)}</td><td class="num">${dinero(m.renta_facturada)}</td><td class="num">${dinero(m.renta_cobrada)}</td>
        <td class="num">${dinero(m.recargos_cobrados)}</td><td class="num">${dinero(m.retenciones_deposito)}</td><td class="num">${pctTxt(m.pct_cobranza)}</td>
        <td class="num">${dinero(m.gastos_operativos)}</td><td class="num">${dinero(m.inversiones)}</td><td class="num"><b>${dinero(m.utilidad_operativa)}</b></td></tr>`).join("")}
      </tbody>
      <tfoot><tr><th>Total</th><th class="num">${pctTxt(t.ocupacion_promedio)}</th><th class="num">${dinero(t.renta_facturada)}</th><th class="num">${dinero(t.renta_cobrada)}</th>
        <th class="num">${dinero(t.recargos_cobrados)}</th><th class="num">${dinero(t.retenciones_deposito)}</th><th class="num">${pctTxt(t.pct_cobranza)}</th>
        <th class="num">${dinero(t.gastos_operativos)}</th><th class="num">${dinero(t.inversiones)}</th><th class="num">${dinero(t.utilidad_operativa)}</th></tr></tfoot>
    </table></div>
    <p class="suave" style="margin-top:6px">🔒 = mes cerrado. La ocupación del total es el promedio del año.</p></div>`;

  const tablaCat = `<div class="tarjeta viz-card"><h3>Gasto por categoría</h3>
    ${gcat.length ? `<div class="tabla-scroll"><table>
      <thead><tr><th>Categoría</th><th>Tipo</th><th class="num">Monto</th><th class="num">% del gasto</th></tr></thead>
      <tbody>${gcat.map((g) => `<tr><td>${esc(g.categoria)}</td><td>${esc(g.tipo)}</td><td class="num">${dinero(g.monto)}</td><td class="num">${pct1(g.pct_del_gasto)}</td></tr>`).join("")}</tbody>
    </table></div>` : '<p class="vacio">Sin gastos en el año.</p>'}</div>`;

  // Cierre: solo en un año abierto. Deshabilitado con el motivo que da la base.
  const faltan = (v.meses_faltantes || []);
  const cierre = r.cerrado ? "" : `<div class="tarjeta viz-card"><h3>Cerrar el año ${esc(r.anio)}</h3>
      ${v.puede_cerrar
        ? '<p class="suave" style="margin-top:6px">Todos los meses están cerrados. Al cerrar se guarda la foto del año y sus cobros ya registrados no se pueden modificar.</p>'
        : `<p style="margin:6px 0 0"><span class="etq aviso">Aún no</span> ${esc(v.motivo || "No se puede cerrar todavía.")}</p>
           ${faltan.length ? `<p style="margin-top:6px">${faltan.map((f) => `<span class="etq mal" style="margin:2px">${mesAnio(f)}</span>`).join(" ")}</p>` : ""}`}
      <div class="acciones"><button class="btn primario" id="an-cerrar" type="button" ${v.puede_cerrar ? "" : "disabled"}>🔒 Cerrar año</button></div></div>`;

  $("#contenido").innerHTML = selector + estadoAnio + avisos.join("") + kpis + tablaMeses + tablaCat + `
    <div class="acciones"><button class="btn" id="an-excel" type="button">📊 Descargar Excel del año</button></div>
    <div id="an-excel-res" role="status"></div>` + cierre;

  $("#an-anio").onchange = (e) => { estado.anioRes = Number(e.target.value); irA("anio"); };
  const irDep = $("[data-ir-dep]");
  if (irDep) irDep.onclick = () => { estado.dep.filtro = "pendientes"; irA("depositos"); };
  $("#an-excel").onclick = () => excelAnio(r, $("#an-excel"), $("#an-excel-res"));

  const bc = $("#an-cerrar");
  if (bc && v.puede_cerrar) bc.onclick = async () => {
    if (!confirm(`¿Cerrar el año ${r.anio}?\n\nSe guarda la foto del año (utilidad ${dinero(t.utilidad_operativa)}). ` +
      `Después no se podrán modificar sus cargos ni cobros ya registrados (sí cobrar lo que siga pendiente). ` +
      `Para corregir habrá que reabrir el año.`)) return;
    bc.disabled = true;
    const { data: rc, error: e3 } = await db.rpc("cerrar_anio", { p_anio: r.anio });
    bc.disabled = false;
    if (e3) return falla(e3);
    exitoCierreAnio(rc);
  };

  const br = $("#an-reabrir");
  if (br) br.onclick = async () => {
    if (!confirm(`¿Reabrir el año ${r.anio}?\n\nSe borra la foto del cierre. Es para corregir: después vuelve a cerrarlo ` +
      `para guardar la foto actualizada.`)) return;
    br.disabled = true;
    const { error: e4 } = await db.rpc("reabrir_anio", { p_anio: r.anio });
    br.disabled = false;
    if (e4) return falla(e4);
    aviso(`Año ${r.anio} reabierto`);
    irA("anio");
  };
}

// Pantalla de éxito tras cerrar el año: 1) confirmar Pronto Pago del año siguiente (la base no lo aprueba sola),
// 2) descargar el respaldo (JSON + Excel) y 3) aviso de depósitos pendientes. rc = respuesta de cerrar_anio.
function exitoCierreAnio(rc) {
  const sig = Number(rc.anio) + 1;
  const pp = rc.pronto_pago_siguiente || {};
  const rsp = rc.respaldo || {};
  $("#contenido").innerHTML = `
    <div class="tarjeta" style="border-color: var(--verde)">
      <span class="etq ok">Listo</span>
      <h2 style="margin-top:6px">Año ${esc(rc.anio)} cerrado</h2>
      <p class="suave" style="margin-top:4px">Utilidad operativa del año: <b>${dinero(rc.totales?.utilidad_operativa)}</b></p></div>

    <div class="tarjeta viz-card"><h3>1. Pronto Pago de ${sig}</h3>
      <p class="suave" style="margin-top:6px">${esc(pp.elegibles ?? 0)} ${plural(pp.elegibles ?? 0, "elegible", "elegibles")} · ${esc(pp.aprobados ?? 0)} ${plural(pp.aprobados ?? 0, "ya aprobado", "ya aprobados")} · potencial ${dinero(pp.monto_potencial)}.
        La lista no se aprueba sola: revísala y confírmala.</p>
      <div class="acciones"><button class="btn primario" id="ex-pp" type="button">🏅 Confirmar Pronto Pago de ${sig}</button></div></div>

    <div class="tarjeta viz-card"><h3>2. Respaldo del año</h3>
      <p class="suave" style="margin-top:6px">${rsp.fecha ? `Último respaldo: ${fechaHora(rsp.fecha)} (hace ${esc(rsp.dias)} ${plural(rsp.dias, "día", "días")}).` : "Todavía no hay ningún respaldo."}
        Descarga ahora el respaldo con el año ya cerrado.</p>
      <div class="acciones"><button class="btn" id="ex-resp" type="button">💾 Descargar respaldo (JSON y Excel)</button></div>
      <div id="ex-resp-res" role="status"></div></div>

    ${Number(rc.depositos_pendientes) > 0 ? `<div class="tarjeta viz-card" style="border-color: var(--ambar)"><h3>3. Depósitos pendientes</h3>
      <p style="margin:6px 0 0"><span class="etq aviso">Aviso</span> Hay ${esc(rc.depositos_pendientes)} ${plural(rc.depositos_pendientes, "depósito de un inquilino que ya salió", "depósitos de inquilinos que ya salieron")} sin liquidar.</p>
      <div class="acciones"><button class="btn" id="ex-dep" type="button">Ver depósitos</button></div></div>` : ""}

    <div class="acciones"><button class="btn" id="ex-volver" type="button">Ver resumen del año</button></div>`;

  $("#ex-pp").onclick = () => { estado.ppAnio = sig; irA("prontopago"); };
  $("#ex-resp").onclick = async () => {
    const b = $("#ex-resp");
    b.disabled = true;
    try { await descargarRespaldo($("#ex-resp-res")); } finally { b.disabled = false; }
  };
  const bd = $("#ex-dep");
  if (bd) bd.onclick = () => { estado.dep.filtro = "pendientes"; irA("depositos"); };
  $("#ex-volver").onclick = () => irA("anio");
}

// Excel del año con SheetJS (misma librería y versión fija del respaldo): hojas Resumen, Meses y
// Gasto por categoría, armadas tal cual desde el jsonb de fn_resumen_anio (sin recalcular). Si no carga, se avisa.
async function excelAnio(r, boton, res) {
  boton.disabled = true;
  try {
    let XLSX;
    try { XLSX = await cargarSheetJS(); }
    catch (ex) { res.innerHTML = `<p style="margin-top:8px"><span class="etq aviso">Aviso</span> ${esc(ex.message)} No se pudo generar el Excel.</p>`; return; }
    const t = r.totales || {}, p = r.cargos_pendientes || {};
    const resumen = [
      ["Resumen del año", r.anio],
      ["Estado", r.cerrado ? "Cerrado" : "Abierto"],
      ["Cerrado en", r.cerrado_en || ""],
      ["Generado en", r.generado_en || ""],
      [],
      ["Meses con datos", t.meses_con_datos],
      ["Renta facturada", t.renta_facturada],
      ["Renta cobrada", t.renta_cobrada],
      ["Recargos cobrados", t.recargos_cobrados],
      ["Retenciones de depósito", t.retenciones_deposito],
      ["Ingresos", t.ingresos],
      ["Gastos operativos", t.gastos_operativos],
      ["Inversiones", t.inversiones],
      ["Utilidad operativa", t.utilidad_operativa],
      ["Ocupación promedio", t.ocupacion_promedio],
      ["% de cobranza", t.pct_cobranza],
      [],
      ["Cargos pendientes", p.cargos],
      ["Monto pendiente", p.monto],
      ["Depósitos pendientes de liquidar", r.depositos_pendientes],
    ];
    if (r.cerrado) resumen.push(["Cobrado después del cierre", r.cobrado_despues_del_cierre], ["Foto desactualizada", r.foto_desactualizada ? "Sí" : "No"]);
    // Encabezados en español; los valores van tal cual vienen de la base (porcentajes como fracción).
    const COLS = [["periodo", "Mes"], ["cerrado", "Cerrado"], ["cuartos_ocupados", "Cuartos ocupados"], ["cuartos_totales", "Cuartos totales"],
      ["ocupacion_pct", "Ocupación"], ["renta_facturada", "Renta facturada"], ["renta_cobrada", "Renta cobrada"], ["recargos_cobrados", "Recargos cobrados"],
      ["retenciones_deposito", "Retenciones de depósito"], ["pct_cobranza", "% cobranza"], ["gastos_operativos", "Gastos operativos"],
      ["inversiones", "Inversiones"], ["utilidad_operativa", "Utilidad operativa"]];
    const filasMeses = [COLS.map((c) => c[1]), ...(r.meses || []).map((m) => COLS.map(([k]) => (k === "cerrado" ? (m[k] ? "Sí" : "No") : m[k])))];
    const filasCat = [["Categoría", "Tipo", "Monto", "% del gasto"], ...(r.gasto_por_categoria || []).map((g) => [g.categoria, g.tipo, g.monto, g.pct_del_gasto])];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumen), "Resumen");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filasMeses), "Meses");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(filasCat), "Gasto por categoría");
    const bin = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    const nombre = `resumen_${r.anio}.xlsx`;
    const url = descargarArchivo(new Blob([bin], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), nombre);
    res.innerHTML = `<p class="suave" style="margin-top:8px">Si no se descargó, tócalo aquí: <a href="${url}" download="${esc(nombre)}">${esc(nombre)}</a></p>`;
    aviso("Excel del año descargado");
  } finally {
    boton.disabled = false;
  }
}

// ---------- 7k. Ayuda (todos los roles) ----------
// Fuente: window.AYUDA, definido en ayuda.js (se carga antes de app.js y está en el SHELL del service worker,
// así que funciona sin conexión). Estructura: {version, secciones:[{id, titulo, icono, roles, bloques:[{tipo, texto}]}]}.
// Se muestran solo las secciones cuyo roles incluye el rol actual (rol_actual()). Es texto plano: todo con esc().
// Tipos de bloque: p = párrafo · li = viñeta · aviso = recuadro destacado con la etiqueta "Importante".
// El contenido NO se edita aquí: se cambia en ayuda.js.

// Texto para buscar: minúsculas y sin acentos ("cobranza" encuentra "Cobránza" y al revés).
// Ruta de la guía en PDF (los espacios del nombre van codificados en la URL).
const GUIA_PDF = "docs/HabitaERP%20Guia%20del%20administrador.pdf";
const sinAcentos = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

async function vistaAyuda() {
  const A = window.AYUDA;
  if (!A || !Array.isArray(A.secciones)) {
    $("#contenido").innerHTML = '<p class="vacio">No se pudo cargar la ayuda. Abre la app de nuevo con conexión.</p>';
    return;
  }
  const secciones = A.secciones.filter((s) => Array.isArray(s.roles) && s.roles.includes(estado.rol));
  // La misma guía en PDF (docs/ del repositorio, se publica junto con la app). Se puede descargar o imprimir.
  $("#contenido").innerHTML = `
    <div class="acciones" style="margin-top:0">
      <a class="btn" href="${GUIA_PDF}" download="HabitaERP Guia del administrador.pdf">📄 Descargar guía en PDF</a></div>
    <label>Buscar en la ayuda <input id="ay-q" type="search" placeholder="Ej. depósito, recargo, WhatsApp" value="${esc(estado.ayudaQ)}" autocomplete="off"></label>
    <p class="suave" id="ay-cuenta" style="margin-top:10px"></p>
    <div class="lista" id="ay-lista"></div>
    ${A.version ? `<p class="suave" style="margin-top:12px; text-align:center">Guía versión ${esc(A.version)}</p>` : ""}`;

  // Pinta la lista según la búsqueda. Se redibuja solo la lista (no la pantalla) para no perder el foco del buscador.
  const pintar = () => {
    const q = sinAcentos(estado.ayudaQ.trim());
    const visibles = secciones.filter((s) => !q || sinAcentos(s.titulo).includes(q)
      || (s.bloques || []).some((b) => sinAcentos(b.texto).includes(q)));
    $("#ay-cuenta").textContent = q ? `${visibles.length} ${plural(visibles.length, "sección", "secciones")} con “${estado.ayudaQ.trim()}”` : `${visibles.length} ${plural(visibles.length, "sección", "secciones")}`;
    $("#ay-lista").innerHTML = visibles.map((s) => `
      <details class="tarjeta ayuda" ${q ? "open" : ""}>
        <summary><span aria-hidden="true">${esc(s.icono || "•")}</span> ${esc(s.titulo)}</summary>
        <div class="ayuda-cuerpo">${bloquesAyuda(s.bloques || [])}</div>
      </details>`).join("") || '<p class="vacio">Nada coincide con la búsqueda.</p>';
  };
  pintar();
  $("#ay-q").oninput = (e) => {
    estado.ayudaQ = e.target.value;
    clearTimeout(vistaAyuda._t);
    vistaAyuda._t = setTimeout(pintar, 200);
  };
}

// Convierte los bloques en HTML. Las viñetas seguidas se agrupan en una sola lista <ul>.
function bloquesAyuda(bloques) {
  let html = "", enLista = false;
  bloques.forEach((b) => {
    if (b.tipo === "li") {
      if (!enLista) { html += "<ul>"; enLista = true; }
      html += `<li>${esc(b.texto)}</li>`;
      return;
    }
    if (enLista) { html += "</ul>"; enLista = false; }
    html += b.tipo === "aviso"
      ? `<div class="ayuda-aviso"><span class="etq aviso">Importante</span><p>${esc(b.texto)}</p></div>`
      : `<p>${esc(b.texto)}</p>`;
  });
  if (enLista) html += "</ul>";
  return html;
}

iniciar();
