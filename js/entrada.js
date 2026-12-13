import { auth, db, googleProvider } from "./firebase-config.js";
import { downloadTicketCanvas, renderTicketCanvas } from "./ticket-renderer.js";
import { initThemeToggle } from "./theme.js";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

const TICKET_REQUESTS_COLLECTION = "solicitudes_entradas";

initThemeToggle();

// ==========================================
// ELEMENTOS DEL DOM
// ==========================================
const btnHeaderLogout = document.getElementById("btn-header-logout");

const views = {
  loading: document.getElementById("view-loading"),
  login: document.getElementById("view-login"),
  form: document.getElementById("view-form"),
  pending: document.getElementById("view-pending"),
  rejected: document.getElementById("view-rejected"),
  approved: document.getElementById("view-approved")
};

const btnGuestGoogleLogin = document.getElementById("btn-guest-google-login");
const loginError = document.getElementById("login-error");

const formUserEmail = document.getElementById("form-user-email");
const guestRequestForm = document.getElementById("guest-request-form");
const guestNombre = document.getElementById("guest-nombre");
const guestApellido = document.getElementById("guest-apellido");
const guestDni = document.getElementById("guest-dni");
const formError = document.getElementById("form-error");
const btnSubmitRequest = document.getElementById("btn-submit-request");

const pendingName = document.getElementById("pending-name");
const pendingDni = document.getElementById("pending-dni");
const pendingEmail = document.getElementById("pending-email");

const guestTicketCanvas = document.getElementById("guest-ticket-canvas");
const btnDownloadMyTicket = document.getElementById("btn-download-my-ticket");

let currentUser = null;
let currentTicketData = null;
let unsubscribeRequest = null;

// ==========================================
// UTILIDADES
// ==========================================
function showView(name) {
  Object.entries(views).forEach(([key, el]) => {
    el.classList.toggle("hidden", key !== name);
  });
}

function normalizeDni(value) {
  return String(value ?? "").trim().replace(/[.\s-]/g, "");
}

// ==========================================
// LOGIN Y LOGOUT
// ==========================================
btnGuestGoogleLogin.addEventListener("click", async () => {
  loginError.classList.add("hidden");
  btnGuestGoogleLogin.disabled = true;
  btnGuestGoogleLogin.classList.add("opacity-60");
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (err) {
    console.error("Error al iniciar sesión con Google:", err);
    loginError.textContent =
      err.code === "auth/popup-closed-by-user"
        ? "Cerraste la ventana de Google antes de completar el acceso."
        : "No se pudo iniciar sesión con Google. Intentá nuevamente.";
    loginError.classList.remove("hidden");
  } finally {
    btnGuestGoogleLogin.disabled = false;
    btnGuestGoogleLogin.classList.remove("opacity-60");
  }
});

btnHeaderLogout.addEventListener("click", async () => {
  await signOut(auth);
});

// ==========================================
// ENVÍO DE SOLICITUD DE ENTRADA
// ==========================================
guestRequestForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUser) return;

  formError.classList.add("hidden");

  const nombre = guestNombre.value.trim();
  const apellido = guestApellido.value.trim();
  const dni = normalizeDni(guestDni.value);

  if (!nombre || !apellido || !dni) {
    formError.textContent = "Completá Nombre, Apellido y DNI.";
    formError.classList.remove("hidden");
    return;
  }

  btnSubmitRequest.disabled = true;
  btnSubmitRequest.textContent = "Enviando...";

  try {
    const reqRef = doc(db, TICKET_REQUESTS_COLLECTION, currentUser.uid);
    await setDoc(reqRef, {
      uid: currentUser.uid,
      email: String(currentUser.email ?? "").trim().toLowerCase(),
      nombre,
      apellido,
      dni,
      estado: "pendiente",
      ticketToken: null,
      creadoEn: serverTimestamp()
    });
  } catch (err) {
    console.error("Error enviando solicitud:", err);
    formError.textContent = "No se pudo enviar tu solicitud. Intentá nuevamente.";
    formError.classList.remove("hidden");
    btnSubmitRequest.disabled = false;
    btnSubmitRequest.textContent = "Solicitar mi entrada";
  }
});

// ==========================================
// DESCARGA DE ENTRADA
// ==========================================
btnDownloadMyTicket.addEventListener("click", () => {
  if (!currentTicketData) return;
  downloadTicketCanvas(guestTicketCanvas, currentTicketData);
});

// ==========================================
// ESCUCHA DE SESIÓN Y ESTADO DE SOLICITUD
// ==========================================
onAuthStateChanged(auth, (user) => {
  if (unsubscribeRequest) {
    unsubscribeRequest();
    unsubscribeRequest = null;
  }

  currentUser = user;
  currentTicketData = null;

  if (!user) {
    btnHeaderLogout.classList.add("hidden");
    showView("login");
    return;
  }

  btnHeaderLogout.classList.remove("hidden");
  showView("loading");

  const reqRef = doc(db, TICKET_REQUESTS_COLLECTION, user.uid);
  unsubscribeRequest = onSnapshot(
    reqRef,
    async (snap) => {
      if (!snap.exists()) {
        formUserEmail.textContent = user.email || "";
        // Pre-sugerir nombre/apellido desde Google si los campos están vacíos
        if (!guestNombre.value && user.displayName) {
          const parts = user.displayName.trim().split(/\s+/);
          guestNombre.value = parts[0] || "";
          guestApellido.value = parts.slice(1).join(" ") || "";
        }
        btnSubmitRequest.disabled = false;
        btnSubmitRequest.textContent = "Solicitar mi entrada";
        showView("form");
        return;
      }

      const data = snap.data();

      if (data.estado === "aprobada" && data.ticketToken) {
        currentTicketData = {
          nombre: data.nombre,
          apellido: data.apellido,
          dni: data.dni,
          token: data.ticketToken
        };
        showView("approved");
        await renderTicketCanvas(guestTicketCanvas, currentTicketData);
      } else if (data.estado === "rechazada") {
        showView("rejected");
      } else {
        pendingName.textContent = `${data.nombre ?? ""} ${data.apellido ?? ""}`.trim();
        pendingDni.textContent = data.dni ?? "-";
        pendingEmail.textContent = data.email ?? user.email ?? "";
        showView("pending");
      }
    },
    (err) => {
      console.error("Error leyendo solicitud de entrada:", err);
      loginError.textContent = "Error al conectar con el servidor. Revisá tu conexión.";
      loginError.classList.remove("hidden");
      showView("login");
    }
  );
});
