import { db } from "./firebase-config.js";
import { initAuthGuard, logout } from "./auth.js";
import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ==========================================
// CONFIGURACIÓN Y ESTADO
// ==========================================
const COLLECTION_NAME = "invitados";
const RESULT_LOCK_MS = 2500;

let isProcessing = false;
let resetTimerId = null;
let html5QrCode = null;
let audioCtx = null;
let unsubscribeCounter = null;
let scannerStarted = false;

// Cache en memoria sincronizada con onSnapshot para contador y respaldo por DNI
const guestsByDni = new Map();

// ==========================================
// ELEMENTOS DEL DOM
// ==========================================
const scannerApp = document.getElementById("scanner-app");
const btnScannerLogout = document.getElementById("btn-scanner-logout");
const counterIn = document.getElementById("counter-in");
const counterTotal = document.getElementById("counter-total");

const cameraDot = document.getElementById("camera-dot");
const cameraStatus = document.getElementById("camera-status");
const btnRetryCamera = document.getElementById("btn-retry-camera");
const cameraErrorBox = document.getElementById("camera-error-box");
const cameraErrorMsg = document.getElementById("camera-error-msg");
const btnRetryCameraOverlay = document.getElementById("btn-retry-camera-overlay");

const manualDniForm = document.getElementById("manual-dni-form");
const manualDniInput = document.getElementById("manual-dni-input");
const btnManualValidate = document.getElementById("btn-manual-validate");

const resultOverlay = document.getElementById("result-overlay");
const overlayBadge = document.getElementById("overlay-badge");
const overlayIcon = document.getElementById("overlay-icon");
const overlayTitle = document.getElementById("overlay-title");
const overlayPerson = document.getElementById("overlay-person");
const overlayName = document.getElementById("overlay-name");
const overlayDni = document.getElementById("overlay-dni");
const overlayTime = document.getElementById("overlay-time");
const overlaySubtitle = document.getElementById("overlay-subtitle");
const btnNext = document.getElementById("btn-next");

// ==========================================
// UTILIDADES
// ==========================================
function normalizeDni(value) {
  return String(value ?? "").trim().replace(/[.\s-]/g, "");
}

function formatTime(timestamp) {
  if (!timestamp) return "hora desconocida";
  const date = typeof timestamp.toDate === "function" ? timestamp.toDate() : new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "hora desconocida";
  return date.toLocaleTimeString("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
}

function vibrate(pattern) {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(pattern);
    } catch (_) {
      // Ignorar si el dispositivo/navegador bloquea vibración
    }
  }
}

// ==========================================
// WEB AUDIO API (SIN ARCHIVOS EXTERNOS)
// ==========================================
function getAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return null;
  if (!audioCtx) {
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === "suspended") {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

// Desbloquear AudioContext en el primer toque/clic del usuario
document.addEventListener("pointerdown", () => getAudioContext(), { once: true });

function playSuccessBeep() {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "sine";
  osc.frequency.setValueAtTime(880, now);
  osc.frequency.setValueAtTime(1174.66, now + 0.08);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.35, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 0.25);
}

function playErrorSound() {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = "sawtooth";
  osc.frequency.setValueAtTime(185, now);
  osc.frequency.linearRampToValueAtTime(125, now + 0.42);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.35, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 0.46);
}

function playDuplicateAlertSound() {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  [0, 0.22].forEach((offset) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = "square";
    osc.frequency.setValueAtTime(240, now + offset);
    osc.frequency.setValueAtTime(175, now + offset + 0.09);

    gain.gain.setValueAtTime(0.001, now + offset);
    gain.gain.exponentialRampToValueAtTime(0.28, now + offset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now + offset);
    osc.stop(now + offset + 0.19);
  });
}

// ==========================================
// CONTADOR EN VIVO Y CACHE DE DNIs
// ==========================================
function startLiveCounter() {
  if (unsubscribeCounter) return;
  const colRef = collection(db, COLLECTION_NAME);
  unsubscribeCounter = onSnapshot(
    colRef,
    (snapshot) => {
      guestsByDni.clear();
      let ingresados = 0;

      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data.estado === "ingresado") {
          ingresados++;
        }
        const normDni = normalizeDni(data.dni);
        if (normDni) {
          guestsByDni.set(normDni, {
            id: docSnap.id,
            token: data.token || docSnap.id,
            ...data
          });
        }
      });

      counterIn.textContent = ingresados;
      counterTotal.textContent = snapshot.size;
    },
    (err) => {
      console.error("Error en contador en vivo:", err);
    }
  );
}

// ==========================================
// PANTALLA COMPLETA DE RESULTADO
// ==========================================
const ICON_SUCCESS = `
  <svg xmlns="http://www.w3.org/2000/svg" class="w-14 h-14 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
    <path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />
  </svg>
`;

