import { auth, db, googleProvider } from "./firebase-config.js";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";

// ==========================================
// CONFIGURACIÓN DE SUPER ADMIN INICIAL
// ==========================================
export const SUPER_ADMIN_EMAILS = ["belidavalos.bd@gmail.com"];
export const USERS_COLLECTION = "usuarios";
export const INVITATIONS_COLLECTION = "invitaciones";
export const TICKET_REQUESTS_COLLECTION = "solicitudes_entradas";

export function isBootstrapSuperAdmin(email) {
  return SUPER_ADMIN_EMAILS.includes(String(email ?? "").trim().toLowerCase());
}

export async function logout() {
  await signOut(auth);
}

// ==========================================
// UI DEL GATE DE AUTENTICACIÓN (COMPARTIDO)
// ==========================================
const GOOGLE_ICON_SVG = `
  <svg class="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
  </svg>
`;

function ensureAuthGateElement() {
  let gate = document.getElementById("auth-gate");
  if (gate) return gate;

  gate = document.createElement("div");
  gate.id = "auth-gate";
  gate.className = "fixed inset-0 z-50 flex items-center justify-center bg-zinc-100/95 dark:bg-zinc-950/95 backdrop-blur-sm p-4";
  gate.innerHTML = `
    <div id="auth-card" class="bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 border border-zinc-200 dark:border-zinc-800 rounded-2xl shadow-2xl w-full max-w-sm p-7 sm:p-8 text-center">
      <p class="text-2xl font-black tracking-[0.25em] uppercase text-zinc-950 dark:text-white mb-1">CHAPTER</p>
      <div id="auth-content" class="mt-4"></div>
    </div>
  `;
  document.body.appendChild(gate);
  return gate;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function mapAuthError(err) {
  switch (err?.code) {
    case "auth/popup-closed-by-user":
      return "Cerraste la ventana de Google antes de completar el inicio de sesión.";
    case "auth/unauthorized-domain":
      return "Este dominio todavía no está autorizado en Firebase Authentication.";
    case "auth/email-already-in-use":
      return "Ese correo ya tiene cuenta. Probá en la pestaña 'Iniciar sesión'.";
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return "Correo o contraseña incorrectos.";
    case "auth/weak-password":
      return "La contraseña debe tener al menos 6 caracteres.";
    case "auth/invalid-email":
      return "Ingresá un correo electrónico válido.";
    case "auth/operation-not-allowed":
      return "Falta activar 'Correo electrónico/contraseña' en Firebase Authentication.";
    default:
      return "No se pudo completar el acceso. Intentá nuevamente.";
  }
}

function showGateState(state, { user = null, errorMsg = "", infoMsg = "" } = {}) {
  const gate = ensureAuthGateElement();
  const content = gate.querySelector("#auth-content");

  gate.classList.remove("hidden");
  gate.classList.add("flex");

  if (state === "loading") {
    content.innerHTML = `
      <div class="py-6 flex flex-col items-center gap-3">
        <div class="w-8 h-8 border-2 border-zinc-300 dark:border-zinc-700 border-t-zinc-950 dark:border-t-emerald-400 rounded-full animate-spin"></div>
        <p class="text-sm text-zinc-500 dark:text-zinc-400">Verificando sesión...</p>
      </div>
    `;
    return;
  }

  if (state === "login") {
    content.innerHTML = `
      <p class="text-sm text-zinc-500 dark:text-zinc-400 mb-5">Iniciá sesión para acceder al panel.</p>
      <button
        id="btn-google-login"
        type="button"
        class="w-full flex items-center justify-center gap-3 bg-white hover:bg-zinc-50 active:bg-zinc-100 text-zinc-900 font-semibold text-sm py-3 px-4 rounded-xl border border-zinc-300 shadow-xs transition cursor-pointer"
      >
        ${GOOGLE_ICON_SVG}
        Continuar con Google
      </button>

      <div class="my-4 flex items-center gap-3">
        <div class="h-px flex-1 bg-zinc-200 dark:bg-zinc-800"></div>
        <span class="text-[11px] uppercase tracking-wider text-zinc-400">o con otro correo</span>
        <div class="h-px flex-1 bg-zinc-200 dark:bg-zinc-800"></div>
      </div>

      <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 mb-3 text-xs font-semibold">
        <button type="button" id="tab-email-login" class="py-1.5 rounded-lg bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs transition cursor-pointer">Iniciar sesión</button>
        <button type="button" id="tab-email-register" class="py-1.5 rounded-lg text-zinc-500 dark:text-zinc-400 transition cursor-pointer">Crear cuenta</button>
      </div>

      <form id="email-auth-form" class="space-y-2.5 text-left">
        <input
          id="email-auth-input"
          type="email"
          required
          autocomplete="email"
          placeholder="tuemail@hotmail.com"
          class="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
        <input
          id="password-auth-input"
          type="password"
          required
          minlength="6"
          autocomplete="current-password"
          placeholder="Contraseña (mín. 6 caracteres)"
          class="w-full bg-zinc-50 dark:bg-zinc-950 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 rounded-xl px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
        <button
          id="btn-email-submit"
          type="submit"
          class="w-full bg-zinc-950 dark:bg-emerald-600 hover:bg-zinc-800 dark:hover:bg-emerald-500 text-white font-semibold text-sm py-2.5 rounded-xl transition cursor-pointer"
        >
          Iniciar sesión
        </button>
        <div id="forgot-password-wrap" class="text-center pt-0.5">
          <button type="button" id="btn-forgot-password" class="text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white underline cursor-pointer">
            ¿Olvidaste tu contraseña?
          </button>
        </div>
      </form>

      ${
        errorMsg
          ? `<p class="mt-3 text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 rounded-xl px-3 py-2">${escapeHtml(errorMsg)}</p>`
          : ""
      }
      ${
        infoMsg
          ? `<p class="mt-3 text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 rounded-xl px-3 py-2">${escapeHtml(infoMsg)}</p>`
          : ""
      }
      <div class="mt-5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
        <a href="entrada.html" class="text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white font-medium transition">
          ¿Sos invitado? Obtené o descargá tu entrada →
        </a>
      </div>
    `;

    let authMode = "login";
    const tabLogin = content.querySelector("#tab-email-login");
    const tabRegister = content.querySelector("#tab-email-register");
    const emailForm = content.querySelector("#email-auth-form");
    const emailInput = content.querySelector("#email-auth-input");
    const passInput = content.querySelector("#password-auth-input");
    const submitBtn = content.querySelector("#btn-email-submit");
    const forgotWrap = content.querySelector("#forgot-password-wrap");
    const forgotBtn = content.querySelector("#btn-forgot-password");

    function setAuthMode(mode) {
      authMode = mode;
      const isLogin = mode === "login";
      tabLogin.className = isLogin
        ? "py-1.5 rounded-lg bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs transition cursor-pointer"
        : "py-1.5 rounded-lg text-zinc-500 dark:text-zinc-400 transition cursor-pointer";
      tabRegister.className = !isLogin
        ? "py-1.5 rounded-lg bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs transition cursor-pointer"
        : "py-1.5 rounded-lg text-zinc-500 dark:text-zinc-400 transition cursor-pointer";
      submitBtn.textContent = isLogin ? "Iniciar sesión" : "Crear cuenta";
      passInput.autocomplete = isLogin ? "current-password" : "new-password";
      forgotWrap.classList.toggle("hidden", !isLogin);
    }

    tabLogin.addEventListener("click", () => setAuthMode("login"));
    tabRegister.addEventListener("click", () => setAuthMode("register"));

    emailForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = emailInput.value.trim().toLowerCase();
      const password = passInput.value;
      if (!email || !password) return;

      submitBtn.disabled = true;
      submitBtn.classList.add("opacity-60");
      try {
        if (authMode === "register") {
          await createUserWithEmailAndPassword(auth, email, password);
        } else {
          await signInWithEmailAndPassword(auth, email, password);
        }
      } catch (err) {
        console.error("Error acceso por email:", err);
        showGateState("login", { errorMsg: mapAuthError(err) });
      }
    });

    forgotBtn.addEventListener("click", async () => {
      const email = emailInput.value.trim().toLowerCase();
      if (!email) {
        showGateState("login", { errorMsg: "Escribí primero tu correo arriba para enviarte el link de recuperación." });
        return;
      }
      try {
        await sendPasswordResetEmail(auth, email);
        showGateState("login", { infoMsg: `Te enviamos un correo a ${email} para restablecer tu contraseña.` });
      } catch (err) {
        showGateState("login", { errorMsg: mapAuthError(err) });
      }
    });

    const btn = content.querySelector("#btn-google-login");
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      btn.classList.add("opacity-60");
      try {
        await signInWithPopup(auth, googleProvider);
      } catch (err) {
        console.error("Error al iniciar sesión con Google:", err);
        showGateState("login", { errorMsg: mapAuthError(err) });
      }
    });
    return;
  }

  if (state === "pending") {
    const email = escapeHtml(user?.email || "");
    const name = escapeHtml(user?.displayName || "");
    content.innerHTML = `
      <div class="mx-auto w-12 h-12 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mb-3">
        <svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
        </svg>
      </div>
      <h2 class="text-lg font-bold text-zinc-900">Solicitud enviada</h2>
      <p class="text-sm text-zinc-500 mt-1.5 leading-relaxed">
        Tu cuenta está esperando la aprobación del <strong>Super Admin</strong>. Esta pantalla se habilitará automáticamente apenas te aprueben.
      </p>
      <div class="mt-4 bg-zinc-50 border border-zinc-200 rounded-xl p-3 text-xs text-zinc-600">
        <p class="font-semibold text-zinc-800">${name}</p>
        <p class="truncate">${email}</p>
      </div>
      <button
        id="btn-gate-logout"
        type="button"
        class="mt-5 w-full bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-semibold text-sm py-2.5 rounded-xl transition cursor-pointer"
      >
        Cerrar sesión
      </button>
    `;
    content.querySelector("#btn-gate-logout").addEventListener("click", logout);
    return;
  }

  if (state === "rejected") {
    const email = escapeHtml(user?.email || "");
    content.innerHTML = `
      <div class="mx-auto w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mb-3">
        <svg xmlns="http://www.w3.org/2000/svg" class="w-6 h-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
        </svg>
      </div>
      <h2 class="text-lg font-bold text-zinc-900">Acceso rechazado</h2>
      <p class="text-sm text-zinc-500 mt-1.5 leading-relaxed">
        El Super Admin no autorizó el acceso para <strong>${email}</strong>.
      </p>
      <button
        id="btn-gate-logout"
        type="button"
        class="mt-5 w-full bg-zinc-950 hover:bg-zinc-800 text-white font-semibold text-sm py-2.5 rounded-xl transition cursor-pointer"
      >
        Usar otra cuenta
      </button>
    `;
    content.querySelector("#btn-gate-logout").addEventListener("click", logout);
  }
}

