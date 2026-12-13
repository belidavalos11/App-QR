import { db } from "./firebase-config.js";
import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ==========================================
// CONFIGURACIÓN
// ==========================================
const ADMIN_PIN = "1234";
const SESSION_KEY = "patogym_admin_unlocked";
const COLLECTION_NAME = "invitados";

// ==========================================
// ESTADO EN MEMORIA
// ==========================================
let invitados = [];
let unsubscribeSnapshot = null;
let currentQrGuest = null;

// ==========================================
// ELEMENTOS DEL DOM
// ==========================================
const pinModal = document.getElementById("pin-modal");
const pinForm = document.getElementById("pin-form");
const pinInput = document.getElementById("pin-input");
const pinError = document.getElementById("pin-error");
const adminApp = document.getElementById("admin-app");
const btnLock = document.getElementById("btn-lock");

const btnMenuOpen = document.getElementById("btn-menu-open");
const btnMenuClose = document.getElementById("btn-menu-close");
const menuDrawer = document.getElementById("menu-drawer");
const menuBackdrop = document.getElementById("menu-backdrop");
const menuLinks = document.querySelectorAll("[data-menu-link]");

const statTotal = document.getElementById("stat-total");
const statIngresados = document.getElementById("stat-ingresados");
const statPendientes = document.getElementById("stat-pendientes");
const badgeListaCount = document.getElementById("badge-lista-count");

const accordionTriggers = document.querySelectorAll("[data-accordion-trigger]");

const fileInput = document.getElementById("file-input");
const btnImport = document.getElementById("btn-import");
const importFeedback = document.getElementById("import-feedback");

const manualForm = document.getElementById("manual-form");
const inputNombre = document.getElementById("input-nombre");
const inputApellido = document.getElementById("input-apellido");
const inputDni = document.getElementById("input-dni");
const btnAddManual = document.getElementById("btn-add-manual");
const manualFeedback = document.getElementById("manual-feedback");

const searchInput = document.getElementById("search-input");
const guestsTableBody = document.getElementById("guests-table-body");
const guestsCardsContainer = document.getElementById("guests-cards-container");

const qrModal = document.getElementById("qr-modal");
const qrModalSubtitle = document.getElementById("qr-modal-subtitle");
const qrCanvas = document.getElementById("qr-canvas");
const btnDownloadQr = document.getElementById("btn-download-qr");
const btnCloseQr = document.getElementById("btn-close-qr");
const btnCloseQrFooter = document.getElementById("btn-close-qr-footer");

// ==========================================
// UTILIDADES
// ==========================================
function normalizeDni(value) {
  return String(value ?? "").trim().replace(/[.\s-]/g, "");
}

function normalizeHeader(header) {
  return String(header ?? "")
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatTime(timestamp) {
  if (!timestamp) return "";
  const date = typeof timestamp.toDate === "function" ? timestamp.toDate() : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
}

function showFeedback(el, message, type = "info") {
  el.textContent = message;
  el.classList.remove(
    "hidden",
    "bg-emerald-50", "text-emerald-800", "border", "border-emerald-200",
    "bg-red-50", "text-red-700", "border-red-200",
    "bg-amber-50", "text-amber-800", "border-amber-200",
    "bg-slate-100", "text-slate-700", "border-slate-200"
  );
  el.classList.add("border");
  if (type === "success") {
    el.classList.add("bg-emerald-50", "text-emerald-800", "border-emerald-200");
  } else if (type === "error") {
    el.classList.add("bg-red-50", "text-red-700", "border-red-200");
  } else if (type === "warning") {
    el.classList.add("bg-amber-50", "text-amber-800", "border-amber-200");
  } else {
    el.classList.add("bg-slate-100", "text-slate-700", "border-slate-200");
  }
}

function getExistingDniSet() {
  return new Set(invitados.map((g) => normalizeDni(g.dni)));
}

// ==========================================
// ACCESO CON PIN
// ==========================================
function unlockAdmin() {
  sessionStorage.setItem(SESSION_KEY, "true");
  pinModal.classList.add("hidden");
  adminApp.classList.remove("hidden");
  pinError.classList.add("hidden");
  pinInput.value = "";
  startRealtimeListener();
}

function lockAdmin() {
  sessionStorage.removeItem(SESSION_KEY);
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  adminApp.classList.add("hidden");
  pinModal.classList.remove("hidden");
  pinInput.value = "";
  pinInput.focus();
}

pinForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (pinInput.value.trim() === ADMIN_PIN) {
    unlockAdmin();
  } else {
    pinError.classList.remove("hidden");
    pinInput.value = "";
    pinInput.focus();
  }
});

