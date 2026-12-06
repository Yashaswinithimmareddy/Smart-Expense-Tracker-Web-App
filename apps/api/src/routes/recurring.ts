import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { AuthedRequest } from "../middleware/auth";
import { runRecurringAndBudgetCheck } from "../worker";

const router = Router();

const recurringSchema = z.object({
  pattern: z.string().min(3).default("monthly:1"),
  amount: z.number().positive(),
  currency: z.string().length(3).default("INR"),
  type: z.enum(["EXPENSE", "INCOME"]).default("EXPENSE"),
  categoryId: z.string().nullable().optional(),
  description: z.string().max(200).optional(),
  nextRun: z.string(),
  active: z.boolean().default(true),
});

router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const rules = await prisma.recurringRule.findMany({
      where: { userId: req.user!.id },
      orderBy: { nextRun: "asc" },
    });
    res.json(rules);
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const body = recurringSchema.parse(req.body);
    const rule = await prisma.recurringRule.create({
      data: {
        userId: req.user!.id,
        pattern: body.pattern,
        amount: body.amount,
        currency: body.currency.toUpperCase(),
        type: body.type,
        categoryId: body.categoryId || null,
        description: body.description,
        nextRun: new Date(body.nextRun),
        active: body.active,
      },
    });
    res.status(201).json(rule);
  } catch (err) {
    next(err);
  }
});

router.post("/run-now", async (_req: AuthedRequest, res, next) => {
  try {
    const summary = await runRecurringAndBudgetCheck(new Date());
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const deleted = await prisma.recurringRule.deleteMany({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (deleted.count === 0) return res.status(404).json({ error: "Recurring rule not found" });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
