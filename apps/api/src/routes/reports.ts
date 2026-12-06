import { Router } from "express";
import { prisma } from "../prisma";
import { AuthedRequest } from "../middleware/auth";
import { convertCurrency } from "../services/fx";
import { getPeriodRange } from "./budgets";

const router = Router();

router.get("/summary", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const period = req.query.period === "weekly" ? "weekly" : "monthly";
    const { start, end } = getPeriodRange(period);

    const [user, txns] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId } }),
      prisma.transaction.findMany({
        where: { userId, date: { gte: start, lte: end } },
      }),
    ]);

    const monthIncome = txns
      .filter((t) => t.type === "INCOME")
      .reduce((acc, t) => acc + Number(t.amountBase), 0);
    const monthSpend = txns
      .filter((t) => t.type === "EXPENSE")
      .reduce((acc, t) => acc + Number(t.amountBase), 0);
    const net = monthIncome - monthSpend;
    const savingsRate = monthIncome > 0 ? Number(((net / monthIncome) * 100).toFixed(1)) : 0;

    res.json({
      period,
      currency: user?.currency || "INR",
      monthIncome: Number(monthIncome.toFixed(2)),
      monthSpend: Number(monthSpend.toFixed(2)),
      net: Number(net.toFixed(2)),
      savingsRate,
      transactionCount: txns.length,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/categories", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const { start, end } = getPeriodRange("monthly");
    const txns = await prisma.transaction.findMany({
      where: { userId, type: "EXPENSE", date: { gte: start, lte: end } },
      include: { category: true },
    });

    const totals = new Map<string, number>();
    for (const t of txns) {
      const name = t.category?.name || "Uncategorized";
      totals.set(name, (totals.get(name) || 0) + Number(t.amountBase));
    }

    const totalSpend = Array.from(totals.values()).reduce((a, b) => a + b, 0);
    const breakdown = Array.from(totals.entries())
      .map(([name, value]) => ({
        name,
        value: Number(value.toFixed(2)),
        sharePct: totalSpend > 0 ? Number(((value / totalSpend) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.value - a.value);

    res.json(breakdown);
  } catch (err) {
    next(err);
  }
});

router.get("/cashflow", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const txns = await prisma.transaction.findMany({
      where: { userId },
      orderBy: { date: "asc" },
    });

    const byDate = new Map<string, { date: string; income: number; expense: number }>();
    for (const t of txns) {
      const key = t.date.toISOString().slice(0, 10);
      const bucket = byDate.get(key) || { date: key, income: 0, expense: 0 };
      if (t.type === "INCOME") bucket.income += Number(t.amountBase);
      else bucket.expense += Number(t.amountBase);
      byDate.set(key, bucket);
    }

    res.json(
      Array.from(byDate.values()).map((d) => ({
        date: d.date,
        income: Number(d.income.toFixed(2)),
        expense: Number(d.expense.toFixed(2)),
        net: Number((d.income - d.expense).toFixed(2)),
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.get("/budget-burn", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    const baseCurrency = user?.currency || "INR";
    const budgets = await prisma.budget.findMany({
      where: { userId },
      include: { category: true },
    });

    const result = await Promise.all(
      budgets.map(async (b) => {
        const { start, end } = getPeriodRange(b.period);
        const where: Record<string, unknown> = {
          userId,
          type: "EXPENSE",
          date: { gte: start, lte: end },
        };
        if (b.categoryId) where.categoryId = b.categoryId;
        const txns = await prisma.transaction.findMany({ where });
        const spent = txns.reduce((s, t) => s + Number(t.amountBase), 0);
        const limit = convertCurrency(Number(b.amount), b.currency, baseCurrency);
        return {
          id: b.id,
          category: b.category?.name || "Overall",
          period: b.period,
          limit,
          spent: Number(spent.toFixed(2)),
          burnPct: limit > 0 ? Number(((spent / limit) * 100).toFixed(1)) : 0,
        };
      })
    );
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
