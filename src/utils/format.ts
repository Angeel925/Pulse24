import { CurrencyCode, Offer } from '../types';

export function formatCountdownShort(msRemaining: number): string {
  if (msRemaining <= 0) return 'Expirada';
  const totalSeconds = Math.floor(msRemaining / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours >= 1) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  }
  return `${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
}

export function formatCooldownLabel(msRemaining: number): string {
  if (msRemaining <= 0) return '0h 00m';
  const totalMinutes = Math.ceil(msRemaining / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${String(minutes).padStart(2, '0')}m`;
}

export function formatCountdownFull(msRemaining: number): string {
  if (msRemaining <= 0) return '00h 00m 00s';
  const totalSeconds = Math.floor(msRemaining / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `${String(hours).padStart(2, '0')}h ${String(minutes).padStart(2, '0')}m ${String(
    seconds,
  ).padStart(2, '0')}s`;
}

export function isUrgentOffer(msRemaining: number): boolean {
  return msRemaining > 0 && msRemaining <= 3 * 60 * 60 * 1000;
}

export function formatPrice(amount: number, currency: CurrencyCode = 'USD'): string {
  const isWhole = Number.isInteger(amount);
  const formatted = new Intl.NumberFormat('es-MX', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: isWhole ? 0 : 2,
  }).format(amount);

  if (currency === 'EUR') return `€${formatted}`;
  if (currency === 'MXN') return `$${formatted} MXN`;
  return `$${formatted}`;
}

export function getDiscountPercent(price: number, originalPrice?: number): number | null {
  if (!originalPrice || originalPrice <= price || originalPrice <= 0) return null;
  const pct = Math.round(((originalPrice - price) / originalPrice) * 100);
  return pct >= 5 ? pct : null;
}

function cleanPhoneDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '').replace(/^00/, '');
  if (digits.length >= 8 && digits.length <= 15) {
    return digits;
  }
  return '';
}

export function normalizeWhatsappLink(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return '';
      }
      if (/^(wa\.me|www\.wa\.me)$/i.test(parsed.hostname)) {
        const digits = cleanPhoneDigits(parsed.pathname);
        return digits ? `https://wa.me/${digits}` : trimmed;
      }
      if (/api\.whatsapp\.com$/i.test(parsed.hostname)) {
        const digits = cleanPhoneDigits(parsed.searchParams.get('phone') ?? '');
        return digits ? `https://wa.me/${digits}` : trimmed;
      }
      return parsed.toString();
    } catch {
      return '';
    }
  }
  if (/^wa\.me\//i.test(trimmed)) {
    const digits = cleanPhoneDigits(trimmed.slice(6));
    return digits ? `https://wa.me/${digits}` : `https://${trimmed}`;
  }
  const digits = cleanPhoneDigits(trimmed);
  if (digits) {
    return `https://wa.me/${digits}`;
  }
  return '';
}

export function buildContactUrl(offer: Offer): string {
  const base = offer.whatsappLink.trim();
  const isWa = /wa\.me\/|api\.whatsapp\.com/i.test(base);
  const message = `Hola, vi tu oferta de ${offer.title} en Pulso24 y me interesa`;

  if (!isWa) {
    const digits = cleanPhoneDigits(base);
    if (digits) {
      return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
    }
    try {
      const parsed = new URL(base);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:'
        ? parsed.toString()
        : '#';
    } catch {
      return '#';
    }
  }

  try {
    const parsed = new URL(base.startsWith('http') ? base : `https://${base}`);
    if (/^(wa\.me|www\.wa\.me)$/i.test(parsed.hostname)) {
      const digits = cleanPhoneDigits(parsed.pathname);
      if (digits) {
        return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
      }
    }
    if (/api\.whatsapp\.com$/i.test(parsed.hostname)) {
      const digits = cleanPhoneDigits(parsed.searchParams.get('phone') ?? '');
      if (digits) {
        return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
      }
    }
    parsed.searchParams.set('text', message);
    return parsed.toString();
  } catch {
    const separator = base.includes('?') ? '&' : '?';
    return `${base}${separator}text=${encodeURIComponent(message)}`;
  }
}

export function buildOfferShareUrl(offer: Offer): string {
  const url = new URL('/', window.location.origin);
  url.searchParams.set('oferta', offer.id);
  return url.toString();
}

export async function shareOffer(
  offer: Offer,
): Promise<'shared' | 'copied' | 'cancelled' | 'failed'> {
  const url = buildOfferShareUrl(offer);
  const text = `${offer.title} — ${formatPrice(offer.price, offer.currency)} en Pulso24`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: offer.title,
        text,
        url,
      });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'cancelled';
      }
      // Fall through to clipboard copy if share API is unsupported in this frame
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return 'copied';
    } catch {
      // Fall through to execCommand fallback
    }
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = url;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok ? 'copied' : 'failed';
  } catch {
    return 'failed';
  }
}

export function isValidImageUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:image/')) return true;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function compressImageFile(file: File, maxDimension = 960, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecciona un archivo de imagen válido (JPG, PNG o WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.onload = () => {
      const result = reader.result;
      if (typeof result !== 'string') {
        reject(new Error('Formato de imagen inválido.'));
        return;
      }

      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo procesar la imagen.'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = result;
    };
    reader.readAsDataURL(file);
  });
}

export function formatUnlockDate(timestamp: number): string {
  return new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(timestamp));
}

export function formatDateKeySpanish(dateKey: string, dayOffset?: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const label = new Intl.DateTimeFormat('es-MX', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(dt);

  if (dayOffset === 0) return `hoy (${label})`;
  if (dayOffset === 1) return `mañana (${label})`;
  return label;
}
