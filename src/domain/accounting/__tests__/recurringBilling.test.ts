import { describe, expect, it } from 'vitest';
import type { RecurringTemplate, Transaction } from '../../../types/domain';
import {
  buildManualPayRecurringPayload,
  buildRecurringDueTransactions,
} from '../recurringBilling';

function makeTemplate(overrides: Partial<RecurringTemplate> = {}): RecurringTemplate {
  return {
    id: 'rec_mortgage',
    ledgerId: 'ledger_personal',
    type: 'expense',
    amountMinor: 185_000, // RM1,850.00
    currency: 'MYR',
    accountId: 'acc_primary',
    toAccountId: null,
    categoryId: 'cat_housing',
    note: 'Mortgage Installment',
    tags: ['bill', 'installment'],
    frequency: 'monthly',
    nextDueDateIso: '2026-12-01',
    autoPost: true,
    isActive: true,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    ...overrides,
  };
}

describe('Scheduled Regular Billing Engine', () => {
  it('auto-posts due monthly mortgage/car installments and advances nextDueDateIso', () => {
    const tpl = makeTemplate({ nextDueDateIso: '2026-12-01' });
    const res = buildRecurringDueTransactions({
      templates: [tpl],
      existingTransactions: [],
      todayIso: '2026-12-12',
      now: 5000,
    });

    expect(res.transactionsToPost).toHaveLength(1);
    expect(res.transactionsToPost[0]).toMatchObject({
      note: 'Mortgage Installment',
      amountMinor: 185_000,
      dateIso: '2026-12-01',
      recurringTemplateId: 'rec_mortgage',
      status: 'posted',
    });
    expect(res.updatedTemplates).toHaveLength(1);
    expect(res.updatedTemplates[0].nextDueDateIso).toBe('2027-01-01');
  });

  it('does not duplicate already-posted recurring occurrences and skips paused/manual templates', () => {
    const autoTpl = makeTemplate({ id: 'rec_car', note: 'Car Loan', nextDueDateIso: '2026-12-10' });
    const pausedTpl = makeTemplate({ id: 'rec_paused', isActive: false, nextDueDateIso: '2026-12-01' });
    const manualTpl = makeTemplate({ id: 'rec_manual', autoPost: false, nextDueDateIso: '2026-12-01' });

    const existingTx: Transaction = {
      id: 'tx_existing',
      ledgerId: 'ledger_personal',
      type: 'expense',
      amountMinor: 185_000,
      currency: 'MYR',
      accountId: 'acc_primary',
      toAccountId: null,
      toAmountMinor: null,
      exchangeRate: 1,
      feeMinor: 0,
      categoryId: 'cat_transport',
      note: 'Car Loan',
      tags: ['bill'],
      dateIso: '2026-12-10',
      status: 'posted',
      batchId: null,
      recurringTemplateId: 'rec_car',
      createdAt: 1000,
      updatedAt: 1000,
      deletedAt: null,
    };

    const res = buildRecurringDueTransactions({
      templates: [autoTpl, pausedTpl, manualTpl],
      existingTransactions: [existingTx],
      todayIso: '2026-12-12',
      now: 5000,
    });

    expect(res.transactionsToPost).toHaveLength(0);
    expect(res.updatedTemplates).toHaveLength(1);
    expect(res.updatedTemplates[0].nextDueDateIso).toBe('2027-01-10');
  });

  it('manual pay posts transaction for today and advances next billing cycle', () => {
    const tpl = makeTemplate({ id: 'rec_car', note: 'Car Installment', nextDueDateIso: '2026-12-15' });
    const { transaction, updatedTemplate } = buildManualPayRecurringPayload(tpl, '2026-12-12', 9000);

    expect(transaction.note).toBe('Car Installment');
    expect(transaction.dateIso).toBe('2026-12-12');
    expect(transaction.recurringTemplateId).toBe('rec_car');
    expect(updatedTemplate.nextDueDateIso).toBe('2027-01-15');
  });
});
