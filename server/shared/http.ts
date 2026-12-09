export function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isDisallowedHost(hostname: string): boolean {
  const lower = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!lower) return true;
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.localhost') ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^127\./.test(lower)) return true;
  if (/^10\./.test(lower)) return true;
  if (/^192\.168\./.test(lower)) return true;
  if (/^169\.254\./.test(lower)) return true;
  const m172 = lower.match(/^172\.(\d+)\./);
  if (m172) {
    const second = Number(m172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  if (/^(fc|fd|fe80)/i.test(lower)) return true;
  return false;
}

export function isValidPublicHttpsUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isDisallowedHost(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export function normalizeHttpOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'MY_APP_URL') return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    if (parsed.username || parsed.password) return '';
    return `${parsed.protocol}//${parsed.host}`;
  } catch {
    return '';
  }
}

export function toPublicShareOrigin(origin: string): string {
  if (!origin) return '';
  if (/^https:\/\/ais-dev-[a-z0-9-]+\.run\.app$/i.test(origin)) {
    return origin.replace(/^https:\/\/ais-dev-/i, 'https://ais-pre-');
  }
  return origin;
}

export function resolvePublicSiteUrl(options: {
  bodySiteUrl?: unknown;
  forwardedProto?: string;
  host?: string;
  protocol?: string;
}): string {
  const rawVercelUrl =
    process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL || '';
  const vercelOrigin = rawVercelUrl
    ? normalizeHttpOrigin(
        /^https?:\/\//i.test(rawVercelUrl.trim())
          ? rawVercelUrl.trim()
          : `https://${rawVercelUrl.trim()}`
      )
    : '';
  const envOrigin =
    normalizeHttpOrigin(
      process.env.APP_URL || process.env.URL || process.env.DEPLOY_PRIME_URL || ''
    ) || vercelOrigin;
  if (envOrigin) return toPublicShareOrigin(envOrigin);

  const clientOrigin = normalizeHttpOrigin(cleanStr(options.bodySiteUrl, 300));
  if (clientOrigin) return toPublicShareOrigin(clientOrigin);

  const host = (options.host || '').trim();
  if (host && /^[a-zA-Z0-9.:-]+$/.test(host)) {
    const forwardedProto = String(options.forwardedProto || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const proto =
      forwardedProto === 'http' || forwardedProto === 'https'
        ? forwardedProto
        : options.protocol === 'https'
        ? 'https'
        : 'http';
    return toPublicShareOrigin(normalizeHttpOrigin(`${proto}://${host}`));
  }
  return '';
}

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

export function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
      ...extraHeaders,
    },
  });
}

export function methodNotAllowedResponse(allowedMethods: string[]): Response {
  return jsonResponse(
    405,
    { error: 'Method not allowed' },
    { Allow: allowedMethods.join(', ') }
  );
}

export async function parseJsonBody<T = Record<string, unknown>>(
  req: Request,
  maxBytes = 262_144
): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const lenHeader = req.headers.get('content-length');
  if (lenHeader && Number(lenHeader) > maxBytes) {
    return {
      ok: false,
      response: jsonResponse(413, { error: 'Payload too large' }),
    };
  }
  try {
    const rawText = await req.text();
    if (Buffer.byteLength(rawText, 'utf8') > maxBytes) {
      return {
        ok: false,
        response: jsonResponse(413, { error: 'Payload too large' }),
      };
    }
    if (!rawText.trim()) {
      return { ok: true, data: {} as T };
    }
    const parsed = JSON.parse(rawText) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        ok: false,
        response: jsonResponse(400, { error: 'JSON object body required' }),
      };
    }
    return { ok: true, data: parsed as T };
  } catch {
    return {
      ok: false,
      response: jsonResponse(400, { error: 'Invalid JSON request body' }),
    };
  }
}
