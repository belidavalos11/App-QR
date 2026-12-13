// ==========================================
// RENDERIZADOR COMPARTIDO DE ENTRADA QR (CHAPTER)
// ==========================================
const TICKET_TEMPLATE_SRC = "./assets/ticket-template.jpg?v=2";
let ticketTemplateImgPromise = null;

function loadTicketTemplate() {
  if (!ticketTemplateImgPromise) {
    ticketTemplateImgPromise = new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(err);
      img.src = TICKET_TEMPLATE_SRC;
    });
  }
  return ticketTemplateImgPromise;
}

/**
 * Dibuja la entrada completa (flyer CHAPTER + QR con token + Nombre y Apellido) en un <canvas>.
 */
export async function renderTicketCanvas(canvas, { nombre, apellido, token }) {
  const fullName = `${nombre ?? ""} ${apellido ?? ""}`.trim();

  const SCALE = 2;
  const BASE_W = 576;
  const BASE_H = 1024;
  const canvasWidth = BASE_W * SCALE;
  const canvasHeight = BASE_H * SCALE;

  canvas.width = canvasWidth;
  canvas.height = canvasHeight;

  const ctx = canvas.getContext("2d");

  try {
    const templateImg = await loadTicketTemplate();
    ctx.drawImage(templateImg, 0, 0, canvasWidth, canvasHeight);
  } catch (err) {
    console.error("No se pudo cargar la plantilla de entrada:", err);
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);
  }

  // Coordenadas exactas del recuadro blanco interior (preservando el brillo amarillo)
  const boxX = 166 * SCALE;
  const boxY = 573 * SCALE;
  const boxSize = 243 * SCALE;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(boxX, boxY, boxSize, boxSize);

  // Generar QR conteniendo ÚNICAMENTE el token
  const offscreen = document.createElement("canvas");
  await window.QRCode.toCanvas(offscreen, token, {
    width: boxSize,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#000000",
      light: "#ffffff"
    }
  });

  ctx.drawImage(offscreen, boxX, boxY, boxSize, boxSize);

  // Imprimir Nombre y Apellido en el espacio negro justo arriba del recuadro QR
  const displayName = fullName.toUpperCase();
  const maxTextWidth = (BASE_W - 64) * SCALE;
  let fontSize = 18 * SCALE;

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  while (ctx.measureText(displayName).width > maxTextWidth && fontSize > 11 * SCALE) {
    fontSize -= 2;
    ctx.font = `800 ${fontSize}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  }

  ctx.save();
  ctx.shadowColor = "rgba(250, 204, 21, 0.45)";
  ctx.shadowBlur = 10 * SCALE;
  ctx.fillStyle = "#fef08a";
  ctx.fillText(displayName, canvasWidth / 2, 549 * SCALE);
  ctx.restore();
}

export function downloadTicketCanvas(canvas, { nombre, apellido, dni }) {
  const safeName = `${nombre ?? ""}_${apellido ?? ""}_${dni ?? ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_");

  const link = document.createElement("a");
  link.download = `CHAPTER_${safeName}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
}