btnLock.addEventListener("click", () => {
  closeMenu();
  lockAdmin();
});

// ==========================================
// MENÚ HAMBURGUESA (DRAWER)
// ==========================================
function openMenu() {
  menuDrawer.classList.remove("hidden");
  btnMenuOpen.setAttribute("aria-expanded", "true");
  document.body.classList.add("overflow-hidden");
}

function closeMenu() {
  menuDrawer.classList.add("hidden");
  btnMenuOpen.setAttribute("aria-expanded", "false");
  document.body.classList.remove("overflow-hidden");
}

btnMenuOpen.addEventListener("click", openMenu);
btnMenuClose.addEventListener("click", closeMenu);
menuBackdrop.addEventListener("click", closeMenu);
menuLinks.forEach((link) => {
  link.addEventListener("click", () => {
    closeMenu();
    const targetKey = link.dataset.openAccordion;
    if (targetKey) {
      openAccordion(targetKey, true);
    }
  });
});

// ==========================================
// SECCIONES DESPLEGABLES (ACORDEÓN)
// ==========================================
function setAccordionState(key, isOpen) {
  const trigger = document.querySelector(`[data-accordion-trigger="${key}"]`);
  const panel = document.querySelector(`[data-accordion-panel="${key}"]`);
  const chevron = document.querySelector(`[data-accordion-chevron="${key}"]`);
  if (!trigger || !panel) return;

  trigger.setAttribute("aria-expanded", String(isOpen));
  panel.classList.toggle("hidden", !isOpen);
  if (chevron) {
    chevron.classList.toggle("rotate-180", isOpen);
  }
}

function openAccordion(key, forceOpen = false) {
  const panel = document.querySelector(`[data-accordion-panel="${key}"]`);
  if (!panel) return;

  const isCurrentlyOpen = !panel.classList.contains("hidden");
  const shouldOpen = forceOpen ? true : !isCurrentlyOpen;

  // Cerrar las demás secciones para mantener la pantalla limpia
  accordionTriggers.forEach((btn) => {
    const otherKey = btn.dataset.accordionTrigger;
    if (otherKey !== key) {
      setAccordionState(otherKey, false);
    }
  });

  setAccordionState(key, shouldOpen);
}

accordionTriggers.forEach((btn) => {
  btn.addEventListener("click", () => {
    openAccordion(btn.dataset.accordionTrigger);
  });
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !menuDrawer.classList.contains("hidden")) {
    closeMenu();
  }
});

// Verificar sesión al cargar
if (sessionStorage.getItem(SESSION_KEY) === "true") {
  unlockAdmin();
} else {
  pinInput.focus();
}

// ==========================================
// ESCUCHA EN TIEMPO REAL (FIRESTORE)
// ==========================================
function startRealtimeListener() {
  if (unsubscribeSnapshot) return;

  const colRef = collection(db, COLLECTION_NAME);
  unsubscribeSnapshot = onSnapshot(
    colRef,
    (snapshot) => {
      invitados = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

      // Ordenar por fecha de creación descendente (los más nuevos primero)
      invitados.sort((a, b) => {
        const timeA = a.creadoEn?.toMillis ? a.creadoEn.toMillis() : 0;
        const timeB = b.creadoEn?.toMillis ? b.creadoEn.toMillis() : 0;
        if (timeB !== timeA) return timeB - timeA;
        return `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`, "es");
      });

      updateCounters();
      renderGuests();
    },
    (error) => {
      console.error("Error al escuchar invitados:", error);
      guestsTableBody.innerHTML = `<tr><td colspan="4" class="py-10 text-center text-red-600">Error de conexión con Firestore. Revisá las reglas de seguridad.</td></tr>`;
      guestsCardsContainer.innerHTML = `<div class="py-10 text-center text-red-600 text-sm px-4">Error de conexión con Firestore. Revisá las reglas de seguridad.</div>`;
    }
  );
}

