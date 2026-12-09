/**
 * Supabase Edge Function: /functions/v1/parse-voice-transactions
 *
 * Accepts audio (base64 + mimeType) or transcript alongside user's categories[],
 * accounts[], default_currency, and local current_date (YYYY-MM-DD).
 * Calls Gemini Flash with strict Structured JSON Output matching VoiceParseResponse.
 */

// Deno runtime types declaration for local TypeScript compatibility
declare const Deno: {
  env: { get(key: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

interface ParseVoiceRequest {
  audio_base64?: string;
  audio_mime_type?: string;
  transcript?: string;
  categories: Array<{ name: string; kind: 'expense' | 'income' }>;
  accounts: Array<{ name: string; type: string; currency: string }>;
  default_currency: string;
  current_date: string; // YYYY-MM-DD
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Content-Type': 'application/json',
};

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
          type: {
            type: 'STRING',
            enum: ['expense', 'income', 'transfer', 'reimbursement'],
          },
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

function buildSystemPrompt(body: ParseVoiceRequest): string {
  const categoryList = body.categories.map((c) => `${c.name} (${c.kind})`).join(', ');
  const accountList = body.accounts.map((a) => `${a.name} [${a.type}, ${a.currency}]`).join(', ');

  return `You are LiteSpend's strict double-entry financial voice parser.
Given an audio recording or transcript of a user describing 1 to 15+ personal finance items, split the speech into an array of individual structured transactions.

CONTEXT:
- User local date (today): ${body.current_date}
- Default currency: ${body.default_currency}
- User's existing categories: ${categoryList || 'Dining, Coffee & Drinks, Groceries, Transport, Shopping, Bills & Utilities, Other, Salary'}
- User's existing accounts: ${accountList || 'Cash Wallet, Main Bank, E-Wallet, Credit Card'}

RULES:
1. Segment every distinct expense, income, transfer, or reimbursement into its own transaction object.
2. Transaction types:
   - "expense": user spent or paid for something.
   - "income": user earned salary, freelance pay, bonus, dividend, or gift.
   - "transfer": user moved money between two of their own accounts (populate both account_name and to_account_name).
   - "reimbursement": someone paid the user back for a shared expense (e.g., "John paid me back 20 for dinner"). Set category_name to the expense category being offset (e.g., "Dining").
3. Handle casual phrasing, filler words ("um", "uh", "first", "second"), and INLINE SELF-CORRECTIONS (e.g., "spent 20, uh actually make that 25" -> amount MUST be 25).
4. Resolve relative dates ("yesterday", "last Friday", "2 days ago") into exact YYYY-MM-DD using ${body.current_date} as today. Default to ${body.current_date} if no date is spoken.
5. Match category_name to the closest name in the user's existing categories.
6. Match account_name to the closest name in the user's existing accounts, or set account_name to null if no account/payment method was spoken.
7. Extract clean merchant_or_note labels without filler words. Extract optional lowercase #tags if mentioned (without the # symbol).
8. Add human-readable entries to warnings[] if any item had an ambiguous amount, missing info, or low confidence.`;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS });
  }

  try {
    const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
    if (!geminiApiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY is not configured on Edge Function.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const body = (await req.json()) as ParseVoiceRequest;
    if (!body.audio_base64 && !body.transcript?.trim()) {
      return new Response(
        JSON.stringify({ error: 'Provide either audio_base64 or transcript.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const parts: Array<Record<string, unknown>> = [];
    if (body.audio_base64) {
      parts.push({
        inlineData: {
          mimeType: body.audio_mime_type ?? 'audio/m4a',
          data: body.audio_base64,
        },
      });
      parts.push({
        text: 'Transcribe this audio accurately into original_transcript, then extract all financial transactions as structured JSON.',
      });
    } else {
      parts.push({
        text: `Transcript:\n"""\n${body.transcript}\n"""\nExtract all financial transactions as structured JSON.`,
      });
    }

    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
      geminiApiKey
    )}`;

    const geminiRes = await fetch(geminiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt(body) }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
        },
      }),
    });

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      return new Response(
        JSON.stringify({ error: 'Gemini API request failed', details: errText }),
        { status: 502, headers: CORS_HEADERS }
      );
    }

    const geminiJson = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const rawText = geminiJson.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      return new Response(
        JSON.stringify({ error: 'Empty response from Gemini Flash.' }),
        { status: 502, headers: CORS_HEADERS }
      );
    }

    const parsed = JSON.parse(rawText);
    return new Response(JSON.stringify(parsed), { status: 200, headers: CORS_HEADERS });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Unexpected server error' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
});
