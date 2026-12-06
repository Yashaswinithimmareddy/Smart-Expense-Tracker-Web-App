import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { AuthedRequest } from "../middleware/auth";
import { convertCurrency } from "../services/fx";

const router = Router();

const budgetSchema = z.object({
  categoryId: z.string().nullable().optional(),
  period: z.enum(["monthly", "weekly"]),
  amount: z.number().positive(),
  currency: z.string().length(3).default("INR"),
  startOn: z.string(),
});

export function getPeriodRange(period: string, refDate = new Date()) {
  const start = new Date(refDate);
  const end = new Date(refDate);
  if (period === "weekly") {
    const day = start.getDay();
    start.setDate(start.getDate() - day);
    start.setHours(0, 0, 0, 0);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
  } else {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    end.setMonth(end.getMonth() + 1, 0);
    end.setHours(23, 59, 59, 999);
  }
  return { start, end };
}

router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    const baseCurrency = user?.currency || "INR";
    const budgets = await prisma.budget.findMany({
      where: { userId },
      include: { category: true },
      orderBy: { createdAt: "desc" },
    });

    const enriched = await Promise.all(
      budgets.map(async (b) => {
        const { start, end } = getPeriodRange(b.period);
        const where: Record<string, unknown> = {
          userId,
          type: "EXPENSE",
          date: { gte: start, lte: end },
        };
        if (b.categoryId) where.categoryId = b.categoryId;

        const txns = await prisma.transaction.findMany({ where });
        const spentBase = txns.reduce((sum, t) => sum + Number(t.amountBase), 0);
        const limitBase = convertCurrency(Number(b.amount), b.currency, baseCurrency);
        const burnPct = limitBase > 0 ? Number(((spentBase / limitBase) * 100).toFixed(1)) : 0;

        return {
          ...b,
          amount: Number(b.amount),
          limitBase,
          spentBase: Number(spentBase.toFixed(2)),
          burnPct,
          alert: burnPct >= 80,
          baseCurrency,
        };
      })
    );

    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const body = budgetSchema.parse(req.body);
    const budget = await prisma.budget.create({
      data: {
        userId: req.user!.id,
        categoryId: body.categoryId || null,
        period: body.period,
        amount: body.amount,
        currency: body.currency.toUpperCase(),
        startOn: new Date(body.startOn),
      },
      include: { category: true },
    });
    res.status(201).json(budget);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const deleted = await prisma.budget.deleteMany({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (deleted.count === 0) return res.status(404).json({ error: "Budget not found" });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