function updateCounters() {
  const total = invitados.length;
  const ingresados = invitados.filter((g) => g.estado === "ingresado").length;
  const pendientes = total - ingresados;

  statTotal.textContent = total;
  statIngresados.textContent = ingresados;
  statPendientes.textContent = pendientes;
  if (badgeListaCount) badgeListaCount.textContent = total;
}

// ==========================================
// RENDERIZADO Y BÚSQUEDA
// ==========================================
function getFilteredGuests() {
  const term = searchInput.value.trim().toLowerCase();
  if (!term) return invitados;

  const normalizedTermDni = normalizeDni(term);
  return invitados.filter((g) => {
    const fullName = `${g.nombre ?? ""} ${g.apellido ?? ""}`.toLowerCase();
    const reversedName = `${g.apellido ?? ""} ${g.nombre ?? ""}`.toLowerCase();
    const dniStr = String(g.dni ?? "").toLowerCase();
    const dniNorm = normalizeDni(g.dni);

    return (
      fullName.includes(term) ||
      reversedName.includes(term) ||
      dniStr.includes(term) ||
      (normalizedTermDni && dniNorm.includes(normalizedTermDni))
    );
  });
}

function renderStatusBadge(guest) {
  if (guest.estado === "ingresado") {
    const hora = formatTime(guest.fechaIngreso);
    return `
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800">
        <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
        Ingresó${hora ? ` · ${escapeHtml(hora)}` : ""}
      </span>
    `;
  }
  return `
    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
      <span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span>
      Pendiente
    </span>
  `;
}