function hideGate() {
  const gate = document.getElementById("auth-gate");
  if (!gate) return;
  gate.classList.add("hidden");
  gate.classList.remove("flex");
}

// ==========================================
// GUARD PRINCIPAL DE AUTENTICACIÓN Y ROLES
// ==========================================
export function initAuthGuard({ onAuthorized, onUnauthorized }) {
  let unsubscribeUserDoc = null;

  showGateState("loading");

  onAuthStateChanged(auth, async (user) => {
    if (unsubscribeUserDoc) {
      unsubscribeUserDoc();
      unsubscribeUserDoc = null;
    }

    if (!user) {
      onUnauthorized?.();
      showGateState("login");
      return;
    }

    const email = String(user.email ?? "").trim().toLowerCase();
    const userRef = doc(db, USERS_COLLECTION, user.uid);

    // Si es Super Admin inicial, asegurar su documento y escuchar cambios (ej. apodo) en tiempo real
    if (isBootstrapSuperAdmin(email)) {
      const baseProfile = {
        uid: user.uid,
        email,
        nombre: user.displayName || email,
        foto: user.photoURL || null,
        rol: "superadmin",
        estado: "aprobado"
      };

      setDoc(
        userRef,
        {
          ...baseProfile,
          actualizadoEn: serverTimestamp()
        },
        { merge: true }
      ).catch((err) => console.error("Error sincronizando perfil Super Admin:", err));

      hideGate();
      onAuthorized({ user, profile: baseProfile, isSuperAdmin: true });

      unsubscribeUserDoc = onSnapshot(
        userRef,
        (snap) => {
          if (!snap.exists()) return;
          const liveProfile = { ...baseProfile, ...snap.data(), rol: "superadmin", estado: "aprobado" };
          onAuthorized({ user, profile: liveProfile, isSuperAdmin: true });
        },
        (err) => console.warn("No se pudo escuchar perfil Super Admin:", err)
      );
      return;
    }

    // Para cualquier otro usuario: escuchar su estado en Firestore en tiempo real
    showGateState("loading");

    unsubscribeUserDoc = onSnapshot(
      userRef,
      async (snap) => {
        if (!snap.exists()) {
          // Verificar si existe una invitación de staff pre-aprobada para este email
          let invitedRole = null;
          let invitedApodo = "";
          try {
            const invSnap = await getDoc(doc(db, INVITATIONS_COLLECTION, email));
            if (invSnap.exists()) {
              const invData = invSnap.data();
              invitedRole = invData.rol === "superadmin" ? "superadmin" : "admin";
              invitedApodo = String(invData.apodo ?? "").trim();
            }
          } catch (invErr) {
            console.warn("No se pudo verificar invitación:", invErr);
          }

          // Si NO fue invitado como staff, verificar si ya es un Invitado (tiene solicitud de entrada)
          if (!invitedRole) {
            try {
              const guestReqSnap = await getDoc(doc(db, TICKET_REQUESTS_COLLECTION, user.uid));
              if (guestReqSnap.exists()) {
                window.location.replace("./entrada.html");
                return;
              }
            } catch (_) {
              // Ignorar y continuar flujo normal
            }
          }

          try {
            await setDoc(userRef, {
              uid: user.uid,
              email,
              nombre: user.displayName || email,
              apodo: invitedApodo,
              foto: user.photoURL || null,
              rol: invitedRole || "admin",
              estado: invitedRole ? "aprobado" : "pendiente",
              solicitadoEn: serverTimestamp()
            });
          } catch (err) {
            console.error("Error creando perfil de usuario:", err);
            onUnauthorized?.();
            showGateState("login", {
              errorMsg: "No se pudo registrar tu acceso. Revisá las reglas de Firestore."
            });
          }
          return;
        }

        const profile = { id: snap.id, ...snap.data() };

        if (profile.estado === "aprobado") {
          hideGate();
          onAuthorized({
            user,
            profile,
            isSuperAdmin: profile.rol === "superadmin"
          });
        } else if (profile.estado === "rechazado") {
          onUnauthorized?.();
          showGateState("rejected", { user });
        } else {
          onUnauthorized?.();
          showGateState("pending", { user });
        }
      },
      (err) => {
        console.error("Error leyendo estado del usuario:", err);
        onUnauthorized?.();
        showGateState("login", {
          errorMsg: "Error al verificar tus permisos en Firestore."
        });
      }
    );
  });
}
