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
     3. Sesión y navegación    6. Pagos · Cuartos · Revisión
   ===================================================================== */

// ---------- 1. Conexión y estado ----------
const { SUPABASE_URL, SUPABASE_KEY } = window.HABITA_CONFIG;
// persistSession: la sesión se guarda en el navegador para no pedir contraseña cada vez.
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
});

const $ = (s, el = document) => el.querySelector(s);
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MXN = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", maximumFractionDigits: 0 });

// Estado en memoria de la pantalla: rol del usuario, pestaña activa, catálogo de métodos de pago y filtros.
const estado = { rol: null, tab: "cobranza", metodos: [], filtroPagos: { periodo: "", cuarto: "" }, busquedaCuartos: "" };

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
function fechaCorta(f) { if (!f) return "—"; const [y, m, d] = String(f).split("-"); return `${+d} ${MESES[+m - 1]} ${y}`; }
function hoyISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
// El "periodo" de un cargo siempre es el día 1 del mes (así lo exige la base).
function primerDiaMesISO() { return hoyISO().slice(0, 8) + "01"; }

let tAviso;
function aviso(texto, malo = false) {
  const el = $("#aviso");
  el.textContent = texto;
  el.classList.toggle("mal", malo);
  el.classList.add("ver");
  clearTimeout(tAviso);
  tAviso = setTimeout(() => el.classList.remove("ver"), malo ? 6000 : 2800);
}
function falla(e) { console.error(e); aviso(e?.message || "Ocurrió un error", true); }

// Teléfono → formato de WhatsApp: 10 dígitos de México se les antepone el 52. Si no es válido, no hay botón.
function telefonoWA(tel) {
  const d = String(tel || "").replace(/\D/g, "");
  if (d.length === 10) return "52" + d;
  if (d.length === 12 && d.startsWith("52")) return d;
  return d.length >= 10 ? d : "";
}
// Arma el enlace wa.me con el mensaje de cobro. El total ya incluye el recargo vigente (lo calcula la base).
function enlaceWA(r) {
  const num = telefonoWA(r.telefono);
  if (!num) return "";
  const nombre = String(r.inquilino || "").split(" ")[0];
  const recargo = Number(r.recargo) > 0 ? ` (incluye recargo de ${dinero(r.recargo)})` : "";
  const msg = `Hola ${nombre}, te escribo para recordarte el pago de la renta del cuarto ${r.cuarto} de ${mesAnio(r.periodo)}. ` +
    `Total a la fecha: ${dinero(r.total_a_cobrar)}${recargo}. ¡Gracias!`;
  return `https://wa.me/${num}?text=${encodeURIComponent(msg)}`;
}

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
  $("#vista-login").hidden = false;
}
// Tras autenticarse se consulta el ROL en la tabla perfiles (función rol_actual).
// Un usuario que existe en Authentication pero NO tiene perfil activo no puede usar la app:
// se cierra su sesión. Así, el propietario controla quién entra.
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
  $("#rol-etiqueta").textContent = data;
  $("#vista-login").hidden = true;
  $("#vista-app").hidden = false;
  // Catálogo de métodos de pago (se usa en la ventana de registrar pago)
  const { data: mp } = await db.from("metodos_pago").select("nombre").order("nombre");
  estado.metodos = (mp || []).map((m) => m.nombre);
  irA(estado.tab);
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

// ---------- navegación ----------
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => irA(b.dataset.tab)));
// Cambia de pestaña y carga su contenido. Cualquier error de consulta se muestra como aviso rojo.
function irA(tab) {
  estado.tab = tab;
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("activa", b.dataset.tab === tab));
  const vistas = { cobranza: vistaCobranza, pagos: vistaPagos, cuartos: vistaCuartos, revision: vistaRevision };
  $("#contenido").innerHTML = '<p class="vacio">Cargando…</p>';
  vistas[tab]().catch(falla);
}

