import net from 'net';
import path from 'path';

const ALLOWED_EXTENSIONS = new Set(['mp4', 'webm', 'mkv', 'mp3', 'm4a', 'avi', 'mov']);

// Private and reserved IPv4 ranges (CIDR-like checks)
function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return false;
  }

  // 127.0.0.0/8 (Loopback)
  if (parts[0] === 127) return true;
  // 10.0.0.0/8 (Private)
  if (parts[0] === 10) return true;
  // 172.16.0.0/12 (Private)
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  // 192.168.0.0/16 (Private)
  if (parts[0] === 192 && parts[1] === 168) return true;
  // 169.254.0.0/16 (Link Local & Cloud Metadata)
  if (parts[0] === 169 && parts[1] === 254) return true;
  // 100.64.0.0/10 (Carrier-grade NAT)
  if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  // 0.0.0.0/8
  if (parts[0] === 0) return true;

  return false;
}

function isBlockedIPAddress(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  const ipVersion = net.isIP(host);

  if (ipVersion === 4) {
    return isPrivateIPv4(host);
  }

  if (ipVersion === 6) {
    // Loopback (::1), unspecified (::), link-local (fe80::/10), unique local (fc00::/7)
    if (host === '::1' || host === '::') return true;
    if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;

    // IPv4-mapped IPv6 addresses: ::ffff:127.0.0.1 or ::ffff:7f00:1
    if (host.startsWith('::ffff:')) {
      const mapped = host.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateIPv4(mapped);
      }
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const high = parseInt(hexParts[0], 16);
        const low = parseInt(hexParts[1], 16);
        if (!isNaN(high) && !isNaN(low)) {
          const ipv4 = `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
          return isPrivateIPv4(ipv4);
        }
      }
    }
  }

  return false;
}

/**
 * Validates and normalizes user input URLs to prevent SSRF and injection.
 */
export function validateAndNormalizeUrl(rawUrl: string): { valid: boolean; url?: string; error?: string } {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, error: 'A valid URL is required.' };
  }

  let trimmed = rawUrl.trim();
  if (trimmed.length > 2048) {
    return { valid: false, error: 'URL exceeds maximum permitted length.' };
  }

  // If user pasted a domain URL without protocol (e.g., youtube.com/watch?v=...), add https://
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) && /^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}([/:?#].*)?$/.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'Malformed URL format. Please enter a full http:// or https:// address.' };
  }

  // Only allow http and https
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'Only HTTP and HTTPS protocols are permitted.' };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    return { valid: false, error: 'Missing hostname in URL.' };
  }

  // Block localhost, internal domains, and metadata endpoints
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '[::1]' ||
    hostname === '::1' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.includes('metadata.google') ||
    hostname.includes('169.254.169.254')
  ) {
    return { valid: false, error: 'Access to localhost, private networks, or metadata services is restricted.' };
  }

  if (isBlockedIPAddress(hostname)) {
    return { valid: false, error: 'Private and local IP addresses are blocked.' };
  }

  try {
    return { valid: true, url: parsed.toString() };
  } catch {
    return { valid: false, error: 'Failed to normalize URL.' };
  }
}

/**
 * Validates that a jobId strictly matches UUID / hex-hyphen format.
 */
export function isValidJobId(jobId: string): boolean {
  return typeof jobId === 'string' && /^[0-9a-fA-F]{8,64}(-[0-9a-fA-F]{4,64})*$/.test(jobId);
}

/**
 * Validates and restricts output extensions to safe media containers.
 */
export function sanitizeOutputExtension(
  ext?: string
): 'mp4' | 'webm' | 'mkv' | 'mp3' | 'm4a' | 'avi' | 'mov' {
  const clean = (ext || 'mp4').toLowerCase().replace(/^\./, '').trim();
  if (ALLOWED_EXTENSIONS.has(clean)) {
    return clean as 'mp4' | 'webm' | 'mkv' | 'mp3' | 'm4a' | 'avi' | 'mov';
  }
  return 'mp4';
}

/**
 * Validates yt-dlp format selector strings to prevent unexpected argument injection.
 */
export function isValidFormatId(formatId: string): boolean {
  if (!formatId || typeof formatId !== 'string' || formatId.length > 500) {
    return false;
  }
  return /^[a-zA-Z0-9_+./:[\]=<>,-]+$/.test(formatId);
}

/**
 * Sanitizes a filename to prevent path traversal and invalid Windows filesystem characters.
 */
export function sanitizeFilename(rawName: string, fallback = 'video'): string {
  if (!rawName) return fallback;

  let clean = rawName
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[\x00-\x1f\x80-\x9f]/g, '')
    .trim();

  clean = clean.replace(/^\.+/, '').trim();

  if (clean.length === 0) return fallback;
  if (clean.length > 120) clean = clean.substring(0, 120);

  return clean;
}

/**
 * Validates that a file path strictly resides within the target directory.
 */
export function isPathSafe(baseDir: string, targetFile: string): boolean {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(baseDir, targetFile);
  return resolvedTarget.startsWith(resolvedBase + path.sep);
}
