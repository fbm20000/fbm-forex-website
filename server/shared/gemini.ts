import { GoogleGenAI } from '@google/genai';
import { cleanStr } from './http.ts';

const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export type GeminiTask = 'outlook_summary' | 'signal_notes' | 'general';

export interface GeminiRequestBody {
  prompt?: unknown;
  task?: unknown;
  symbol?: unknown;
  timeframe?: unknown;
  bias?: unknown;
}

export async function generateDeskInsight(
  body: GeminiRequestBody
): Promise<
  | { ok: true; text: string; model: string }
  | { ok: false; status: number; error: string }
> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      ok: false,
      status: 503,
      error: 'GEMINI_NOT_CONFIGURED',
    };
  }

  const rawPrompt = cleanStr(body.prompt, 2000);
  if (rawPrompt.length < 3) {
    return {
      ok: false,
      status: 400,
      error: 'A valid prompt (3 to 2000 characters) is required.',
    };
  }

  const rawTask = cleanStr(body.task, 32);
  const task: GeminiTask =
    rawTask === 'outlook_summary' || rawTask === 'signal_notes'
      ? rawTask
      : 'general';
  const symbol = cleanStr(body.symbol, 20).toUpperCase();
  const timeframe = cleanStr(body.timeframe, 10).toUpperCase();
  const bias = cleanStr(body.bias, 16);

  const contextParts = [
    symbol ? `Instrument: ${symbol}` : '',
    timeframe ? `Timeframe: ${timeframe}` : '',
    bias ? `Desk Bias: ${bias}` : '',
  ].filter(Boolean);

  const systemInstruction =
    task === 'outlook_summary'
      ? 'You are a concise institutional forex market analyst helping summarize key technical levels, session liquidity context, and invalidation zones without financial advice guarantees.'
      : task === 'signal_notes'
      ? 'You are a concise trading desk editor formatting structured risk and technical setup notes.'
      : 'You are a concise forex market analysis assistant.';

  const fullPrompt = contextParts.length > 0
    ? `${contextParts.join(' | ')}\n\n${rawPrompt}`
    : rawPrompt;

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: DEFAULT_GEMINI_MODEL,
      contents: fullPrompt,
      config: {
        systemInstruction,
        maxOutputTokens: 700,
        temperature: 0.4,
      },
    });

    const text = (response.text || '').trim();
    if (!text) {
      return {
        ok: false,
        status: 502,
        error: 'Gemini returned an empty response.',
      };
    }

    return {
      ok: true,
      text,
      model: DEFAULT_GEMINI_MODEL,
    };
  } catch (err) {
    const safeMsg =
      err instanceof Error
        ? err.message.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[redacted]').slice(0, 180)
        : 'Unable to generate AI insight.';
    return {
      ok: false,
      status: 502,
      error: safeMsg,
    };
  }
}