const ICON_ERROR = `
  <svg xmlns="http://www.w3.org/2000/svg" class="w-14 h-14 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
  </svg>
`;

const ICON_WARNING = `
  <svg xmlns="http://www.w3.org/2000/svg" class="w-14 h-14 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
    <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
  </svg>
`;

function hideResultOverlay() {
  if (resetTimerId) {
    clearTimeout(resetTimerId);
    resetTimerId = null;
  }
  resultOverlay.classList.add("hidden");
  resultOverlay.classList.remove("flex", "bg-emerald-600", "bg-red-600");
  isProcessing = false;
  btnManualValidate.disabled = false;
}

function showResultOverlay({ type, badge, title, person, timeText, subtitle }) {
  if (resetTimerId) {
    clearTimeout(resetTimerId);
    resetTimerId = null;
  }

  resultOverlay.classList.remove("hidden", "bg-emerald-600", "bg-red-600");
  resultOverlay.classList.add("flex", type === "success" ? "bg-emerald-600" : "bg-red-600");

  overlayBadge.textContent = badge;
  overlayTitle.textContent = title;

  if (type === "success") {
    overlayIcon.innerHTML = ICON_SUCCESS;
  } else if (type === "duplicate") {
    overlayIcon.innerHTML = ICON_WARNING;
  } else {
    overlayIcon.innerHTML = ICON_ERROR;
  }

  if (person) {
    overlayName.textContent = `${person.nombre ?? ""} ${person.apellido ?? ""}`.trim();
    overlayDni.textContent = `DNI: ${person.dni ?? "-"}`;
    overlayPerson.classList.remove("hidden");

    if (timeText) {
      overlayTime.textContent = timeText;
      overlayTime.classList.remove("hidden");
    } else {
      overlayTime.classList.add("hidden");
    }
  } else {
    overlayPerson.classList.add("hidden");
    overlayTime.classList.add("hidden");
  }

  if (subtitle) {
    overlaySubtitle.textContent = subtitle;
    overlaySubtitle.classList.remove("hidden");
  } else {
    overlaySubtitle.classList.add("hidden");
  }

  // Mantener bloqueado durante 2.5 segundos (o hasta presionar "Siguiente")
  resetTimerId = setTimeout(() => {
    hideResultOverlay();
  }, RESULT_LOCK_MS);
}

btnNext.addEventListener("click", hideResultOverlay);

// ==========================================
// VALIDACIÓN ATÓMICA ANTI-DOBLE INGRESO
// ==========================================
async function validateAndAdmitToken(rawToken, sourceLabel = "Escaneo QR") {
  if (isProcessing) return;
  isProcessing = true;
  btnManualValidate.disabled = true;

  const token = String(rawToken ?? "").trim();

  // Evitar errores de ruta en Firestore si se escanea un QR ajeno (ej. una URL con "/")
  if (!token || token.includes("/")) {
    vibrate([300, 100, 300]);
    playErrorSound();
    showResultOverlay({
      type: "error",
      badge: sourceLabel,
      title: "QR INVÁLIDO / NO REGISTRADO",
      subtitle: "El código escaneado no pertenece a esta fiesta."
    });
    return;
  }

  try {
    const guestRef = doc(db, COLLECTION_NAME, token);

    const outcome = await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(guestRef);

      if (!snap.exists()) {
        return { status: "not_found" };
      }

      const data = snap.data();

      if (data.estado === "ingresado") {
        return { status: "already_in", data };
      }

      if (data.estado === "pendiente") {
        transaction.update(guestRef, {
          estado: "ingresado",
          fechaIngreso: serverTimestamp()
        });
        return { status: "allowed", data };
      }

      return { status: "not_found" };
    });

    if (outcome.status === "allowed") {
      vibrate([150]);
      playSuccessBeep();
      showResultOverlay({
        type: "success",
        badge: sourceLabel,
        title: "ACCESO PERMITIDO",
        person: outcome.data
      });
    } else if (outcome.status === "already_in") {
      vibrate([300, 100, 300]);
      playDuplicateAlertSound();
      const horaIngreso = formatTime(outcome.data.fechaIngreso);
      showResultOverlay({
        type: "duplicate",
        badge: sourceLabel,
        title: "¡YA INGRESÓ!",
        person: outcome.data,
        timeText: `Hora de ingreso: ${horaIngreso}`
      });
    } else {
      vibrate([300, 100, 300]);
      playErrorSound();
      showResultOverlay({
        type: "error",
        badge: sourceLabel,
        title: "QR INVÁLIDO / NO REGISTRADO",
        subtitle: "Este código no existe en la lista de invitados."
      });
    }
  } catch (err) {
    console.error("Error en transacción de validación:", err);
    vibrate([300, 100, 300]);
    playErrorSound();
    showResultOverlay({
      type: "error",
      badge: "Error de red",
      title: "ERROR AL VALIDAR",
      subtitle: "Verificá la conexión a internet e intentá de nuevo."
    });
  }
}

