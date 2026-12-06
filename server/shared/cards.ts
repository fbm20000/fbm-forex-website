import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import {
  buildOutcomeCardSvg,
  buildSignalCardSvg,
  getSignalCardMeta,
} from '../../src/utils/signalCardSvg.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

let resvgInitPromise: Promise<void> | null = null;
let cachedFontBuffers: Uint8Array[] | null = null;
const signalCardPngCache = new Map<string, Buffer>();

function resolveExistingPath(candidates: string[]): string | null {
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

function getWasmPath(): string {
  const candidates: string[] = [];
  try {
    candidates.push(require.resolve('@resvg/resvg-wasm/index_bg.wasm'));
  } catch {
    // Ignore module resolve error in bundled serverless envs
  }
  candidates.push(
    path.resolve(process.cwd(), 'node_modules', '@resvg', 'resvg-wasm', 'index_bg.wasm'),
    path.resolve(__dirname, '..', '..', 'node_modules', '@resvg', 'resvg-wasm', 'index_bg.wasm'),
    '/var/task/node_modules/@resvg/resvg-wasm/index_bg.wasm'
  );
  const found = resolveExistingPath(candidates);
  if (!found) {
    throw new Error('Unable to locate @resvg/resvg-wasm WASM binary');
  }
  return found;
}

function resolveFontsDir(): string | null {
  return resolveExistingPath([
    path.resolve(process.cwd(), 'assets', 'fonts'),
    path.resolve(__dirname, '..', '..', 'assets', 'fonts'),
    '/var/task/assets/fonts',
  ]);
}

export function resolveStaticTradeAsset(fileName: string): string | null {
  if (!fileName || fileName.includes('..') || !/^[a-zA-Z0-9._-]+$/.test(fileName)) {
    return null;
  }
  const candidateDirs = [
    path.resolve(process.cwd(), 'public', 'assets', 'aistudio'),
    path.resolve(process.cwd(), 'dist', 'assets', 'aistudio'),
    path.resolve(__dirname, '..', '..', 'public', 'assets', 'aistudio'),
    path.resolve(__dirname, '..', '..', 'dist', 'assets', 'aistudio'),
    '/var/task/public/assets/aistudio',
    '/var/task/dist/assets/aistudio',
  ];
  for (const dir of candidateDirs) {
    const resolved = path.resolve(dir, fileName);
    if (resolved.startsWith(dir + path.sep) && fs.existsSync(resolved)) {
      return resolved;
    }
  }
  return null;
}

async function ensureResvgInitialized(): Promise<Uint8Array[]> {
  if (!resvgInitPromise) {
    resvgInitPromise = (async () => {
      const wasmBuffer = fs.readFileSync(getWasmPath());
      await initWasm(new Uint8Array(wasmBuffer));
    })();
  }
  await resvgInitPromise;

  if (!cachedFontBuffers) {
    const fontFiles = [
      'LiberationSans-Bold.ttf',
      'LiberationSans-Regular.ttf',
      'JetBrainsMono-Bold.ttf',
      'JetBrainsMono-ExtraBold.ttf',
    ];
    const fontsDir = resolveFontsDir();
    const loaded: Uint8Array[] = [];
    if (fontsDir) {
      for (const fileName of fontFiles) {
        const fullPath = path.resolve(fontsDir, fileName);
        if (fullPath.startsWith(fontsDir + path.sep) && fs.existsSync(fullPath)) {
          loaded.push(new Uint8Array(fs.readFileSync(fullPath)));
        }
      }
    }
    cachedFontBuffers = loaded;
  }
  return cachedFontBuffers;
}

export async function renderSignalCardPngBuffer(input: {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
}): Promise<{ buffer: Buffer; fileName: string }> {
  const meta = getSignalCardMeta(input);
  const cacheKey = `${meta.cleanSymbol}|${meta.side}|${meta.orderType}`;
  const fileName = `${meta.cleanSymbol.toLowerCase()}-${meta.side.toLowerCase()}-${meta.orderType.toLowerCase()}.png`;

  const cached = signalCardPngCache.get(cacheKey);
  if (cached) {
    return { buffer: cached, fileName };
  }

  const fontBuffers = await ensureResvgInitialized();
  const svg = buildSignalCardSvg(input);
  const resvg = new Resvg(svg, {
    font: {
      fontBuffers,
      defaultFontFamily: 'Liberation Sans',
      sansSerifFamily: 'Liberation Sans',
      monospaceFamily: 'JetBrains Mono',
    },
  });
  const rendered = resvg.render();
  const pngBuffer = Buffer.from(rendered.asPng());
  rendered.free();
  resvg.free();

  if (signalCardPngCache.size >= 120) {
    const oldestKey = signalCardPngCache.keys().next().value;
    if (oldestKey) signalCardPngCache.delete(oldestKey);
  }
  signalCardPngCache.set(cacheKey, pngBuffer);
  return { buffer: pngBuffer, fileName };
}

export async function renderOutcomeCardPngBuffer(input: {
  symbol?: string | null;
  side?: string | null;
  orderType?: string | null;
  status?: string | null;
  resultPips?: number;
  partialPips?: number;
  timeframe?: string | null;
}): Promise<{ buffer: Buffer; fileName: string }> {
  const meta = getSignalCardMeta(input);
  const status = String(input.status || 'CLOSED_WIN').toUpperCase();
  const tf = String(input.timeframe || '').trim().toUpperCase();
  const rPips =
    typeof input.resultPips === 'number' && Number.isFinite(input.resultPips)
      ? input.resultPips
      : 'none';
  const pPips =
    typeof input.partialPips === 'number' && Number.isFinite(input.partialPips)
      ? input.partialPips
      : 'none';
  const cacheKey = `outcome|${meta.cleanSymbol}|${meta.side}|${meta.orderType}|${status}|${rPips}|${pPips}|${tf}`;
  const fileName = `${meta.cleanSymbol.toLowerCase()}-${status.toLowerCase()}.png`;

  const cached = signalCardPngCache.get(cacheKey);
  if (cached) {
    return { buffer: cached, fileName };
  }

  const fontBuffers = await ensureResvgInitialized();
  const svg = buildOutcomeCardSvg(input);
  const resvg = new Resvg(svg, {
    font: {
      fontBuffers,
      defaultFontFamily: 'Liberation Sans',
      sansSerifFamily: 'Liberation Sans',
      monospaceFamily: 'JetBrains Mono',
    },
  });
  const rendered = resvg.render();
  const pngBuffer = Buffer.from(rendered.asPng());
  rendered.free();
  resvg.free();

  if (signalCardPngCache.size >= 120) {
    const oldestKey = signalCardPngCache.keys().next().value;
    if (oldestKey) signalCardPngCache.delete(oldestKey);
  }
  signalCardPngCache.set(cacheKey, pngBuffer);
  return { buffer: pngBuffer, fileName };
}
