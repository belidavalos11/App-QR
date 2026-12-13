// ==========================================
// GESTIÓN DE TEMA CLARO / OSCURO (COMPARTIDO)
// ==========================================
const THEME_STORAGE_KEY = "chapter_theme";

export function getTheme() {
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === "light" || saved === "dark") return saved;
  return "dark";
}

export function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  localStorage.setItem(THEME_STORAGE_KEY, isDark ? "dark" : "light");
  syncToggleButtons(isDark);
}

function syncToggleButtons(isDark) {
  document.querySelectorAll("[data-theme-toggle]").forEach((pill) => {
    pill.setAttribute("aria-pressed", String(isDark));
    const sunEl = pill.querySelector("[data-theme-sun]");
    const moonEl = pill.querySelector("[data-theme-moon]");

    if (sunEl) {
      sunEl.classList.toggle("bg-amber-400", !isDark);
      sunEl.classList.toggle("text-zinc-950", !isDark);
      sunEl.classList.toggle("shadow-xs", !isDark);
      sunEl.classList.toggle("text-zinc-400", isDark);
    }
    if (moonEl) {
      moonEl.classList.toggle("bg-zinc-700", isDark);
      moonEl.classList.toggle("text-white", isDark);
      moonEl.classList.toggle("shadow-xs", isDark);
      moonEl.classList.toggle("text-zinc-400", !isDark);
    }
  });
}

export function initThemeToggle() {
  const current = getTheme();
  applyTheme(current);

  document.querySelectorAll("[data-theme-toggle]").forEach((pill) => {
    if (pill.dataset.themeBound === "true") return;
    pill.dataset.themeBound = "true";

    pill.addEventListener("click", (e) => {
      const clickedSun = e.target.closest("[data-theme-sun]");
      const clickedMoon = e.target.closest("[data-theme-moon]");
      if (clickedSun) {
        applyTheme("light");
      } else if (clickedMoon) {
        applyTheme("dark");
      } else {
        applyTheme(getTheme() === "dark" ? "light" : "dark");
      }
    });
  });

  window.addEventListener("storage", (e) => {
    if (e.key === THEME_STORAGE_KEY && (e.newValue === "light" || e.newValue === "dark")) {
      applyTheme(e.newValue);
    }
  });
}
