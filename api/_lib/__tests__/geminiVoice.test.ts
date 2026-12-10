import { describe, expect, it, vi } from 'vitest';
import {
  buildCompactVoiceContext,
  DEFAULT_GEMINI_MODEL,
  FIRST_PASS_THINKING_LEVEL,
  needsAccuracyRetry,
  parseWithGeminiGuardrail,
  RETRY_THINKING_LEVEL,
} from '../geminiVoice';
import { evaluateVoiceQuota } from '../voiceQuota';

describe('Gemini 3.5 Flash-Lite Cost & Accuracy Guardrail', () => {
  it('trims category and account metadata into compact string arrays', () => {
    const compact = buildCompactVoiceContext({
      transcript: 'Coffee $2',
      categories: [
        { name: 'Coffee & Drinks', kind: 'expense', id: 'cat_1', color: '#fff' } as { name: string },
        { name: 'Shopping' },
      ],
      accounts: [
        { name: 'E-Wallet', type: 'ewallet', balanceMinor: 99999 } as { name: string },
      ],
      defaultCurrency: 'myr',
      localDate: '2026-12-10',
    });

    expect(compact.categoryNames).toEqual(['Coffee & Drinks', 'Shopping']);
    expect(compact.accountNames).toEqual(['E-Wallet']);
    expect(compact.defaultCurrency).toBe('MYR');
    expect(compact.localDate).toBe('2026-12-10');
  });

  it('uses gemini-3.5-flash-lite with MINIMAL thinkingLevel and skips retry when confident', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    original_transcript: 'Coffee 2 dollars',
                    transactions: [
                      {
                        type: 'expense',
                        amount: 2,
                        currency: 'USD',
                        merchant_or_note: 'Coffee',
                        category_name: 'Coffee & Drinks',
                        account_name: null,
                        to_account_name: null,
                        date_iso: '2026-12-10',
                        tags: [],
                        confidence: 'high',
                      },
                    ],
                    warnings: [],
                  }),
                },
              ],
            },
          },
        ],
      }),
    });

    const result = await parseWithGeminiGuardrail({
      apiKey: 'test-key',
      input: {
        transcript: 'Coffee 2 dollars',
        categoryNames: ['Coffee & Drinks'],
        accountNames: ['Cash'],
        defaultCurrency: 'USD',
        localDate: '2026-12-10',
      },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.ok).toBe(true);
    expect(result.retried).toBe(false);
    expect(result.modelUsed).toBe(DEFAULT_GEMINI_MODEL);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(String(calledUrl)).toContain(DEFAULT_GEMINI_MODEL);
    const reqBody = JSON.parse(String(calledInit.body));
    expect(reqBody.generationConfig.thinkingConfig.thinkingLevel).toBe(FIRST_PASS_THINKING_LEVEL);
  });

  it('triggers ONE accuracy retry with higher thinkingLevel on low confidence or empty items without double-charging quota', async () => {
    let quotaCount = 0;
    const reserveOneQuotaCredit = () => {
      const check = evaluateVoiceQuota(
        {
          is_pro: false,
          voice_trial_used_count: quotaCount,
          voice_daily_used_count: 0,
          voice_daily_date: null,
        },
        '2026-12-10'
      );
      if (check.allowed) quotaCount += 1;
      return check.allowed;
    };

    const fetchMock = vi
      .fn()
      // Pass 1: MINIMAL thinkingLevel returns low-confidence / empty result
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      original_transcript: 'two dollars coffee and five dollar name card',
                      transactions: [
                        {
                          type: 'expense',
                          amount: 2,
                          currency: 'USD',
                          merchant_or_note: 'Coffee',
                          category_name: 'Coffee & Drinks',
                          account_name: null,
                          to_account_name: null,
                          date_iso: '2026-12-10',
                          tags: [],
                          confidence: 'low',
                        },
                      ],
                      warnings: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      })
      // Pass 2: HIGH thinkingLevel returns both items with high confidence
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      original_transcript: 'two dollars coffee and five dollar name card',
                      transactions: [
                        {
                          type: 'expense',
                          amount: 2,
                          currency: 'USD',
                          merchant_or_note: 'Coffee',
                          category_name: 'Coffee & Drinks',
                          account_name: null,
                          to_account_name: null,
                          date_iso: '2026-12-10',
                          tags: [],
                          confidence: 'high',
                        },
                        {
                          type: 'expense',
                          amount: 5,
                          currency: 'USD',
                          merchant_or_note: 'Name Card',
                          category_name: 'Shopping',
                          account_name: null,
                          to_account_name: null,
                          date_iso: '2026-12-10',
                          tags: [],
                          confidence: 'high',
                        },
                      ],
                      warnings: [],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      });

    expect(needsAccuracyRetry({ original_transcript: '', transactions: [], warnings: [] })).toBe(true);
    expect(reserveOneQuotaCredit()).toBe(true);

    const result = await parseWithGeminiGuardrail({
      apiKey: 'test-key',
      input: {
        transcript: 'two dollars coffee and five dollar name card',
        categoryNames: ['Coffee & Drinks', 'Shopping'],
        accountNames: ['Cash'],
        defaultCurrency: 'USD',
        localDate: '2026-12-10',
      },
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    expect(result.ok).toBe(true);
    expect(result.retried).toBe(true);
    expect(result.data?.transactions).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Quota charged strictly ONCE even though Gemini was called twice
    expect(quotaCount).toBe(1);

    const secondReqBody = JSON.parse(String(fetchMock.mock.calls[1][1].body));
    expect(secondReqBody.generationConfig.thinkingConfig.thinkingLevel).toBe(RETRY_THINKING_LEVEL);
  });
});
