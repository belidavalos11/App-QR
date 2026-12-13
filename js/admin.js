import { db } from "./firebase-config.js";
import {
  INVITATIONS_COLLECTION,
  TICKET_REQUESTS_COLLECTION,
  USERS_COLLECTION,
  initAuthGuard,
  isBootstrapSuperAdmin,
  logout
} from "./auth.js";
import {
  downloadTicketCanvas,
  renderTicketCanvas,
  shareTicketToWhatsApp
} from "./ticket-renderer.js";
import { initThemeToggle } from "./theme.js";
import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ==========================================
// CONFIGURACIÓN Y ESTADO
// ==========================================
const COLLECTION_NAME = "invitados";

initThemeToggle();

let invitados = [];
let usuarios = [];
let invitaciones = [];
let solicitudesEntradas = [];
let unsubscribeGuests = null;
let unsubscribeUsers = null;
let unsubscribeInvitations = null;
let unsubscribeTicketRequests = null;
let currentQrGuest = null;
let currentUser = null;
let currentIsSuperAdmin = false;

// ==========================================
// ELEMENTOS DEL DOM
// ==========================================
const adminApp = document.getElementById("admin-app");
const btnLogout = document.getElementById("btn-logout");
const headerGreeting = document.getElementById("header-greeting");

const userAvatar = document.getElementById("user-avatar");
const userName = document.getElementById("user-name");
const userEmail = document.getElementById("user-email");
const userRoleBadge = document.getElementById("user-role-badge");

const btnMenuOpen = document.getElementById("btn-menu-open");
const btnMenuClose = document.getElementById("btn-menu-close");
const menuDrawer = document.getElementById("menu-drawer");
const menuBackdrop = document.getElementById("menu-backdrop");
const menuLinks = document.querySelectorAll("[data-menu-link]");
const menuPendingDot = document.getElementById("menu-pending-dot");
const menuPendingBadge = document.getElementById("menu-pending-badge");

const superAdminOnlyEls = document.querySelectorAll("[data-superadmin-only]");
const listaSubtitle = document.getElementById("lista-subtitle");

const statTotal = document.getElementById("stat-total");
const statIngresados = document.getElementById("stat-ingresados");
const statPendientes = document.getElementById("stat-pendientes");
const badgeListaCount = document.getElementById("badge-lista-count");
const badgePendingUsers = document.getElementById("badge-pending-users");

const accordionTriggers = document.querySelectorAll("[data-accordion-trigger]");

const fileInput = document.getElementById("file-input");
const btnImport = document.getElementById("btn-import");
const btnExportExcel = document.getElementById("btn-export-excel");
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
const usersListContainer = document.getElementById("users-list-container");

const inviteUserForm = document.getElementById("invite-user-form");
const inviteEmailInput = document.getElementById("invite-email-input");
const inviteApodoInput = document.getElementById("invite-apodo-input");
const inviteRoleSelect = document.getElementById("invite-role-select");
const btnSendInvite = document.getElementById("btn-send-invite");
const inviteFeedback = document.getElementById("invite-feedback");
const invitationsListWrapper = document.getElementById("invitations-list-wrapper");
const invitationsListContainer = document.getElementById("invitations-list-container");

const btnCopyGuestLink = document.getElementById("btn-copy-guest-link");
const btnWaGuestLink = document.getElementById("btn-wa-guest-link");
const badgeTicketRequests = document.getElementById("badge-ticket-requests");
const ticketRequestsContainer = document.getElementById("ticket-requests-container");

const qrModal = document.getElementById("qr-modal");
const qrModalSubtitle = document.getElementById("qr-modal-subtitle");
const qrCanvas = document.getElementById("qr-canvas");
const btnShareQrWa = document.getElementById("btn-share-qr-wa");
const btnDownloadQr = document.getElementById("btn-download-qr");
const btnCloseQr = document.getElementById("btn-close-qr");
const btnCloseQrFooter = document.getElementById("btn-close-qr-footer");
const qrShareHint = document.getElementById("qr-share-hint");

const finishSliderTrack = document.getElementById("finish-slider-track");
const finishSliderFill = document.getElementById("finish-slider-fill");
const finishSliderLabel = document.getElementById("finish-slider-label");
const finishSliderThumb = document.getElementById("finish-slider-thumb");
const finishFeedback = document.getElementById("finish-feedback");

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

