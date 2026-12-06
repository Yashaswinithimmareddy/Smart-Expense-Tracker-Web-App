import { Router } from "express";
import { z } from "zod";
import { prisma } from "../prisma";
import { AuthedRequest } from "../middleware/auth";

const router = Router();

const categorySchema = z.object({
  name: z.string().min(1).max(60),
  type: z.enum(["EXPENSE", "INCOME"]),
  icon: z.string().max(40).optional(),
});

router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const categories = await prisma.category.findMany({
      where: { userId: req.user!.id },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });
    res.json(categories);
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const body = categorySchema.parse(req.body);
    const category = await prisma.category.create({
      data: { ...body, userId: req.user!.id },
    });
    res.status(201).json(category);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const deleted = await prisma.category.deleteMany({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (deleted.count === 0) return res.status(404).json({ error: "Category not found" });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

export default router;