// ---------- 4. Cobranza del día ----------
// Fuente: vista v_cobranza (solo cargos SIN pago hasta el mes actual, ordenados por más días de atraso)
// y v_resumen_cobranza (indicadores del mes). Estados: "En gracia" (antes del día 15) y "Vencido"
// (desde el día 15, cuando empieza el recargo semanal). Los montos NO se calculan aquí.
async function vistaCobranza() {
  const [cob, res] = await Promise.all([
    db.from("v_cobranza").select("*"),
    db.from("v_resumen_cobranza").select("*").eq("periodo", primerDiaMesISO()).maybeSingle(),
  ]);
  if (cob.error) throw cob.error;
  const filas = cob.data || [];
  const r = res.data;
  const vencido = filas.filter((f) => f.estado === "Vencido");
  const totalVenc = vencido.reduce((s, f) => s + Number(f.total_a_cobrar), 0);
  const totalGracia = filas.filter((f) => f.estado !== "Vencido").reduce((s, f) => s + Number(f.total_a_cobrar), 0);
  const pct = r?.pct_cobranza != null ? Math.round(r.pct_cobranza * 100) : null;
  // Relevo en el mismo mes: un cuarto puede traer dos cargos del mismo periodo (uno por inquilino).
  // Se cuentan las filas por cuarto+periodo solo para mostrar el teléfono y distinguirlas; el cargo
  // se identifica SIEMPRE por pago_id.
  const porCuartoMes = {};
  filas.forEach((f) => { const k = f.cuarto + "|" + f.periodo; porCuartoMes[k] = (porCuartoMes[k] || 0) + 1; });

  let html = `<div class="kpis">
    <div class="kpi"><small>Vencido</small><b>${dinero(totalVenc)}</b><small>${vencido.length} cuarto(s)</small></div>
    <div class="kpi"><small>En gracia</small><b>${dinero(totalGracia)}</b><small>${filas.length - vencido.length} cuarto(s)</small></div>
    <div class="kpi" style="grid-column: span 2"><small>Cobranza de ${mesAnio(primerDiaMesISO())}</small>
      <b>${pct == null ? "—" : pct + "%"}</b>
      ${r ? `<small>${r.cuartos_cobrados} de ${r.cuartos_facturados} cuartos · ${dinero(r.renta_cobrada)} de ${dinero(r.renta_facturada)}</small>` : '<small>Sin cargos este mes todavía</small>'}
      <div class="barra-prog"><i style="width:${pct || 0}%"></i></div></div>
  </div>`;

  if (!filas.length) {
    html += '<p class="vacio">🎉 No hay pagos pendientes.</p>';
  } else {
    html += '<div class="lista">' + filas.map((f) => {
      const wa = enlaceWA(f);
      const vence = f.estado === "Vencido"
        ? `Próximo recargo en ${f.proximo_recargo_en_dias} día(s)`
        : `Le quedan ${f.proximo_recargo_en_dias} día(s) de gracia`;
      const relevo = porCuartoMes[f.cuarto + "|" + f.periodo] > 1;
      return `<article class="tarjeta">
        <div class="fila"><div><strong>${esc(f.cuarto)}</strong> · ${esc(f.inquilino)}<br>
          ${relevo ? `<span class="suave">Tel. ${esc(f.telefono || "—")} · Relevo: otro cargo del mismo mes</span><br>` : ""}
          <span class="suave">${mesAnio(f.periodo)} · ${f.dias} días</span></div>
          <div class="monto">${dinero(f.total_a_cobrar)}</div></div>
        <div class="fila"><span class="etq ${f.estado === "Vencido" ? "mal" : "aviso"}">${esc(f.estado)}</span>
          <span class="suave">${Number(f.recargo) > 0 ? "Recargo " + dinero(f.recargo) + " · " : ""}${vence}</span></div>
        <div class="acciones">
          <button class="btn primario" data-pagar="${esc(f.pago_id)}">Registrar pago</button>
          ${wa ? `<a class="btn wa" href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : '<span class="suave">Sin teléfono</span>'}
        </div></article>`;
    }).join("") + "</div>";
  }
  $("#contenido").innerHTML = html;
  $("#contenido").querySelectorAll("[data-pagar]").forEach((b) => b.addEventListener("click", () => {
    // El cargo se busca por pago_id (no por cuarto+periodo: con relevo habría dos).
    const f = filas.find((x) => String(x.pago_id) === b.dataset.pagar);
    modalPago(f);
  }));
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
  const opciones = estado.metodos.map((n) => `<option>${esc(n)}</option>`).join("");
  m.innerHTML = `<form method="dialog" id="form-pago">
    <h2>Registrar pago</h2>
    <p class="suave">${esc(f.cuarto)} · ${esc(f.inquilino)} · ${mesAnio(f.periodo)}</p>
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
    const { error } = await db.rpc("registrar_pago", {
      p_cuarto: f.cuarto, p_periodo: f.periodo, p_fecha: $("#pago-fecha").value, p_metodo: $("#pago-metodo").value,
      p_pago_id: f.pago_id,
    });
    ok.disabled = false;
    if (error) return falla(error);
    m.close();
    aviso(`Pago de ${f.cuarto} registrado`);
    irA(estado.tab);
  };
}

// ---------- 6a. Pagos (consulta por mes) ----------
// Fuente: v_pagos. Un pago "🔒 Cerrado" es historial fijo: ya no cambia aunque cambien rentas o inquilinos.
// Si el cargo está pendiente, el total mostrado se recalcula con la fecha de HOY (recargo en curso).
async function vistaPagos() {
  const { data: periodos, error: e1 } = await db.from("v_pagos").select("periodo").order("periodo", { ascending: false });
  if (e1) throw e1;
  const lista = [...new Set((periodos || []).map((p) => p.periodo))];
  if (!estado.filtroPagos.periodo) estado.filtroPagos.periodo = lista.includes(primerDiaMesISO()) ? primerDiaMesISO() : (lista[0] || "");
  const per = estado.filtroPagos.periodo;
  let filas = [];
  if (per) {
    const { data, error } = await db.from("v_pagos").select("*").eq("periodo", per).order("cuarto");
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
    const { data: est, error: e2 } = await db.from("v_estancias").select("estancia_id,telefono").in("estancia_id", idsRelevo);
    if (e2) throw e2;
    (est || []).forEach((x) => { telPorEstancia[x.estancia_id] = x.telefono; });
  }

  $("#contenido").innerHTML = `
    <div class="filtros">
      <label>Mes <select id="f-periodo">${lista.map((p) => `<option value="${p}" ${p === per ? "selected" : ""}>${mesAnio(p)}</option>`).join("")}</select></label>
      <label>Buscar <input id="f-cuarto" placeholder="Cuarto o nombre" value="${esc(estado.filtroPagos.cuarto)}"></label>
    </div>
    <p class="suave" style="margin-top:10px">${filas.length} cuarto(s) · cobrado ${dinero(pagado)}</p>
    <div class="lista">${filas.map((f) => {
      const pend = f.estado === "Debe";
      const relevo = porCuarto[f.cuarto] > 1;
      const tag = f.cerrado ? '<span class="etq info">🔒 Cerrado</span>' : pend ? '<span class="etq mal">Debe</span>' : '<span class="etq ok">Pagado</span>';
      return `<article class="tarjeta">
        <div class="fila"><div><strong>${esc(f.cuarto)}</strong> · ${esc(f.inquilino_nombre)}<br>
          ${relevo ? `<span class="suave">Tel. ${esc(telPorEstancia[f.estancia_id] || "—")} · Relevo: otro cargo del mismo mes</span><br>` : ""}
          <span class="suave">${pend ? "Sin pago · " + f.dias + " días" : "Pagó el " + fechaCorta(f.fecha_pago) + " · " + esc(f.metodo || "")}</span></div>
          <div style="text-align:right"><div class="monto">${dinero(f.total_actual)}</div>${tag}</div></div>
        ${Number(f.recargo_actual) > 0 || Number(f.descuento_actual) > 0 ? `<p class="suave" style="margin:6px 0 0">Renta ${dinero(f.renta)}${Number(f.recargo_actual) > 0 ? " + recargo " + dinero(f.recargo_actual) : ""}${Number(f.descuento_actual) > 0 ? " − descuento " + dinero(f.descuento_actual) : ""}</p>` : ""}
        ${pend ? `<div class="acciones"><button class="btn primario" data-pg="${esc(f.id)}">Registrar pago</button></div>` : ""}
      </article>`;
    }).join("") || '<p class="vacio">Sin registros.</p>'}</div>`;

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
}

// ---------- 6b. Cuartos e inquilinos ----------
// Fuente: v_vigencia_actual. La ocupación NO es un dato capturado: sale de la vigencia (renta + inquilino)
// que cubre el mes actual. Sin vigencia vigente el cuarto aparece como "Vacío".
async function vistaCuartos() {
  const { data, error } = await db.from("v_vigencia_actual").select("*").order("cuarto");
  if (error) throw error;
  const q = estado.busquedaCuartos.trim().toLowerCase();
  const filas = (data || []).filter((c) => !q || c.cuarto.toLowerCase().includes(q) || String(c.inquilino || "").toLowerCase().includes(q));
  const ocupados = (data || []).filter((c) => c.estado === "Activo");
  const renta = ocupados.reduce((s, c) => s + Number(c.total || 0), 0);

  $("#contenido").innerHTML = `
    <div class="kpis">
      <div class="kpi"><small>Ocupados</small><b>${ocupados.length} / ${(data || []).length}</b></div>
      <div class="kpi"><small>Renta mensual</small><b>${dinero(renta)}</b></div>
    </div>
    <label>Buscar <input id="b-cuartos" placeholder="Cuarto o nombre" value="${esc(estado.busquedaCuartos)}"></label>
    <div class="lista">${filas.map((c) => `
      <article class="tarjeta" data-c="${esc(c.cuarto)}" style="cursor:pointer">
        <div class="fila"><div><strong>${esc(c.cuarto)}</strong> · ${esc(c.inquilino || "Vacío")}<br>
          <span class="suave">Medidor ${esc(c.medidor || "—")}${c.inicio_estancia ? " · desde " + fechaCorta(c.inicio_estancia) : ""}${c.fin_estancia ? " · Salió el " + fechaCorta(c.fin_estancia) : ""}</span></div>
          <div style="text-align:right"><div class="monto">${c.total != null ? dinero(c.total) : "—"}</div>
          <span class="etq ${c.estado === "Activo" ? "ok" : "aviso"}">${c.estado === "Activo" ? "Ocupado" : "Vacío"}</span></div></div>
      </article>`).join("") || '<p class="vacio">Sin resultados.</p>'}</div>`;

  $("#b-cuartos").oninput = (e) => {
    estado.busquedaCuartos = e.target.value;
    clearTimeout(vistaCuartos._t);
    vistaCuartos._t = setTimeout(() => irA("cuartos"), 350);
  };
  $("#contenido").querySelectorAll("[data-c]").forEach((a) => a.addEventListener("click", () => detalleCuarto(filas.find((x) => x.cuarto === a.dataset.c))));
}

async function detalleCuarto(c) {
  const { data: pagos, error } = await db.from("v_pagos").select("periodo,renta,fecha_pago,estado,total_actual,cerrado").eq("cuarto", c.cuarto).order("periodo", { ascending: false });
  if (error) return falla(error);
  const m = $("#modal");
  const num = telefonoWA(c.telefono);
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
      <button class="btn" id="det-cerrar" type="button">Cerrar</button></div>`;
  m.showModal();
  $("#det-cerrar").onclick = () => m.close();
}

// ---------- 6c. Revisión ----------
// Fuente: v_revision (controles automáticos). Tipos: Error (algo está mal), Aviso (requiere atención),
// Info (solo informativo; no cuenta como pendiente). Un resultado de 0 significa ✅.
// Botón "Generar cargos": solo aparece si hay cuartos con vigencia sin cargo este mes; llama a
// generar_cargos, que crea los cargos faltantes SIN duplicar los existentes.
async function vistaRevision() {
  const { data, error } = await db.from("v_revision").select("*").order("n");
  if (error) throw error;
  const sinCargoMes = (data || []).find((r) => r.n === 4);
  const pendientes = (data || []).filter((r) => Number(r.resultado) > 0 && r.tipo !== "Info").length;
  $("#contenido").innerHTML = `
    <div class="kpi"><small>Controles automáticos</small><b>${pendientes === 0 ? "✅ Todo en orden" : "⚠ " + pendientes + " por atender"}</b></div>
    <div class="lista">${(data || []).map((r) => {
      const ok = Number(r.resultado) === 0;
      const cls = ok ? "ok" : r.tipo === "Error" ? "mal" : r.tipo === "Aviso" ? "aviso" : "info";
      return `<article class="tarjeta"><div class="fila"><div>${esc(r.control)}<br><span class="suave">${esc(r.hoja)} · ${esc(r.tipo)}</span></div>
        <div style="text-align:right"><b>${r.resultado}</b><br><span class="etq ${cls}">${esc(r.estado)}</span></div></div></article>`;
    }).join("")}</div>
    ${sinCargoMes && Number(sinCargoMes.resultado) > 0 ? `<div class="acciones"><button class="btn primario" id="gen-cargos">Generar cargos de ${mesAnio(primerDiaMesISO())}</button></div>` : ""}`;
  const g = $("#gen-cargos");
  if (g) g.onclick = async () => {
    g.disabled = true;
    const { data: n, error: err } = await db.rpc("generar_cargos", { p_periodo: primerDiaMesISO() });
    g.disabled = false;
    if (err) return falla(err);
    aviso(`${n} cargo(s) generado(s)`);
    irA("revision");
  };
}

iniciar();
