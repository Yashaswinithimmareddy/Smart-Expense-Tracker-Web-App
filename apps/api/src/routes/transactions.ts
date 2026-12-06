import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { AuthedRequest } from "../middleware/auth";
import { convertCurrency } from "../services/fx";
import { suggestCategory } from "../services/categorize";

const router = Router();

const txnCreateSchema = z.object({
  amount: z.number().positive(),
  currency: z.string().length(3).default("INR"),
  type: z.enum(["EXPENSE", "INCOME"]).optional(),
  date: z.string(),
  description: z.string().max(240).optional(),
  categoryId: z.string().optional().nullable(),
  source: z.enum(["manual", "csv", "ocr", "recurring"]).default("manual"),
});

const txnUpdateSchema = txnCreateSchema.partial();

export async function resolveAutoCategory(userId: string, description?: string | null) {
  const suggestion = suggestCategory(description);
  if (!suggestion.category) {
    return { categoryId: null as string | null, suggestion };
  }
  let cat = await prisma.category.findFirst({
    where: { userId, name: suggestion.category },
  });
  if (!cat) {
    cat = await prisma.category.create({
      data: { userId, name: suggestion.category, type: suggestion.type, icon: "tag" },
    });
  }
  return { categoryId: cat.id, suggestion };
}

router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 20)));
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : undefined;
    const type = req.query.type === "EXPENSE" || req.query.type === "INCOME" ? req.query.type : undefined;

    const where: Record<string, unknown> = { userId };
    if (categoryId) where.categoryId = categoryId;
    if (type) where.type = type;
    if (search) {
      where.description = { contains: search, mode: "insensitive" };
    }

    const [items, total] = await Promise.all([
      prisma.transaction.findMany({
        where,
        orderBy: { date: "desc" },
        skip: (page - 1) * size,
        take: size,
        include: { category: true },
      }),
      prisma.transaction.count({ where }),
    ]);

    res.json({ items, total, page, size, pages: Math.ceil(total / size) });
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const body = txnCreateSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: userId } });
    const baseCurrency = user?.currency || "INR";
    const currency = body.currency.toUpperCase();
    const amountBase = convertCurrency(body.amount, currency, baseCurrency);

    let categoryId = body.categoryId || null;
    let inferredType = body.type;
    let autoCategorized = null;

    if (!categoryId) {
      const auto = await resolveAutoCategory(userId, body.description);
      categoryId = auto.categoryId;
      autoCategorized = auto.suggestion;
      if (!inferredType && auto.suggestion.category) {
        inferredType = auto.suggestion.type;
      }
    } else if (!inferredType) {
      const cat = await prisma.category.findFirst({ where: { id: categoryId, userId } });
      if (cat) inferredType = cat.type;
    }

    const txn = await prisma.transaction.create({
      data: {
        userId,
        amount: body.amount,
        currency,
        amountBase,
        type: inferredType || "EXPENSE",
        description: body.description,
        categoryId,
        date: new Date(body.date),
        source: body.source,
      },
      include: { category: true },
    });

    res.status(201).json({ ...txn, autoCategorized });
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const body = txnUpdateSchema.parse(req.body);
    const existing = await prisma.transaction.findFirst({ where: { id: req.params.id, userId } });
    if (!existing) return res.status(404).json({ error: "Transaction not found" });

    const user = await prisma.user.findUnique({ where: { id: userId } });
    const baseCurrency = user?.currency || "INR";
    const amount = body.amount ?? Number(existing.amount);
    const currency = (body.currency ?? existing.currency).toUpperCase();
    const amountBase = convertCurrency(amount, currency, baseCurrency);

    const updated = await prisma.transaction.update({
      where: { id: existing.id },
      data: {
        amount: body.amount !== undefined ? body.amount : undefined,
        currency: body.currency ? currency : undefined,
        amountBase,
        type: body.type,
        description: body.description,
        categoryId: body.categoryId,
        date: body.date ? new Date(body.date) : undefined,
      },
      include: { category: true },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const deleted = await prisma.transaction.deleteMany({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (deleted.count === 0) return res.status(404).json({ error: "Transaction not found" });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