btnLogout.addEventListener("click", async () => {
  closeMenu();
  await logout();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !menuDrawer.classList.contains("hidden")) {
    closeMenu();
  }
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

// ==========================================
// AUTENTICACIÓN CON GOOGLE Y ROLES
// ==========================================
function applyRoleVisibility(isSuperAdmin) {
  superAdminOnlyEls.forEach((el) => {
    el.classList.toggle("hidden", !isSuperAdmin);
  });

  listaSubtitle.textContent = isSuperAdmin
    ? "Buscar, ver QR o eliminar"
    : "Buscar y consultar invitados";

  userRoleBadge.textContent = isSuperAdmin ? "Super Admin" : "Admin";
  userRoleBadge.className = isSuperAdmin
    ? "inline-block mt-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
    : "inline-block mt-1 text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300";
}

function stopRealtimeListeners() {
  if (unsubscribeGuests) {
    unsubscribeGuests();
    unsubscribeGuests = null;
  }
  if (unsubscribeUsers) {
    unsubscribeUsers();
    unsubscribeUsers = null;
  }
  if (unsubscribeInvitations) {
    unsubscribeInvitations();
    unsubscribeInvitations = null;
  }
  if (unsubscribeTicketRequests) {
    unsubscribeTicketRequests();
    unsubscribeTicketRequests = null;
  }
}

initAuthGuard({
  onAuthorized({ user, profile, isSuperAdmin }) {
    currentUser = user;
    currentIsSuperAdmin = isSuperAdmin;

    userName.textContent = profile.apodo || profile.nombre || user.displayName || "Usuario";
    userEmail.textContent = user.email || "";

    const displayApodo =
      String(profile.apodo ?? "").trim() ||
      String(profile.nombre || user.displayName || "").trim().split(/\s+/)[0];
    if (displayApodo) {
      headerGreeting.textContent = `¡Hola ${displayApodo}!`;
      headerGreeting.classList.remove("hidden");
    } else {
      headerGreeting.classList.add("hidden");
    }
    if (user.photoURL) {
      userAvatar.src = user.photoURL;
      userAvatar.classList.remove("hidden");
    } else {
      userAvatar.classList.add("hidden");
    }

    applyRoleVisibility(isSuperAdmin);
    adminApp.classList.remove("hidden");

    startGuestsListener();
    if (isSuperAdmin) {
      startUsersListener();
      startInvitationsListener();
      startTicketRequestsListener();
      setupGuestInviteLinks();
    } else {
      if (unsubscribeUsers) {
        unsubscribeUsers();
        unsubscribeUsers = null;
      }
      if (unsubscribeInvitations) {
        unsubscribeInvitations();
        unsubscribeInvitations = null;
      }
      if (unsubscribeTicketRequests) {
        unsubscribeTicketRequests();
        unsubscribeTicketRequests = null;
      }
    }

    // Re-renderizar por si cambió el rol en vivo
    renderGuests();
  },
  onUnauthorized() {
    currentUser = null;
    currentIsSuperAdmin = false;
    stopRealtimeListeners();
    closeMenu();
    adminApp.classList.add("hidden");
  }
});

// ==========================================
// ESCUCHA EN TIEMPO REAL: INVITADOS
// ==========================================
function startGuestsListener() {
  if (unsubscribeGuests) return;

  const colRef = collection(db, COLLECTION_NAME);
  unsubscribeGuests = onSnapshot(
    colRef,
    (snapshot) => {
      invitados = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

      invitados.sort((a, b) => {
        const timeA = a.creadoEn?.toMillis ? a.creadoEn.toMillis() : 0;
        const timeB = b.creadoEn?.toMillis ? b.creadoEn.toMillis() : 0;
        if (timeB !== timeA) return timeB - timeA;
        return `${a.apellido} ${a.nombre}`.localeCompare(`${b.apellido} ${b.nombre}`, "es");
      });

      updateCounters();
      renderGuests();
      if (currentIsSuperAdmin) renderTicketRequests();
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
// RENDERIZADO Y BÚSQUEDA DE INVITADOS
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
      <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300">
        <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
        Ingresó${hora ? ` · ${escapeHtml(hora)}` : ""}
      </span>
    `;
  }
  return `
    <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300">
      <span class="w-1.5 h-1.5 rounded-full bg-zinc-400"></span>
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
    guestsTableBody.innerHTML = `<tr><td colspan="4" class="py-10 text-center text-zinc-400">${emptyMsg}</td></tr>`;
    guestsCardsContainer.innerHTML = `<div class="py-10 text-center text-zinc-400 text-sm px-4">${emptyMsg}</div>`;
    return;
  }

  // Tabla Desktop
  guestsTableBody.innerHTML = filtered
    .map((g) => {
      const nombreCompleto = `${escapeHtml(g.nombre)} ${escapeHtml(g.apellido)}`;
      const dniEsc = escapeHtml(g.dni);
      const tokenEsc = escapeHtml(g.token || g.id);
      const moreMenuBtn = currentIsSuperAdmin
        ? `<button
            type="button"
            data-action="row-menu"
            data-token="${tokenEsc}"
            aria-label="Más opciones"
            class="inline-flex items-center justify-center w-8 h-8 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer align-middle"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
              <path d="M10 6a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm0 5.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm0 5.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3z" />
            </svg>
          </button>`
        : "";
      return `
        <tr class="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/50 transition">
          <td class="py-3.5 px-5 font-medium text-zinc-900 dark:text-zinc-100">${nombreCompleto}</td>
          <td class="py-3.5 px-5 text-zinc-600 dark:text-zinc-400 font-mono">${dniEsc}</td>
          <td class="py-3.5 px-5">${renderStatusBadge(g)}</td>
          <td class="py-3.5 px-5 text-right space-x-1.5 whitespace-nowrap">
            <button
              type="button"
              data-action="qr"
              data-token="${tokenEsc}"
              class="inline-flex items-center gap-1.5 bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white text-white dark:text-zinc-950 font-semibold text-xs px-3 py-1.5 rounded-lg transition cursor-pointer align-middle"
            >
              Ver QR
            </button>
            <button
              type="button"
              data-action="share-wa"
              data-token="${tokenEsc}"
              title="Compartir QR por WhatsApp"
              class="inline-flex items-center gap-1 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs px-2.5 py-1.5 rounded-lg transition cursor-pointer align-middle"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12.031 2C6.507 2 2.01 6.494 2.01 12.016c0 1.766.462 3.49 1.34 5.008L2 22l5.107-1.339a9.985 9.985 0 004.924 1.294h.004c5.522 0 10.015-4.494 10.015-10.016C22.05 6.417 17.554 2 12.031 2zm5.833 14.155c-.246.693-1.434 1.324-1.994 1.404-.508.075-1.167.106-1.884-.122-.435-.138-.993-.322-1.709-.631-3.008-1.298-4.972-4.326-5.122-4.525-.15-.2-1.224-1.628-1.224-3.106 0-1.478.774-2.205 1.049-2.505.275-.3.6-.375.8-.375.2 0 .4.002.575.01.184.009.431-.07.674.514.25.6.85 2.075.925 2.225.075.15.125.325.025.525-.1.2-.15.325-.3.5-.15.175-.315.39-.45.525-.15.15-.306.312-.131.612.175.3.778 1.284 1.67 2.08 1.148 1.024 2.116 1.342 2.416 1.492.3.15.475.125.65-.075.175-.2.75-.875.95-1.175.2-.3.4-.25.675-.15.275.1 1.75.825 2.05.975.3.15.5.225.575.35.075.125.075.725-.171 1.418z"/>
              </svg>
              WhatsApp
            </button>
            ${moreMenuBtn}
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
      const moreMenuBtn = currentIsSuperAdmin
        ? `<button
            type="button"
            data-action="row-menu"
            data-token="${tokenEsc}"
            aria-label="Más opciones"
            class="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer shrink-0"
          >
            <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
              <path d="M10 6a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm0 5.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm0 5.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3z" />
            </svg>
          </button>`
        : "";
      return `
        <div class="p-4 space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <p class="font-semibold text-zinc-900 dark:text-zinc-100">${nombreCompleto}</p>
              <p class="text-xs text-zinc-500 dark:text-zinc-400 font-mono mt-0.5">DNI: ${dniEsc}</p>
            </div>
            <div>${renderStatusBadge(g)}</div>
          </div>
          <div class="flex items-center gap-2">
            <button
              type="button"
              data-action="qr"
              data-token="${tokenEsc}"
              class="flex-1 bg-zinc-900 dark:bg-zinc-100 hover:bg-zinc-800 dark:hover:bg-white text-white dark:text-zinc-950 font-semibold text-xs py-2.5 px-3 rounded-lg transition cursor-pointer"
            >
              Ver QR
            </button>
            <button
              type="button"
              data-action="share-wa"
              data-token="${tokenEsc}"
              class="flex-1 inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs py-2.5 px-3 rounded-lg transition cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M12.031 2C6.507 2 2.01 6.494 2.01 12.016c0 1.766.462 3.49 1.34 5.008L2 22l5.107-1.339a9.985 9.985 0 004.924 1.294h.004c5.522 0 10.015-4.494 10.015-10.016C22.05 6.417 17.554 2 12.031 2zm5.833 14.155c-.246.693-1.434 1.324-1.994 1.404-.508.075-1.167.106-1.884-.122-.435-.138-.993-.322-1.709-.631-3.008-1.298-4.972-4.326-5.122-4.525-.15-.2-1.224-1.628-1.224-3.106 0-1.478.774-2.205 1.049-2.505.275-.3.6-.375.8-.375.2 0 .4.002.575.01.184.009.431-.07.674.514.25.6.85 2.075.925 2.225.075.15.125.325.025.525-.1.2-.15.325-.3.5-.15.175-.315.39-.45.525-.15.15-.306.312-.131.612.175.3.778 1.284 1.67 2.08 1.148 1.024 2.116 1.342 2.416 1.492.3.15.475.125.65-.075.175-.2.75-.875.95-1.175.2-.3.4-.25.675-.15.275.1 1.75.825 2.05.975.3.15.5.225.575.35.075.125.075.725-.171 1.418z"/>
              </svg>
              WhatsApp
            </button>
            ${moreMenuBtn}
          </div>
        </div>
      `;
    })
    .join("");
}

searchInput.addEventListener("input", renderGuests);

// Menú desplegable flotante de 3 puntitos por invitado
let activeRowMenuGuest = null;
const rowMenuEl = document.createElement("div");
rowMenuEl.id = "guest-row-menu";
rowMenuEl.className = "fixed z-50 hidden w-44 bg-white dark:bg-zinc-900 rounded-xl shadow-xl border border-zinc-200 dark:border-zinc-700 py-1.5";
rowMenuEl.innerHTML = `
  <button
    type="button"
    data-row-menu-delete
    class="w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition cursor-pointer"
  >
    <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
      <path stroke-linecap="round" stroke-linejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
    </svg>
    Eliminar invitado
  </button>
`;
document.body.appendChild(rowMenuEl);

function closeRowMenu() {
  rowMenuEl.classList.add("hidden");
  activeRowMenuGuest = null;
}

function openRowMenu(btn, guest) {
  const sameGuest = activeRowMenuGuest && (activeRowMenuGuest.token || activeRowMenuGuest.id) === (guest.token || guest.id);
  if (!rowMenuEl.classList.contains("hidden") && sameGuest) {
    closeRowMenu();
    return;
  }

  activeRowMenuGuest = guest;
  rowMenuEl.classList.remove("hidden");

  const rect = btn.getBoundingClientRect();
  const menuW = rowMenuEl.offsetWidth || 160;
  const menuH = rowMenuEl.offsetHeight || 48;

  let left = rect.right - menuW;
  if (left < 12) left = 12;

  let top = rect.bottom + 6;
  if (top + menuH > window.innerHeight - 12) {
    top = rect.top - menuH - 6;
  }

  rowMenuEl.style.left = `${left}px`;
  rowMenuEl.style.top = `${top}px`;
}

rowMenuEl.querySelector("[data-row-menu-delete]").addEventListener("click", () => {
  const guestToDelete = activeRowMenuGuest;
  closeRowMenu();
  if (guestToDelete && currentIsSuperAdmin) {
    deleteGuest(guestToDelete);
  }
});

document.addEventListener("click", (e) => {
  if (rowMenuEl.classList.contains("hidden")) return;
  if (e.target.closest("#guest-row-menu") || e.target.closest('button[data-action="row-menu"]')) return;
  closeRowMenu();
});

window.addEventListener("scroll", closeRowMenu, true);
window.addEventListener("resize", closeRowMenu);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeRowMenu();
});

function handleListClick(e) {
  const btn = e.target.closest("button[data-action]");
  if (!btn) return;

  const action = btn.dataset.action;
  const token = btn.dataset.token;
  const guest = invitados.find((g) => (g.token || g.id) === token);
  if (!guest) return;

  if (action === "qr") {
    closeRowMenu();
    openQrModal(guest);
  } else if (action === "share-wa") {
    closeRowMenu();
    shareGuestQrDirectly(btn, guest);
  } else if (action === "row-menu" && currentIsSuperAdmin) {
    e.stopPropagation();
    openRowMenu(btn, guest);
  }
}

guestsTableBody.addEventListener("click", handleListClick);
guestsCardsContainer.addEventListener("click", handleListClick);

// ==========================================
// CARGA INDIVIDUAL MANUAL (SOLO SUPER ADMIN)
// ==========================================
manualForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentIsSuperAdmin) return;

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
// IMPORTAR Y EXPORTAR EXCEL (SOLO SUPER ADMIN)
// ==========================================
btnImport.addEventListener("click", async () => {
  if (!currentIsSuperAdmin) return;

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
      const normalizedRow = {};
      for (const [key, val] of Object.entries(row)) {
        normalizedRow[normalizeHeader(key)] = val;
      }

      const nombre = String(normalizedRow["NOMBRE"] ?? "").trim();
      const apellido = String(normalizedRow["APELLIDO"] ?? "").trim();
      const dniNorm = normalizeDni(normalizedRow["DNI"]);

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

btnExportExcel.addEventListener("click", () => {
  if (!currentIsSuperAdmin) return;

  if (invitados.length === 0) {
    showFeedback(importFeedback, "No hay invitados para exportar.", "warning");
    return;
  }

  const rows = invitados.map((g) => ({
    NOMBRE: g.nombre || "",
    APELLIDO: g.apellido || "",
    DNI: g.dni || "",
    ESTADO: g.estado === "ingresado" ? "Ingresó" : "Pendiente",
    HORA_INGRESO: g.fechaIngreso ? formatTime(g.fechaIngreso) : ""
  }));

  const worksheet = window.XLSX.utils.json_to_sheet(rows);
  const workbook = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(workbook, worksheet, "Invitados");
  window.XLSX.writeFile(workbook, "CHAPTER_Invitados.xlsx");
});

// ==========================================
// ELIMINAR INVITADO (SOLO SUPER ADMIN)
// ==========================================
async function deleteGuest(guest) {
  if (!currentIsSuperAdmin) return;

  const confirmed = window.confirm(
    `¿Eliminar a ${guest.nombre} ${guest.apellido} (DNI ${guest.dni})?\nSu QR dejará de ser válido inmediatamente.`
  );
  if (!confirmed) return;

  try {
    const token = guest.token || guest.id;
    const batch = writeBatch(db);
    batch.delete(doc(db, COLLECTION_NAME, token));

    // Si el invitado tenía una solicitud de entrada asociada, eliminarla también
    // para que pueda volver a solicitar una entrada nueva si se lo vuelve a invitar
    const linkedRequests = solicitudesEntradas.filter(
      (r) =>
        (guest.uid && (r.uid === guest.uid || r.id === guest.uid)) ||
        r.ticketToken === token
    );
    for (const req of linkedRequests) {
      batch.delete(doc(db, TICKET_REQUESTS_COLLECTION, req.uid || req.id));
    }
    if (guest.uid && linkedRequests.length === 0) {
      batch.delete(doc(db, TICKET_REQUESTS_COLLECTION, guest.uid));
    }

    await batch.commit();
  } catch (err) {
    console.error("Error al eliminar invitado:", err);
    alert("No se pudo eliminar el invitado. Revisá tu conexión.");
  }
}

// ==========================================
// GESTIÓN DE USUARIOS Y SOLICITUDES (SOLO SUPER ADMIN)
// ==========================================
function startUsersListener() {
  if (unsubscribeUsers) return;

  const usersRef = collection(db, USERS_COLLECTION);
  unsubscribeUsers = onSnapshot(
    usersRef,
    (snapshot) => {
      usuarios = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

      // Orden: pendientes primero, luego aprobados, luego rechazados
      const order = { pendiente: 0, aprobado: 1, rechazado: 2 };
      usuarios.sort((a, b) => {
        const diff = (order[a.estado] ?? 3) - (order[b.estado] ?? 3);
        if (diff !== 0) return diff;
        return String(a.email ?? "").localeCompare(String(b.email ?? ""));
      });

      renderUsers();
      renderInvitations();
    },
    (err) => {
      console.error("Error al escuchar usuarios:", err);
      usersListContainer.innerHTML = `<div class="py-8 text-center text-red-600 text-sm px-4">Error al cargar usuarios. Revisá las reglas de Firestore.</div>`;
    }
  );
}

function updatePendingBadges() {
  const pendingStaff = usuarios.filter((u) => u.estado === "pendiente").length;
  const pendingTickets = solicitudesEntradas.filter((r) => r.estado === "pendiente").length;
  const totalPending = pendingStaff + pendingTickets;

  if (totalPending > 0) {
    badgePendingUsers.textContent = `${totalPending} ${totalPending === 1 ? "pendiente" : "pendientes"}`;
    badgePendingUsers.classList.remove("hidden");
    menuPendingBadge.textContent = totalPending;
    menuPendingBadge.classList.remove("hidden");
    menuPendingDot.classList.remove("hidden");
  } else {
    badgePendingUsers.classList.add("hidden");
    menuPendingBadge.classList.add("hidden");
    menuPendingDot.classList.add("hidden");
  }

  if (pendingTickets > 0) {
    badgeTicketRequests.textContent = `${pendingTickets} ${pendingTickets === 1 ? "pendiente" : "pendientes"}`;
    badgeTicketRequests.classList.remove("hidden");
  } else {
    badgeTicketRequests.classList.add("hidden");
  }
}

function renderUsers() {
  updatePendingBadges();

  if (usuarios.length === 0) {
    usersListContainer.innerHTML = `<div class="py-8 text-center text-zinc-400 text-sm">Todavía no hay solicitudes ni usuarios registrados.</div>`;
    return;
  }

  usersListContainer.innerHTML = usuarios
    .map((u) => {
      const uid = escapeHtml(u.uid || u.id);
      const nombre = escapeHtml(u.nombre || u.email || "Usuario");
      const apodo = escapeHtml(u.apodo || "");
      const email = escapeHtml(u.email || "");
      const isSelf = currentUser && (u.uid === currentUser.uid || u.id === currentUser.uid);

      let statusBadge = "";
      if (u.estado === "pendiente") {
        statusBadge = `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300">Pendiente</span>`;
      } else if (u.estado === "aprobado") {
        const rolLabel = u.rol === "superadmin" ? "Super Admin" : "Admin";
        const rolColor = u.rol === "superadmin"
          ? "bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300"
          : "bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300";
        statusBadge = `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full ${rolColor}">${rolLabel}</span>`;
      } else {
        statusBadge = `<span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-red-100 dark:bg-red-500/20 text-red-700 dark:text-red-300">Rechazado</span>`;
      }

      const apodoTag = apodo
        ? `<span class="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full">Apodo: ${apodo}</span>`
        : "";

      const selfTag = isSelf
        ? `<span class="text-[11px] text-zinc-400 italic hidden sm:inline">Tu cuenta</span>`
        : "";

      return `
        <div class="p-4 flex items-center justify-between gap-3">
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-2 flex-wrap">
              <p class="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">${nombre}</p>
              ${statusBadge}
              ${apodoTag}
            </div>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">${email}</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            ${selfTag}
            <button
              type="button"
              data-user-menu-btn
              data-uid="${uid}"
              aria-label="Opciones de usuario"
              class="inline-flex items-center justify-center w-9 h-9 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" class="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                <path d="M10 6a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm0 5.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm0 5.5a1.5 1.5 0 110-3 1.5 1.5 0 010 3z" />
              </svg>
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

// Menú desplegable flotante de 3 puntitos por usuario
let activeUserMenuTarget = null;
const userMenuEl = document.createElement("div");
userMenuEl.id = "user-row-menu";
userMenuEl.className = "fixed z-50 hidden w-52 bg-white dark:bg-zinc-900 rounded-xl shadow-xl border border-zinc-200 dark:border-zinc-700 py-1.5";
document.body.appendChild(userMenuEl);

function closeUserMenu() {
  userMenuEl.classList.add("hidden");
  activeUserMenuTarget = null;
}

function buildUserMenuHtml(u) {
  const isSelf = currentUser && (u.uid === currentUser.uid || u.id === currentUser.uid);
  const isBootstrap = isBootstrapSuperAdmin(u.email);
  const isProtected = isSelf || isBootstrap;

  const items = [];
  const itemCls = "w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer";
  const dangerCls = "w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 transition cursor-pointer";
  const successCls = "w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition cursor-pointer";

  items.push(`<button type="button" data-user-action="edit-apodo" class="${itemCls}">${u.apodo ? "Editar apodo" : "Agregar apodo"}</button>`);

  if (!isProtected) {
    if (u.estado === "pendiente") {
      items.push(`<button type="button" data-user-action="approve-admin" class="${successCls}">Aprobar (Admin)</button>`);
      items.push(`<button type="button" data-user-action="approve-superadmin" class="${successCls}">Aprobar (Super Admin)</button>`);
      items.push(`<button type="button" data-user-action="reject" class="${itemCls}">Rechazar acceso</button>`);
    } else if (u.estado === "aprobado") {
      const nextRoleAction = u.rol === "superadmin" ? "set-admin" : "set-superadmin";
      const nextRoleLabel = u.rol === "superadmin" ? "Pasar a Admin" : "Hacer Super Admin";
      items.push(`<button type="button" data-user-action="${nextRoleAction}" class="${itemCls}">${nextRoleLabel}</button>`);
      items.push(`<button type="button" data-user-action="reject" class="${itemCls}">Revocar acceso</button>`);
    } else {
      items.push(`<button type="button" data-user-action="approve-admin" class="${successCls}">Aprobar (Admin)</button>`);
      items.push(`<button type="button" data-user-action="approve-superadmin" class="${successCls}">Aprobar (Super Admin)</button>`);
    }

    items.push(`<div class="my-1 border-t border-zinc-100 dark:border-zinc-800"></div>`);
    items.push(`<button type="button" data-user-action="delete-user" class="${dangerCls}">Eliminar usuario</button>`);
  }

  return items.join("");
}

function openUserMenu(btn, userObj) {
  const uid = userObj.uid || userObj.id;
  const sameUser = activeUserMenuTarget && (activeUserMenuTarget.uid || activeUserMenuTarget.id) === uid;
  if (!userMenuEl.classList.contains("hidden") && sameUser) {
    closeUserMenu();
    return;
  }

  activeUserMenuTarget = userObj;
  userMenuEl.innerHTML = buildUserMenuHtml(userObj);
  userMenuEl.classList.remove("hidden");

  const rect = btn.getBoundingClientRect();
  const menuW = userMenuEl.offsetWidth || 208;
  const menuH = userMenuEl.offsetHeight || 160;

  let left = rect.right - menuW;
  if (left < 12) left = 12;

  let top = rect.bottom + 6;
  if (top + menuH > window.innerHeight - 12) {
    top = rect.top - menuH - 6;
  }

  userMenuEl.style.left = `${left}px`;
  userMenuEl.style.top = `${top}px`;
}

document.addEventListener("click", (e) => {
  if (userMenuEl.classList.contains("hidden")) return;
  if (e.target.closest("#user-row-menu") || e.target.closest("button[data-user-menu-btn]")) return;
  closeUserMenu();
});
window.addEventListener("scroll", closeUserMenu, true);
window.addEventListener("resize", closeUserMenu);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeUserMenu();
});

usersListContainer.addEventListener("click", (e) => {
  if (!currentIsSuperAdmin) return;
  const btn = e.target.closest("button[data-user-menu-btn]");
  if (!btn) return;

  const uid = btn.dataset.uid;
  const userObj = usuarios.find((u) => (u.uid || u.id) === uid);
  if (!userObj) return;

  e.stopPropagation();
  closeRowMenu();
  openUserMenu(btn, userObj);
});

userMenuEl.addEventListener("click", async (e) => {
  if (!currentIsSuperAdmin || !activeUserMenuTarget) return;
  const btn = e.target.closest("button[data-user-action]");
  if (!btn) return;

  const action = btn.dataset.userAction;
  const userObj = activeUserMenuTarget;
  const uid = userObj.uid || userObj.id;
  closeUserMenu();

  if (action === "edit-apodo") {
    const currentApodo = userObj.apodo || "";
    const nuevoApodo = window.prompt("Ingresá el apodo para este usuario (dejá vacío para quitarlo):", currentApodo);
    if (nuevoApodo === null) return;
    try {
      await updateDoc(doc(db, USERS_COLLECTION, uid), {
        apodo: nuevoApodo.trim(),
        actualizadoEn: serverTimestamp()
      });
    } catch (err) {
      console.error("Error guardando apodo:", err);
      alert("No se pudo guardar el apodo.");
    }
    return;
  }

  if (action === "delete-user") {
    const confirmed = window.confirm(
      `¿Eliminar al usuario ${userObj.nombre || userObj.email} (${userObj.email})?\nPerderá el acceso inmediatamente.`
    );
    if (!confirmed) return;

    try {
      const batch = writeBatch(db);
      batch.delete(doc(db, USERS_COLLECTION, uid));
      const emailLower = String(userObj.email ?? "").trim().toLowerCase();
      if (emailLower) {
        batch.delete(doc(db, INVITATIONS_COLLECTION, emailLower));
      }
      await batch.commit();
    } catch (err) {
      console.error("Error eliminando usuario:", err);
      alert("No se pudo eliminar el usuario. Revisá las reglas de Firestore.");
    }
    return;
  }

  const userRef = doc(db, USERS_COLLECTION, uid);

  try {
    if (action === "approve-admin") {
      await updateDoc(userRef, { estado: "aprobado", rol: "admin", actualizadoEn: serverTimestamp() });
    } else if (action === "approve-superadmin") {
      await updateDoc(userRef, { estado: "aprobado", rol: "superadmin", actualizadoEn: serverTimestamp() });
    } else if (action === "set-superadmin") {
      await updateDoc(userRef, { rol: "superadmin", actualizadoEn: serverTimestamp() });
    } else if (action === "set-admin") {
      await updateDoc(userRef, { rol: "admin", actualizadoEn: serverTimestamp() });
    } else if (action === "reject") {
      await updateDoc(userRef, { estado: "rechazado", actualizadoEn: serverTimestamp() });
    }
  } catch (err) {
    console.error("Error actualizando usuario:", err);
    alert("No se pudo actualizar el usuario. Revisá las reglas de Firestore.");
  }
});

// ==========================================
// INVITACIONES POR EMAIL (SOLO SUPER ADMIN)
// ==========================================
function getAppInviteUrl() {
  return `${window.location.origin}${window.location.pathname}`;
}

function buildInviteMessage(email, rol) {
  const rolLabel = rol === "superadmin" ? "Super Admin" : "Admin";
  const url = getAppInviteUrl();
  return `Hola! Te invité a unirte a la app de entradas de CHAPTER como ${rolLabel}.\n\nIngresá acá con tu cuenta de Google (${email}):\n${url}`;
}

function startInvitationsListener() {
  if (unsubscribeInvitations) return;

  const invRef = collection(db, INVITATIONS_COLLECTION);
  unsubscribeInvitations = onSnapshot(
    invRef,
    (snapshot) => {
      invitaciones = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data()
      }));
      renderInvitations();
    },
    (err) => {
      console.error("Error al escuchar invitaciones:", err);
    }
  );
}

function renderInvitations() {
  // Ocultar invitaciones cuyo email ya se registró en usuarios
  const registeredEmails = new Set(usuarios.map((u) => String(u.email ?? "").toLowerCase()));
  const pendingInvites = invitaciones.filter(
    (inv) => !registeredEmails.has(String(inv.email || inv.id).toLowerCase())
  );

  if (pendingInvites.length === 0) {
    invitationsListWrapper.classList.add("hidden");
    invitationsListContainer.innerHTML = "";
    return;
  }

  invitationsListWrapper.classList.remove("hidden");
  invitationsListContainer.innerHTML = pendingInvites
    .map((inv) => {
      const email = escapeHtml(inv.email || inv.id);
      const apodo = escapeHtml(inv.apodo || "");
      const rol = inv.rol === "superadmin" ? "superadmin" : "admin";
      const rolLabel = rol === "superadmin" ? "Super Admin" : "Admin";
      const msg = buildInviteMessage(inv.email || inv.id, rol);
      const mailtoHref = `mailto:${encodeURIComponent(inv.email || inv.id)}?subject=${encodeURIComponent("Invitación a CHAPTER — Entradas QR")}&body=${encodeURIComponent(msg)}`;
      const waHref = `https://wa.me/?text=${encodeURIComponent(msg)}`;

      return `
        <div class="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div class="min-w-0">
            <p class="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">${email}</p>
            <p class="text-[11px] text-zinc-500 dark:text-zinc-400">
              Rol: <span class="font-semibold text-zinc-700 dark:text-zinc-200">${rolLabel}</span>${apodo ? ` · Apodo: <span class="font-semibold text-emerald-700 dark:text-emerald-400">${apodo}</span>` : ""}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-1.5 shrink-0">
            <a
              href="${mailtoHref}"
              class="text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-zinc-800 px-2.5 py-1 rounded-lg transition"
            >
              Email
            </a>
            <a
              href="${waHref}"
              target="_blank"
              rel="noopener noreferrer"
              class="text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 px-2.5 py-1 rounded-lg transition"
            >
              WhatsApp
            </a>
            <button
              type="button"
              data-invite-copy="${email}"
              data-invite-rol="${rol}"
              class="text-[11px] font-semibold bg-zinc-100 hover:bg-zinc-200 text-zinc-800 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              Copiar
            </button>
            <button
              type="button"
              data-invite-delete="${email}"
              class="text-[11px] font-semibold bg-red-50 hover:bg-red-100 text-red-700 px-2.5 py-1 rounded-lg transition cursor-pointer"
            >
              Cancelar
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

inviteUserForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentIsSuperAdmin) return;

  const email = inviteEmailInput.value.trim().toLowerCase();
  const apodo = inviteApodoInput.value.trim();
  const rol = inviteRoleSelect.value === "superadmin" ? "superadmin" : "admin";
  if (!email) return;

  btnSendInvite.disabled = true;
  btnSendInvite.textContent = "Guardando...";

  try {
    // Si el usuario ya existe en la colección usuarios, aprobarlo y actualizar su rol/apodo directamente
    const existingUser = usuarios.find((u) => String(u.email ?? "").toLowerCase() === email);
    if (existingUser) {
      const updatePayload = {
        estado: "aprobado",
        rol,
        actualizadoEn: serverTimestamp()
      };
      if (apodo) updatePayload.apodo = apodo;
      await updateDoc(doc(db, USERS_COLLECTION, existingUser.uid || existingUser.id), updatePayload);
      inviteFeedback.className = "text-xs rounded-xl px-3.5 py-2.5 bg-emerald-50 text-emerald-800 border border-emerald-200";
      inviteFeedback.textContent = `${email} ya estaba registrado y fue aprobado como ${rol === "superadmin" ? "Super Admin" : "Admin"}.`;
      inviteUserForm.reset();
      return;
    }

    await setDoc(doc(db, INVITATIONS_COLLECTION, email), {
      email,
      apodo,
      rol,
      invitadoPor: currentUser?.email || "",
      creadoEn: serverTimestamp()
    });

    const msg = buildInviteMessage(email, rol);
    const mailtoHref = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("Invitación a CHAPTER — Entradas QR")}&body=${encodeURIComponent(msg)}`;
    const waHref = `https://wa.me/?text=${encodeURIComponent(msg)}`;

    inviteFeedback.className = "text-xs rounded-xl px-3.5 py-3 bg-emerald-50 text-emerald-900 border border-emerald-200 space-y-2";
    inviteFeedback.innerHTML = `
      <p class="font-semibold">¡Invitación creada para ${escapeHtml(email)}!</p>
      <p class="text-emerald-800">Cuando ingrese con su Google entrará automáticamente como <strong>${rol === "superadmin" ? "Super Admin" : "Admin"}</strong>. Mandale el acceso:</p>
      <div class="flex flex-wrap gap-2 pt-1">
        <a href="${mailtoHref}" class="bg-zinc-900 hover:bg-zinc-800 text-white font-semibold px-3 py-1.5 rounded-lg transition">Enviar por Email</a>
        <a href="${waHref}" target="_blank" rel="noopener noreferrer" class="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 rounded-lg transition">Enviar por WhatsApp</a>
        <button type="button" id="btn-copy-last-invite" class="bg-white hover:bg-zinc-100 text-zinc-900 border border-zinc-300 font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer">Copiar enlace</button>
      </div>
    `;

    inviteFeedback.querySelector("#btn-copy-last-invite")?.addEventListener("click", async (ev) => {
      try {
        await navigator.clipboard.writeText(msg);
        ev.target.textContent = "¡Copiado!";
      } catch (_) {
        alert(msg);
      }
    });

    inviteUserForm.reset();
  } catch (err) {
    console.error("Error creando invitación:", err);
    inviteFeedback.className = "text-xs rounded-xl px-3.5 py-2.5 bg-red-50 text-red-700 border border-red-200";
    inviteFeedback.textContent = "No se pudo guardar la invitación. Revisá las reglas de Firestore.";
  } finally {
    btnSendInvite.disabled = false;
    btnSendInvite.textContent = "Invitar";
  }
});

invitationsListContainer.addEventListener("click", async (e) => {
  if (!currentIsSuperAdmin) return;

  const copyBtn = e.target.closest("button[data-invite-copy]");
  if (copyBtn) {
    const msg = buildInviteMessage(copyBtn.dataset.inviteCopy, copyBtn.dataset.inviteRol);
    try {
      await navigator.clipboard.writeText(msg);
      copyBtn.textContent = "¡Copiado!";
      setTimeout(() => (copyBtn.textContent = "Copiar"), 1500);
    } catch (_) {
      alert(msg);
    }
    return;
  }

  const delBtn = e.target.closest("button[data-invite-delete]");
  if (delBtn) {
    const email = delBtn.dataset.inviteDelete;
    delBtn.disabled = true;
    try {
      await deleteDoc(doc(db, INVITATIONS_COLLECTION, email));
    } catch (err) {
      console.error("Error cancelando invitación:", err);
      delBtn.disabled = false;
    }
  }
});

// ==========================================
// SOLICITUDES DE ENTRADAS DE INVITADOS (SOLO SUPER ADMIN)
// ==========================================
function getGuestPortalUrl() {
  return new URL("entrada.html", window.location.href).href;
}

function setupGuestInviteLinks() {
  const url = getGuestPortalUrl();
  const msg = `Hola! Completá tus datos con Google para pedir tu entrada QR de CHAPTER:\n${url}`;
  if (btnWaGuestLink) {
    btnWaGuestLink.href = `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }
}

btnCopyGuestLink?.addEventListener("click", async () => {
  const url = getGuestPortalUrl();
  try {
    await navigator.clipboard.writeText(url);
    btnCopyGuestLink.textContent = "¡Copiado!";
    setTimeout(() => (btnCopyGuestLink.textContent = "Copiar link"), 1500);
  } catch (_) {
    alert(url);
  }
});

function startTicketRequestsListener() {
  if (unsubscribeTicketRequests) return;

  const reqCol = collection(db, TICKET_REQUESTS_COLLECTION);
  unsubscribeTicketRequests = onSnapshot(
    reqCol,
    (snapshot) => {
      solicitudesEntradas = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        ...docSnap.data()
      }));

      const order = { pendiente: 0, aprobada: 1, rechazada: 2 };
      solicitudesEntradas.sort((a, b) => {
        const diff = (order[a.estado] ?? 3) - (order[b.estado] ?? 3);
        if (diff !== 0) return diff;
        const timeA = a.creadoEn?.toMillis ? a.creadoEn.toMillis() : 0;
        const timeB = b.creadoEn?.toMillis ? b.creadoEn.toMillis() : 0;
        return timeB - timeA;
      });

      renderTicketRequests();
    },
    (err) => {
      console.error("Error escuchando solicitudes de entradas:", err);
      ticketRequestsContainer.innerHTML = `<div class="py-5 text-center text-red-600 text-xs px-3">Error al cargar solicitudes. Revisá las reglas de Firestore.</div>`;
    }
  );
}

function renderTicketRequests() {
  updatePendingBadges();

  if (solicitudesEntradas.length === 0) {
    ticketRequestsContainer.innerHTML = `<div class="py-5 text-center text-zinc-400 text-xs">No hay solicitudes de entradas todavía.</div>`;
    return;
  }

  ticketRequestsContainer.innerHTML = solicitudesEntradas
    .map((req) => {
      const uid = escapeHtml(req.uid || req.id);
      const nombreCompleto = `${escapeHtml(req.nombre)} ${escapeHtml(req.apellido)}`;
      const dni = escapeHtml(req.dni || "-");
      const email = escapeHtml(req.email || "");

      let badge = "";
      let actions = "";

      if (req.estado === "pendiente") {
        badge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">Pendiente</span>`;
        actions = `
          <div class="flex flex-wrap gap-1.5">
            <button
              type="button"
              data-ticket-action="approve"
              data-uid="${uid}"
              class="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer"
            >
              Aprobar entrada
            </button>
            <button
              type="button"
              data-ticket-action="reject"
              data-uid="${uid}"
              class="bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer"
            >
              Rechazar
            </button>
          </div>
        `;
      } else if (req.estado === "aprobada") {
        const ticketStillExists = invitados.some(
          (g) => (g.token || g.id) === req.ticketToken
        );
        if (ticketStillExists) {
          badge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300">Aprobada</span>`;
          actions = `<span class="text-xs text-emerald-700 dark:text-emerald-400 font-medium">QR habilitado</span>`;
        } else {
          badge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300">Entrada eliminada</span>`;
          actions = `
            <div class="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-ticket-action="approve"
                data-uid="${uid}"
                class="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer"
              >
                Generar QR nuevo
              </button>
              <button
                type="button"
                data-ticket-action="delete"
                data-uid="${uid}"
                class="bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer"
              >
                Borrar solicitud
              </button>
            </div>
          `;
        }
      } else {
        badge = `<span class="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">Rechazada</span>`;
        actions = `
          <button
            type="button"
            data-ticket-action="approve"
            data-uid="${uid}"
            class="bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer"
          >
            Aprobar ahora
          </button>
        `;
      }

      return `
        <div class="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <p class="text-sm font-semibold text-zinc-900 dark:text-zinc-100 truncate">${nombreCompleto}</p>
              ${badge}
            </div>
            <p class="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">DNI: <span class="font-mono">${dni}</span> · ${email}</p>
          </div>
          <div class="shrink-0">${actions}</div>
        </div>
      `;
    })
    .join("");
}

