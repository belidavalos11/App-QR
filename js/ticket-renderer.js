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

function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob === "function") {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("No se pudo generar la imagen PNG."));
      }, "image/png");
      return;
    }
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const [header, base64] = dataUrl.split(",");
      const mime = header.match(/:(.*?);/)?.[1] || "image/png";
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      resolve(new Blob([bytes], { type: mime }));
    } catch (err) {
      reject(err);
    }
  });
}

export async function downloadTicketCanvas(canvas, { nombre, apellido, dni }) {
  const safeName = `${nombre ?? ""}_${apellido ?? ""}_${dni ?? ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_");
  const fileName = `CHAPTER_${safeName || "Entrada"}.png`;

  const blob = await canvasToPngBlob(canvas);

  // En iOS o navegadores embebidos (WhatsApp/Instagram), a.download suele ignorarse:
  // usar Web Share API con archivo permite guardar directo en la galería
  const ua = navigator.userAgent || "";
  const isIOS = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isInApp = /FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(ua);

  if ((isIOS || isInApp) && typeof navigator.share === "function" && typeof File !== "undefined") {
    const file = new File([blob], fileName, { type: "image/png" });
    if (!navigator.canShare || navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: "Mi Entrada CHAPTER"
        });
        return "shared";
      } catch (err) {
        // Si el usuario canceló la hoja de compartir, no forzar otra acción
        if (err?.name === "AbortError") return "cancelled";
      }
    }
  }

  // Descarga estándar con Blob URL adjuntando el <a> al DOM (funciona en Desktop y Android)
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = fileName;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
  return "downloaded";
}

/**
 * Comparte la entrada QR por WhatsApp:
 * - En celular (Web Share API con archivos): adjunta el PNG directo para elegir WhatsApp y contacto.
 * - En PC / sin soporte de archivos: copia la imagen al portapapeles (o la descarga) y abre wa.me.
 */
export async function shareTicketToWhatsApp(canvas, { nombre, apellido, dni }) {
  const fullName = `${nombre ?? ""} ${apellido ?? ""}`.trim();
  const safeName = `${nombre ?? ""}_${apellido ?? ""}_${dni ?? ""}`
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]/g, "_");
  const fileName = `CHAPTER_${safeName || "Entrada"}.png`;
  const shareText = `¡Hola ${fullName}! Acá tenés tu entrada QR para CHAPTER. Presentala en la puerta junto con tu DNI.`;

  const blob = await canvasToPngBlob(canvas);

  // 1. Celulares (Android/iOS): compartir el archivo PNG directamente (elegir WhatsApp -> contacto)
  if (typeof navigator.share === "function" && typeof File !== "undefined") {
    const file = new File([blob], fileName, { type: "image/png" });
    if (!navigator.canShare || navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({
          files: [file],
          title: `Entrada CHAPTER - ${fullName}`,
          text: shareText
        });
        return "shared";
      } catch (err) {
        if (err?.name === "AbortError") return "cancelled";
      }
    }
  }

  // 2. Fallback Desktop: copiar imagen al portapapeles + descargar si falla + abrir WhatsApp
  let copiedToClipboard = false;
  if (navigator.clipboard && typeof window.ClipboardItem !== "undefined") {
    try {
      await navigator.clipboard.write([new window.ClipboardItem({ "image/png": blob })]);
      copiedToClipboard = true;
    } catch (_) {
      // Si el navegador bloquea copiar imagen, descargamos el archivo
    }
  }

  if (!copiedToClipboard) {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = fileName;
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(objectUrl), 15000);
  }

  const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  window.open(waUrl, "_blank", "noopener,noreferrer");
  return copiedToClipboard ? "whatsapp_clipboard" : "whatsapp_downloaded";
}
