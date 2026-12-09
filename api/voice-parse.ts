/**
 * POST /api/voice-parse
 *
 * Vercel/Serverless mirror of the Gemini Flash voice-to-multi-expense parser,
 * so deployments using NeonDB + Google Auth don't require a separate Supabase project.
 */

import { API_CORS_HEADERS } from './_lib/neon';

interface ParseVoiceRequest {
  audio_base64?: string;
  audio_mime_type?: string;
  transcript?: string;
  categories: Array<{ name: string; kind: 'expense' | 'income' }>;
  accounts: Array<{ name: string; type: string; currency: string }>;
  default_currency: string;
  current_date: string;
}

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  required: ['original_transcript', 'transactions', 'warnings'],
  properties: {
    original_transcript: { type: 'STRING' },
    transactions: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        required: [
          'type',
          'amount',
          'currency',
          'merchant_or_note',
          'category_name',
          'account_name',
          'to_account_name',
          'date_iso',
          'tags',
          'confidence',
        ],
        properties: {
          type: { type: 'STRING', enum: ['expense', 'income', 'transfer', 'reimbursement'] },
          amount: { type: 'NUMBER' },
          currency: { type: 'STRING' },
          merchant_or_note: { type: 'STRING' },
          category_name: { type: 'STRING' },
          account_name: { type: 'STRING', nullable: true },
          to_account_name: { type: 'STRING', nullable: true },
          date_iso: { type: 'STRING' },
          tags: { type: 'ARRAY', items: { type: 'STRING' } },
          confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
        },
      },
    },
    warnings: { type: 'ARRAY', items: { type: 'STRING' } },
  },
};

export async function OPTIONS() {
  return new Response('ok', { headers: API_CORS_HEADERS });
}

export async function POST(req: Request) {
  try {
    const geminiApiKey = process.env.GEMINI_API_KEY;
    if (!geminiApiKey) {
      return new Response(JSON.stringify({ error: 'GEMINI_API_KEY is not configured.' }), {
        status: 500,
        headers: API_CORS_HEADERS,
      });
    }

    const body = (await req.json()) as ParseVoiceRequest;
    if (!body.audio_base64 && !body.transcript?.trim()) {
      return new Response(
        JSON.stringify({ error: 'Provide either audio_base64 or transcript.' }),
        { status: 400, headers: API_CORS_HEADERS }
      );
    }

    const categoryList = body.categories.map((c) => `${c.name} (${c.kind})`).join(', ');
    const accountList = body.accounts
      .map((a) => `${a.name} [${a.type}, ${a.currency}]`)
      .join(', ');

    const systemPrompt = `You are LiteSpend's double-entry voice parser.
User date: ${body.current_date}. Default currency: ${body.default_currency}.
Categories: ${categoryList}. Accounts: ${accountList}.
Split speech into 1-15+ transactions (expense, income, transfer, reimbursement), resolving relative dates and inline self-corrections.`;

    const parts: Array<Record<string, unknown>> = [];
    if (body.audio_base64) {
      parts.push({
        inlineData: {
          mimeType: body.audio_mime_type ?? 'audio/m4a',
          data: body.audio_base64,
        },
      });
      parts.push({ text: 'Transcribe and extract all financial transactions as JSON.' });
    } else {
      parts.push({ text: `Transcript:\n"""\n${body.transcript}\n"""` });
    }

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
        geminiApiKey
      )}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: RESPONSE_SCHEMA,
          },
        }),
      }
    );

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return new Response(JSON.stringify({ error: 'Empty Gemini response.' }), {
        status: 502,
        headers: API_CORS_HEADERS,
      });
    }

    return new Response(rawText, { status: 200, headers: API_CORS_HEADERS });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Parse failed' }),
      { status: 500, headers: API_CORS_HEADERS }
    );
  }
}