ticketRequestsContainer?.addEventListener("click", async (e) => {
  if (!currentIsSuperAdmin) return;
  const btn = e.target.closest("button[data-ticket-action]");
  if (!btn) return;

  const action = btn.dataset.ticketAction;
  const uid = btn.dataset.uid;
  const req = solicitudesEntradas.find((r) => (r.uid || r.id) === uid);
  if (!req) return;

  btn.disabled = true;

  try {
    const reqRef = doc(db, TICKET_REQUESTS_COLLECTION, uid);

    if (action === "delete") {
      await deleteDoc(reqRef);
      return;
    }

    if (action === "reject") {
      await updateDoc(reqRef, {
        estado: "rechazada",
        revisadoEn: serverTimestamp()
      });
      return;
    }

    if (action === "approve") {
      const dniNorm = normalizeDni(req.dni);
      // Si el DNI ya existía en la lista de invitados (ej. cargado desde Excel), reutilizar su token
      const existingGuest = invitados.find((g) => normalizeDni(g.dni) === dniNorm);
      const token = existingGuest ? (existingGuest.token || existingGuest.id) : crypto.randomUUID();

      const batch = writeBatch(db);
      if (!existingGuest) {
        batch.set(doc(db, COLLECTION_NAME, token), {
          nombre: String(req.nombre ?? "").trim() || "-",
          apellido: String(req.apellido ?? "").trim() || "-",
          dni: dniNorm,
          email: String(req.email ?? "").trim().toLowerCase(),
          uid,
          token,
          estado: "pendiente",
          fechaIngreso: null,
          creadoEn: serverTimestamp()
        });
      }

      batch.update(reqRef, {
        estado: "aprobada",
        ticketToken: token,
        revisadoEn: serverTimestamp()
      });

      await batch.commit();
    }
  } catch (err) {
    console.error("Error procesando solicitud de entrada:", err);
    alert("No se pudo procesar la solicitud. Revisá las reglas de Firestore.");
    btn.disabled = false;
  }
});

