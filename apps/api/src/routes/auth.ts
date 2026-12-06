import { Router } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { prisma } from "../prisma";
import { AuthedRequest, authMiddleware, JWT_SECRET } from "../middleware/auth";

const router = Router();

const DEFAULT_CATEGORIES = [
  { name: "Food", type: "EXPENSE" as const, icon: "utensils" },
  { name: "Transport", type: "EXPENSE" as const, icon: "car" },
  { name: "Housing", type: "EXPENSE" as const, icon: "home" },
  { name: "Shopping", type: "EXPENSE" as const, icon: "shopping-bag" },
  { name: "Utilities", type: "EXPENSE" as const, icon: "zap" },
  { name: "Entertainment", type: "EXPENSE" as const, icon: "film" },
  { name: "Health", type: "EXPENSE" as const, icon: "heart" },
  { name: "Salary", type: "INCOME" as const, icon: "briefcase" },
  { name: "Freelance", type: "INCOME" as const, icon: "laptop" },
];

const registerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1).max(80).optional(),
  currency: z.string().length(3).default("INR"),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post("/register", async (req, res, next) => {
  try {
    const body = registerSchema.parse(req.body);
    const existing = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (existing) {
      return res.status(409).json({ error: "Email already registered" });
    }
    const passwordHash = await bcrypt.hash(body.password, 10);
    const user = await prisma.user.create({
      data: {
        email: body.email.toLowerCase(),
        password: passwordHash,
        name: body.name,
        currency: body.currency.toUpperCase(),
        categories: {
          create: DEFAULT_CATEGORIES,
        },
      },
    });
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
    return res.status(201).json({
      token,
      user: { id: user.id, email: user.email, name: user.name, currency: user.currency },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/login", async (req, res, next) => {
  try {
    const body = loginSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    if (!user || !(await bcrypt.compare(body.password, user.password))) {
      return res.status(401).json({ error: "Invalid email or password" });
    }
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
    return res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name, currency: user.currency },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/me", authMiddleware, async (req: AuthedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, email: true, name: true, currency: true, createdAt: true },
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    return res.json(user);
  } catch (err) {
    next(err);
  }
});

export default router;