function renderGuests() {
  const filtered = getFilteredGuests();

  if (filtered.length === 0) {
    const emptyMsg = invitados.length === 0
      ? "Todavía no hay invitados cargados."
      : "No se encontraron invitados para esa búsqueda.";
    guestsTableBody.innerHTML = `<tr><td colspan="4" class="py-10 text-center text-slate-400">${emptyMsg}</td></tr>`;
    guestsCardsContainer.innerHTML = `<div class="py-10 text-center text-slate-400 text-sm px-4">${emptyMsg}</div>`;
    return;
  }

  // Tabla Desktop
  guestsTableBody.innerHTML = filtered
    .map((g) => {
      const nombreCompleto = `${escapeHtml(g.nombre)} ${escapeHtml(g.apellido)}`;
      const dniEsc = escapeHtml(g.dni);
      const tokenEsc = escapeHtml(g.token || g.id);
      return `
        <tr class="hover:bg-slate-50/80 transition">
          <td class="py-3.5 px-5 font-medium text-slate-900">${nombreCompleto}</td>
          <td class="py-3.5 px-5 text-slate-600 font-mono">${dniEsc}</td>
          <td class="py-3.5 px-5">${renderStatusBadge(g)}</td>
          <td class="py-3.5 px-5 text-right space-x-2 whitespace-nowrap">
            <button
              type="button"
              data-action="qr"
              data-token="${tokenEsc}"
              class="inline-flex items-center gap-1.5 bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs px-3 py-1.5 rounded-lg transition cursor-pointer"
            >
              Ver / Descargar QR
            </button>
            <button
              type="button"
              data-action="delete"
              data-token="${tokenEsc}"
              class="inline-flex items-center bg-red-50 hover:bg-red-100 text-red-700 font-semibold text-xs px-3 py-1.5 rounded-lg transition cursor-pointer"
            >
              Eliminar
            </button>
          </td>
        </tr>
      `;
    })
    .join("");

  // Tarjetas Mobile
  guestsCardsContainer.innerHTML = filtered
    .map((g) => {
      const nombreCompleto = `${escapeHtml(g.nombre)} ${escapeHtml(g.apellido)}`;
      const dniEsc = escapeHtml(g.dni);
      const tokenEsc = escapeHtml(g.token || g.id);
      return `
        <div class="p-4 space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="font-semibold text-slate-900">${nombreCompleto}</p>
              <p class="text-xs text-slate-500 font-mono mt-0.5">DNI: ${dniEsc}</p>
            </div>
            <div>${renderStatusBadge(g)}</div>
          </div>
          <div class="flex gap-2">
            <button
              type="button"
              data-action="qr"
              data-token="${tokenEsc}"
              class="flex-1 bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs py-2 px-3 rounded-lg transition cursor-pointer"
            >
              Ver / Descargar QR
            </button>
            <button
              type="button"
              data-action="delete"
              data-token="${tokenEsc}"
              class="bg-red-50 hover:bg-red-100 text-red-700 font-semibold text-xs py-2 px-3 rounded-lg transition cursor-pointer"
            >
              Eliminar
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

searchInput.addEventListener("input", renderGuests);

// Delegación de eventos para botones QR y Eliminar
function handleListClick(e) {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;

  const action = btn.dataset.action;
  const token = btn.dataset.token;
  const guest = invitados.find((g) => (g.token || g.id) === token);
  if (!guest) return;

  if (action === "qr") {
    openQrModal(guest);
  } else if (action === "delete") {
    deleteGuest(guest);
  }
}

guestsTableBody.addEventListener("click", handleListClick);
guestsCardsContainer.addEventListener("click", handleListClick);

// ==========================================
// CARGA INDIVIDUAL MANUAL
// ==========================================
manualForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  const nombre = inputNombre.value.trim();
  const apellido = inputApellido.value.trim();
  const dniRaw = inputDni.value.trim();
  const dniNorm = normalizeDni(dniRaw);

  if (!nombre || !apellido || !dniNorm) {
    showFeedback(manualFeedback, "Completá Nombre, Apellido y DNI.", "error");
    return;
  }

  const existingDnis = getExistingDniSet();
  if (existingDnis.has(dniNorm)) {
    showFeedback(manualFeedback, `El DNI ${dniNorm} ya está registrado.`, "warning");
    return;
  }

  btnAddManual.disabled = true;
  btnAddManual.textContent = "Guardando...";

  try {
    const token = crypto.randomUUID();
    const docRef = doc(db, COLLECTION_NAME, token);

    await setDoc(docRef, {
      nombre,
      apellido,
      dni: dniNorm,
      token,
      estado: "pendiente",
      fechaIngreso: null,
      creadoEn: serverTimestamp()
    });

    manualForm.reset();
    showFeedback(manualFeedback, `Se agregó a ${nombre} ${apellido} (DNI ${dniNorm}).`, "success");
    inputNombre.focus();
  } catch (err) {
    console.error("Error al agregar invitado:", err);
    showFeedback(manualFeedback, "Error al guardar en Firestore.", "error");
  } finally {
    btnAddManual.disabled = false;
    btnAddManual.textContent = "Agregar";
  }
});

// ==========================================
// IMPORTACIÓN MASIVA DESDE EXCEL / CSV
// ==========================================
btnImport.addEventListener("click", async () => {
  const file = fileInput.files?.[0];
  if (!file) {
    showFeedback(importFeedback, "Seleccioná primero un archivo .xlsx, .xls o .csv.", "warning");
    return;
  }

  btnImport.disabled = true;
  btnImport.textContent = "Procesando...";
  showFeedback(importFeedback, "Leyendo archivo...", "info");

  try {
    const buffer = await file.arrayBuffer();
    const workbook = window.XLSX.read(buffer, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error("El archivo no contiene hojas válidas.");
    }

    const sheet = workbook.Sheets[firstSheetName];
    const rows = window.XLSX.utils.sheet_to_json(sheet, { defval: "" });

    if (rows.length === 0) {
      showFeedback(importFeedback, "El archivo está vacío.", "warning");
      return;
    }

    const existingDnis = getExistingDniSet();
    const seenInFile = new Set();
    const nuevos = [];
    let duplicados = 0;

    for (const row of rows) {
      // Mapear encabezados ignorando mayúsculas, espacios y tildes
      const normalizedRow = {};
      for (const [key, val] of Object.entries(row)) {
        normalizedRow[normalizeHeader(key)] = val;
      }

      const nombre = String(normalizedRow["NOMBRE"] ?? "").trim();
      const apellido = String(normalizedRow["APELLIDO"] ?? "").trim();
      const dniNorm = normalizeDni(normalizedRow["DNI"]);

      // Ignorar filas completamente vacías o sin DNI
      if (!dniNorm && !nombre && !apellido) continue;
      if (!dniNorm) continue;

      if (existingDnis.has(dniNorm) || seenInFile.has(dniNorm)) {
        duplicados++;
        continue;
      }

      seenInFile.add(dniNorm);
      const token = crypto.randomUUID();
      nuevos.push({
        nombre: nombre || "-",
        apellido: apellido || "-",
        dni: dniNorm,
        token,
        estado: "pendiente",
        fechaIngreso: null,
        creadoEn: serverTimestamp()
      });
    }

    // Guardar en lotes (máximo 450 por batch para respetar el límite de 500 de Firestore)
    const BATCH_SIZE = 450;
    for (let i = 0; i < nuevos.length; i += BATCH_SIZE) {
      const chunk = nuevos.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      for (const guest of chunk) {
        const docRef = doc(db, COLLECTION_NAME, guest.token);
        batch.set(docRef, guest);
      }
      await batch.commit();
    }

    const msgType = nuevos.length > 0 ? "success" : "warning";
    showFeedback(
      importFeedback,
      `Se agregaron ${nuevos.length} nuevos, se omitieron ${duplicados} duplicados.`,
      msgType
    );
    fileInput.value = "";
  } catch (err) {
    console.error("Error importando archivo:", err);
    showFeedback(importFeedback, `Error al importar: ${err.message}`, "error");
  } finally {
    btnImport.disabled = false;
    btnImport.textContent = "Importar";
  }
});

// ==========================================
// ELIMINAR INVITADO
// ==========================================
async function deleteGuest(guest) {
  const confirmed = window.confirm(
    `¿Eliminar a ${guest.nombre} ${guest.apellido} (DNI ${guest.dni})?\nSu QR dejará de ser válido inmediatamente.`
  );
  if (!confirmed) return;

  try {
    await deleteDoc(doc(db, COLLECTION_NAME, guest.token || guest.id));
  } catch (err) {
    console.error("Error al eliminar invitado:", err);
    alert("No se pudo eliminar el invitado. Revisá tu conexión.");
  }
}

// ==========================================
// MODAL Y GENERACIÓN DE QR EN CANVAS
// ==========================================
async function openQrModal(guest) {
  currentQrGuest = guest;
  const labelText = `${guest.nombre} ${guest.apellido} - ${guest.dni}`;
  qrModalSubtitle.textContent = labelText;

  const qrSize = 320;
  const paddingX = 28;
  const paddingTop = 24;
  const textAreaHeight = 64;

  const canvasWidth = qrSize + paddingX * 2;
  const canvasHeight = paddingTop + qrSize + textAreaHeight;

  qrCanvas.width = canvasWidth;
  qrCanvas.height = canvasHeight;

  const ctx = qrCanvas.getContext("2d");

  // Fondo blanco completo
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvasWidth, canvasHeight);

  // Generar QR conteniendo ÚNICAMENTE el token en un canvas auxiliar
  const offscreen = document.createElement("canvas");
  await window.QRCode.toCanvas(offscreen, guest.token || guest.id, {
    width: qrSize,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#000000",
      light: "#ffffff"
    }
  });

  ctx.drawImage(offscreen, paddingX, paddingTop, qrSize, qrSize);

  // Imprimir texto "Nombre Apellido - DNI" debajo del QR ajustando tamaño si es largo
  ctx.fillStyle = "#0f172a";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  const maxTextWidth = canvasWidth - 32;
  let fontSize = 18;
  ctx.font = `bold ${fontSize}px system-ui, -apple-system, sans-serif`;
  while (ctx.measureText(labelText).width > maxTextWidth && fontSize > 11) {
    fontSize -= 1;
    ctx.font = `bold ${fontSize}px system-ui, -apple-system, sans-serif`;
  }

  ctx.fillText(labelText, canvasWidth / 2, paddingTop + qrSize + textAreaHeight / 2);

  qrModal.classList.remove("hidden");
  qrModal.classList.add("flex");
}

function closeQrModal() {
  qrModal.classList.add("hidden");
  qrModal.classList.remove("flex");
  currentQrGuest = null;
}

btnDownloadQr.addEventListener("click", () => {
  if (!currentQrGuest) return;
  const safeName = `${currentQrGuest.nombre}_${currentQrGuest.apellido}_${currentQrGuest.dni}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_");

  const link = document.createElement("a");
  link.download = `QR_${safeName}.png`;
  link.href = qrCanvas.toDataURL("image/png");
  link.click();
});

btnCloseQr.addEventListener("click", closeQrModal);
btnCloseQrFooter.addEventListener("click", closeQrModal);
qrModal.addEventListener("click", (e) => {
  if (e.target === qrModal) closeQrModal();
});