async function shareGuestQrDirectly(btn, guest) {
  const originalHtml = btn.innerHTML;
  btn.disabled = true;
  btn.textContent = "Abriendo...";
  try {
    const offscreen = document.createElement("canvas");
    await renderTicketCanvas(offscreen, {
      nombre: guest.nombre,
      apellido: guest.apellido,
      token: guest.token || guest.id
    });
    const result = await shareTicketToWhatsApp(offscreen, guest);
    if (result === "whatsapp_clipboard") {
      btn.textContent = "¡Copiado!";
      setTimeout(() => {
        btn.innerHTML = originalHtml;
        btn.disabled = false;
      }, 2200);
      return;
    }
  } catch (err) {
    console.error("Error compartiendo QR por WhatsApp:", err);
    alert("No se pudo preparar la entrada para compartir.");
  }
  btn.innerHTML = originalHtml;
  btn.disabled = false;
}

// ==========================================
// MODAL Y GENERACIÓN DE ENTRADA QR EN CANVAS
// ==========================================
async function openQrModal(guest) {
  currentQrGuest = guest;
  const fullName = `${guest.nombre ?? ""} ${guest.apellido ?? ""}`.trim();
  qrModalSubtitle.textContent = `${fullName} · DNI ${guest.dni ?? ""}`;
  qrShareHint.classList.add("hidden");

  await renderTicketCanvas(qrCanvas, {
    nombre: guest.nombre,
    apellido: guest.apellido,
    token: guest.token || guest.id
  });

  qrModal.classList.remove("hidden");
  qrModal.classList.add("flex");
}

