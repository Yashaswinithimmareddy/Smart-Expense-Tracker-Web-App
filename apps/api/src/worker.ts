import { prisma } from "./prisma";
import { convertCurrency } from "./services/fx";
import { getPeriodRange } from "./routes/budgets";

export function computeNextRun(pattern: string, fromDate: Date): Date {
  const next = new Date(fromDate);
  if (pattern.startsWith("weekly")) {
    next.setDate(next.getDate() + 7);
  } else {
    next.setMonth(next.getMonth() + 1);
  }
  return next;
}

export async function runRecurringAndBudgetCheck(now = new Date()) {
  const dueRules = await prisma.recurringRule.findMany({
    where: { active: true, nextRun: { lte: now } },
  });

  const executedRules: Array<{ ruleId: string; transactionId: string; description: string | null; amountBase: number }> = [];

  for (const rule of dueRules) {
    const user = await prisma.user.findUnique({ where: { id: rule.userId } });
    const baseCurrency = user?.currency || "INR";
    const amountBase = convertCurrency(Number(rule.amount), rule.currency, baseCurrency);

    const txn = await prisma.transaction.create({
      data: {
        userId: rule.userId,
        amount: Number(rule.amount),
        currency: rule.currency,
        amountBase,
        type: rule.type,
        categoryId: rule.categoryId,
        description: rule.description || "Recurring transaction",
        date: now,
        source: "recurring",
        recurringId: rule.id,
      },
    });

    await prisma.recurringRule.update({
      where: { id: rule.id },
      data: { nextRun: computeNextRun(rule.pattern, now) },
    });

    await prisma.notification.create({
      data: {
        userId: rule.userId,
        type: "RECURRING_EXECUTED",
        title: "Recurring Transaction Posted",
        message: `Posted ${rule.description || "Recurring"} (${rule.amount} ${rule.currency}).`,
      },
    });

    executedRules.push({
      ruleId: rule.id,
      transactionId: txn.id,
      description: txn.description,
      amountBase,
    });
  }

  // Evaluate budgets for >= 80% burn alerts
  const budgets = await prisma.budget.findMany({ include: { category: true, user: true } });
  const alertsCreated: Array<{ budgetId: string; category: string; burnPct: number }> = [];

  for (const b of budgets) {
    const { start, end } = getPeriodRange(b.period, now);
    const where: Record<string, unknown> = {
      userId: b.userId,
      type: "EXPENSE",
      date: { gte: start, lte: end },
    };
    if (b.categoryId) where.categoryId = b.categoryId;

    const txns = await prisma.transaction.findMany({ where });
    const spentBase = txns.reduce((s, t) => s + Number(t.amountBase), 0);
    const limitBase = convertCurrency(Number(b.amount), b.currency, b.user.currency || "INR");
    const burnPct = limitBase > 0 ? Number(((spentBase / limitBase) * 100).toFixed(1)) : 0;

    if (burnPct >= 80) {
      const label = b.category?.name || "Overall";
      await prisma.notification.create({
        data: {
          userId: b.userId,
          type: "BUDGET_ALERT",
          title: `Budget Alert: ${label} at ${burnPct}%`,
          message: `You have spent ${spentBase.toFixed(2)} ${b.user.currency} of your ${limitBase.toFixed(2)} ${b.user.currency} ${b.period} ${label} budget.`,
        },
      });
      alertsCreated.push({ budgetId: b.id, category: label, burnPct });
    }
  }

  return { executedCount: executedRules.length, executedRules, alertsCreated };
}

export function startWorker() {
  // Dynamic import keeps tests/serverless environments clean if node-cron isn't needed
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const cron = require("node-cron");
  return cron.schedule("0 6 * * *", async () => {
    try {
      await runRecurringAndBudgetCheck(new Date());
    } catch (err) {
      console.error("[worker] daily cron failed:", err);
    }
  });
}