// ==========================================
// CÁMARA QR (html5-qrcode)
// ==========================================
function setCameraUiState(state, message) {
  cameraStatus.textContent = message;
  cameraDot.classList.remove("bg-emerald-400", "bg-amber-400", "bg-red-500", "animate-pulse");

  if (state === "active") {
    cameraDot.classList.add("bg-emerald-400");
    cameraErrorBox.classList.add("hidden");
    btnRetryCamera.classList.add("hidden");
  } else if (state === "loading") {
    cameraDot.classList.add("bg-amber-400", "animate-pulse");
    cameraErrorBox.classList.add("hidden");
    btnRetryCamera.classList.add("hidden");
  } else {
    cameraDot.classList.add("bg-red-500");
    cameraErrorMsg.textContent = message;
    cameraErrorBox.classList.remove("hidden");
    btnRetryCamera.classList.remove("hidden");
  }
}

async function startCameraScanner() {
  setCameraUiState("loading", "Iniciando cámara trasera...");

  try {
    if (!html5QrCode) {
      html5QrCode = new window.Html5Qrcode("qr-reader");
    } else if (html5QrCode.isScanning) {
      await html5QrCode.stop();
    }

    await html5QrCode.start(
      { facingMode: "environment" },
      {
        fps: 10,
        qrbox: (viewfinderWidth, viewfinderHeight) => {
          const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
          const size = Math.max(180, Math.floor(minEdge * 0.72));
          return { width: size, height: size };
        },
        aspectRatio: 1.0
      },
      (decodedText) => {
        if (isProcessing) return;
        validateAndAdmitToken(decodedText, "Escaneo QR");
      },
      () => {
        // Errores frame a frame cuando no hay QR en cuadro: se ignoran silenciosamente
      }
    );

    setCameraUiState("active", "Cámara activa · Listo para escanear");
  } catch (err) {
    console.error("Error al iniciar la cámara:", err);
    setCameraUiState(
      "error",
      "No se pudo abrir la cámara trasera. Verificá los permisos del navegador (requiere HTTPS)."
    );
  }
}

btnRetryCamera.addEventListener("click", startCameraScanner);
btnRetryCameraOverlay.addEventListener("click", startCameraScanner);

// ==========================================
// RESPALDO MANUAL POR DNI
// ==========================================
manualDniForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (isProcessing) return;

  const dniNorm = normalizeDni(manualDniInput.value);
  if (!dniNorm) return;

  // Buscar primero en cache en vivo
  let guest = guestsByDni.get(dniNorm);

  // Respaldo: si aún no cargó la cache o no estaba en el Map, consultar Firestore por dni
  if (!guest) {
    try {
      const q = query(collection(db, COLLECTION_NAME), where("dni", "==", dniNorm));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const firstDoc = snap.docs[0];
        guest = { id: firstDoc.id, token: firstDoc.data().token || firstDoc.id, ...firstDoc.data() };
      }
    } catch (err) {
      console.error("Error buscando DNI manual:", err);
    }
  }

  manualDniInput.value = "";
  manualDniInput.blur();

  if (!guest) {
    isProcessing = true;
    btnManualValidate.disabled = true;
    vibrate([300, 100, 300]);
    playErrorSound();
    showResultOverlay({
      type: "error",
      badge: "Ingreso Manual",
      title: "QR INVÁLIDO / NO REGISTRADO",
      subtitle: `No se encontró ningún invitado con DNI ${dniNorm}.`
    });
    return;
  }

  // Ejecutar la misma validación atómica con runTransaction
  await validateAndAdmitToken(guest.token || guest.id, "Ingreso Manual");
});

// ==========================================
// INICIALIZACIÓN CON GOOGLE AUTH
// ==========================================
btnScannerLogout.addEventListener("click", logout);

async function stopScannerSession() {
  if (unsubscribeCounter) {
    unsubscribeCounter();
    unsubscribeCounter = null;
  }
  if (html5QrCode && html5QrCode.isScanning) {
    try {
      await html5QrCode.stop();
    } catch (_) {
      // Ignorar si ya estaba detenida
    }
  }
  scannerStarted = false;
  scannerApp.classList.add("hidden");
}

initAuthGuard({
  onAuthorized() {
    scannerApp.classList.remove("hidden");
    startLiveCounter();
    if (!scannerStarted) {
      scannerStarted = true;
      startCameraScanner();
    }
  },
  onUnauthorized() {
    stopScannerSession();
  }
});