function closeQrModal() {
  qrModal.classList.add("hidden");
  qrModal.classList.remove("flex");
  qrShareHint.classList.add("hidden");
  currentQrGuest = null;
}

btnShareQrWa.addEventListener("click", async () => {
  if (!currentQrGuest) return;
  const originalHtml = btnShareQrWa.innerHTML;
  btnShareQrWa.disabled = true;
  btnShareQrWa.textContent = "Preparando...";
  qrShareHint.classList.add("hidden");

  try {
    const result = await shareTicketToWhatsApp(qrCanvas, currentQrGuest);
    if (result === "whatsapp_clipboard") {
      qrShareHint.textContent = "Imagen copiada al portapapeles. Elegí el contacto en WhatsApp y pegala con Ctrl+V.";
      qrShareHint.classList.remove("hidden");
    } else if (result === "whatsapp_downloaded") {
      qrShareHint.textContent = "Se descargó el PNG y se abrió WhatsApp para que adjuntes la imagen al contacto.";
      qrShareHint.classList.remove("hidden");
    }
  } catch (err) {
    console.error("Error al compartir QR por WhatsApp:", err);
    alert("No se pudo compartir la entrada.");
  } finally {
    btnShareQrWa.innerHTML = originalHtml;
    btnShareQrWa.disabled = false;
  }
});

