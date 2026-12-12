import type { RecurringTemplate, Transaction } from '../../types/domain';
import { createId } from '../../utils/id';
import { advanceRecurrenceDate } from './forecastEngine';

const MAX_CATCHUP_OCCURRENCES = 12;

/**
 * Finds all active `autoPost` recurring templates whose `nextDueDateIso <= todayIso`
 * and builds idempotent posted transactions + advanced template schedules.
 */
export function buildRecurringDueTransactions(params: {
  templates: RecurringTemplate[];
  existingTransactions: Transaction[];
  todayIso: string;
  now?: number;
}): {
  transactionsToPost: Transaction[];
  updatedTemplates: RecurringTemplate[];
} {
  const now = params.now ?? Date.now();
  const existingKeys = new Set(
    params.existingTransactions
      .filter((tx) => tx.deletedAt === null && tx.recurringTemplateId !== null)
      .map((tx) => `${tx.recurringTemplateId}:${tx.dateIso}`)
  );

  const transactionsToPost: Transaction[] = [];
  const updatedTemplates: RecurringTemplate[] = [];

  for (const tpl of params.templates) {
    if (tpl.deletedAt !== null || !tpl.isActive || !tpl.autoPost) continue;
    if (tpl.nextDueDateIso > params.todayIso) continue;

    let cursor = tpl.nextDueDateIso;
    let count = 0;

    while (cursor <= params.todayIso && count < MAX_CATCHUP_OCCURRENCES) {
      const key = `${tpl.id}:${cursor}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        transactionsToPost.push({
          id: createId('tx'),
          ledgerId: tpl.ledgerId,
          type: tpl.type,
          amountMinor: tpl.amountMinor,
          currency: tpl.currency,
          accountId: tpl.accountId,
          toAccountId: tpl.toAccountId,
          toAmountMinor: null,
          exchangeRate: 1,
          feeMinor: 0,
          categoryId: tpl.categoryId,
          note: tpl.note,
          tags: tpl.tags,
          dateIso: cursor,
          status: 'posted',
          batchId: null,
          recurringTemplateId: tpl.id,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        });
      }
      cursor = advanceRecurrenceDate(cursor, tpl.frequency);
      count++;
    }

    if (cursor !== tpl.nextDueDateIso) {
      updatedTemplates.push({
        ...tpl,
        nextDueDateIso: cursor,
        updatedAt: now,
      });
    }
  }

  return { transactionsToPost, updatedTemplates };
}

/**
 * Builds a single posted transaction for paying a scheduled recurring bill immediately
 * and advances `nextDueDateIso` to the following billing cycle.
 */
export function buildManualPayRecurringPayload(
  tpl: RecurringTemplate,
  paidDateIso: string,
  now = Date.now()
): {
  transaction: Transaction;
  updatedTemplate: RecurringTemplate;
} {
  const nextDue = advanceRecurrenceDate(
    tpl.nextDueDateIso <= paidDateIso ? paidDateIso : tpl.nextDueDateIso,
    tpl.frequency
  );

  return {
    transaction: {
      id: createId('tx'),
      ledgerId: tpl.ledgerId,
      type: tpl.type,
      amountMinor: tpl.amountMinor,
      currency: tpl.currency,
      accountId: tpl.accountId,
      toAccountId: tpl.toAccountId,
      toAmountMinor: null,
      exchangeRate: 1,
      feeMinor: 0,
      categoryId: tpl.categoryId,
      note: tpl.note,
      tags: tpl.tags,
      dateIso: paidDateIso,
      status: 'posted',
      batchId: null,
      recurringTemplateId: tpl.id,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    },
    updatedTemplate: {
      ...tpl,
      nextDueDateIso: nextDue,
      updatedAt: now,
    },
  };
}
