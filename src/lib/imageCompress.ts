export interface CompressedReceiptImage {
  base64: string;
  mimeType: 'image/jpeg';
  previewDataUrl: string;
}

const MAX_RAW_SIZE_BYTES = 15 * 1024 * 1024;

function loadImageFromFile(file: File): Promise<{
  width: number;
  height: number;
  img: HTMLImageElement;
  cleanup: () => void;
}> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        img,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Não foi possível abrir a imagem selecionada.'));
    };
    img.src = objectUrl;
  });
}

export async function compressReceiptImage(
  file: File,
  maxDimension = 1280,
  quality = 0.82
): Promise<CompressedReceiptImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }
  if (file.size > MAX_RAW_SIZE_BYTES) {
    throw new Error('A foto excede o limite de 15 MB.');
  }

  const loaded = await loadImageFromFile(file);
  try {
    const scale = Math.min(1, maxDimension / Math.max(loaded.width, loaded.height, 1));
    const targetW = Math.max(1, Math.round(loaded.width * scale));
    const targetH = Math.max(1, Math.round(loaded.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível preparar a imagem para leitura.');
    }

    // White background prevents transparent PNGs/WebPs from turning black in JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(loaded.img, 0, 0, targetW, targetH);

    const previewDataUrl = canvas.toDataURL('image/jpeg', quality);
    const commaIdx = previewDataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? previewDataUrl.slice(commaIdx + 1) : previewDataUrl;

    return {
      base64,
      mimeType: 'image/jpeg',
      previewDataUrl,
    };
  } finally {
    loaded.cleanup();
  }
}

export async function compressAvatarImage(
  file: File,
  size = 256,
  quality = 0.82
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione uma imagem válida (JPG, PNG ou WebP).');
  }
  if (file.size > MAX_RAW_SIZE_BYTES) {
    throw new Error('A imagem excede o limite de 15 MB.');
  }

  const loaded = await loadImageFromFile(file);
  try {
    const side = Math.min(loaded.width, loaded.height);
    const sx = Math.max(0, Math.round((loaded.width - side) / 2));
    const sy = Math.max(0, Math.round((loaded.height - side) / 2));

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível preparar a foto de perfil.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(loaded.img, sx, sy, side, side, 0, 0, size, size);

    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length > 95_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.65);
    }
    return dataUrl;
  } finally {
    loaded.cleanup();
  }
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Imagem inválida para envio.');
  }
  const header = dataUrl.slice(0, commaIdx);
  const base64 = dataUrl.slice(commaIdx + 1);
  const mimeMatch = /^data:([^;]+);base64/i.exec(header);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';

  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