btnDownloadQr.addEventListener("click", async () => {
  if (!currentQrGuest) return;
  try {
    await downloadTicketCanvas(qrCanvas, currentQrGuest);
  } catch (err) {
    console.error("Error al descargar QR:", err);
    alert("No se pudo descargar la imagen.");
  }
});

btnCloseQr.addEventListener("click", closeQrModal);
btnCloseQrFooter.addEventListener("click", closeQrModal);
qrModal.addEventListener("click", (e) => {
  if (e.target === qrModal) closeQrModal();
});

// ==========================================
// FINALIZAR FIESTA (BOTÓN DESLIZABLE - SOLO SUPER ADMIN)
// ==========================================
let isFinishingParty = false;

function formatDate(timestamp) {
  if (!timestamp) return "";
  const date = typeof timestamp.toDate === "function" ? timestamp.toDate() : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

function exportFullPartyExcel() {
  const total = invitados.length;
  const ingresados = invitados.filter((g) => g.estado === "ingresado").length;
  const pendientes = total - ingresados;

  const rows = invitados.map((g) => ({
    NOMBRE: g.nombre || "",
    APELLIDO: g.apellido || "",
    DNI: g.dni || "",
    EMAIL: g.email || "",
    ESTADO: g.estado === "ingresado" ? "Ingresó" : "Pendiente",
    FECHA_INGRESO: g.fechaIngreso ? formatDate(g.fechaIngreso) : "",
    HORA_INGRESO: g.fechaIngreso ? formatTime(g.fechaIngreso) : "",
    TOKEN: g.token || g.id || ""
  }));

  const summaryRows = [
    { METRICA: "Evento", VALOR: "CHAPTER" },
    { METRICA: "Fecha de cierre", VALOR: new Date().toLocaleString("es-AR") },
    { METRICA: "Total invitados", VALOR: total },
    { METRICA: "Ingresados", VALOR: ingresados },
    { METRICA: "Pendientes", VALOR: pendientes }
  ];

  const wb = window.XLSX.utils.book_new();
  const wsInvitados = window.XLSX.utils.json_to_sheet(rows);
  const wsResumen = window.XLSX.utils.json_to_sheet(summaryRows);
  window.XLSX.utils.book_append_sheet(wb, wsInvitados, "Invitados");
  window.XLSX.utils.book_append_sheet(wb, wsResumen, "Resumen");

  const today = new Date().toISOString().slice(0, 10);
  window.XLSX.writeFile(wb, `CHAPTER_Cierre_Fiesta_${today}.xlsx`);
}

async function executeFinishParty() {
  if (!currentIsSuperAdmin || isFinishingParty) return;

  const totalInv = invitados.length;
  const totalSol = solicitudesEntradas.length;

  const confirmed = window.confirm(
    `¿Confirmás FINALIZAR LA FIESTA?\n\n` +
    `• Se descargará el Excel completo con ${totalInv} invitados.\n` +
    `• Se borrará toda la lista de invitados (${totalInv}) y solicitudes de entradas (${totalSol}) para empezar una fiesta nueva.\n\n` +
    `Esta acción no se puede deshacer.`
  );

  if (!confirmed) {
    resetFinishSlider();
    return;
  }

  isFinishingParty = true;
  finishSliderLabel.textContent = "Finalizando fiesta...";
  showFeedback(finishFeedback, "Descargando Excel de respaldo y limpiando base de datos...", "info");

  try {
    // 1. Descargar Excel completo antes de borrar nada
    exportFullPartyExcel();

    // 2. Borrar todos los invitados y solicitudes de entradas en lotes de 450
    const allDeletes = [
      ...invitados.map((g) => doc(db, COLLECTION_NAME, g.token || g.id)),
      ...solicitudesEntradas.map((r) => doc(db, TICKET_REQUESTS_COLLECTION, r.uid || r.id))
    ];

    const BATCH_SIZE = 450;
    for (let i = 0; i < allDeletes.length; i += BATCH_SIZE) {
      const chunk = allDeletes.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      chunk.forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    showFeedback(
      finishFeedback,
      `¡Fiesta finalizada! Se descargó el Excel con ${totalInv} invitados y se vació la lista para la próxima fiesta.`,
      "success"
    );
  } catch (err) {
    console.error("Error al finalizar fiesta:", err);
    showFeedback(
      finishFeedback,
      "Ocurrió un error al borrar algunos registros. Verificá tu conexión e intentá nuevamente.",
      "error"
    );
  } finally {
    isFinishingParty = false;
    resetFinishSlider();
  }
}

function getSliderMaxX() {
  if (!finishSliderTrack || !finishSliderThumb) return 0;
  // 6px de margen izquierdo + 6px de margen derecho = 12px
  return Math.max(0, finishSliderTrack.clientWidth - finishSliderThumb.offsetWidth - 12);
}

function setSliderVisual(x, animate = false) {
  const maxX = getSliderMaxX();
  const clamped = Math.max(0, Math.min(x, maxX));
  const progress = maxX > 0 ? clamped / maxX : 0;

  finishSliderThumb.style.transition = animate ? "transform 220ms ease" : "none";
  finishSliderFill.style.transition = animate ? "width 220ms ease" : "none";
  finishSliderLabel.style.transition = animate ? "opacity 220ms ease" : "none";

  finishSliderThumb.style.transform = `translateX(${clamped}px)`;
  finishSliderFill.style.width = `${clamped + finishSliderThumb.offsetWidth + 6}px`;
  finishSliderLabel.style.opacity = String(Math.max(0.15, 1 - progress * 1.1));
  finishSliderThumb.setAttribute("aria-valuenow", String(Math.round(progress * 100)));
}

function resetFinishSlider() {
  finishSliderLabel.textContent = "Deslizá para Finalizar Fiesta →";
  setSliderVisual(0, true);
}

if (finishSliderThumb && finishSliderTrack) {
  let dragging = false;
  let startClientX = 0;
  let currentX = 0;

  finishSliderThumb.addEventListener("pointerdown", (e) => {
    if (!currentIsSuperAdmin || isFinishingParty) return;
    dragging = true;
    startClientX = e.clientX - currentX;
    finishSliderThumb.setPointerCapture(e.pointerId);
  });

  finishSliderThumb.addEventListener("pointermove", (e) => {
    if (!dragging || isFinishingParty) return;
    const maxX = getSliderMaxX();
    currentX = Math.max(0, Math.min(e.clientX - startClientX, maxX));
    setSliderVisual(currentX, false);
  });

  function handleSlideEnd() {
    if (!dragging) return;
    dragging = false;
    const maxX = getSliderMaxX();
    const progress = maxX > 0 ? currentX / maxX : 0;

    if (progress >= 0.92) {
      setSliderVisual(maxX, true);
      currentX = 0;
      executeFinishParty();
    } else {
      currentX = 0;
      resetFinishSlider();
    }
  }

  finishSliderThumb.addEventListener("pointerup", handleSlideEnd);
  finishSliderThumb.addEventListener("pointercancel", handleSlideEnd);
}
