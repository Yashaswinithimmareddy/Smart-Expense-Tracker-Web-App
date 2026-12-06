import express, { NextFunction, Request, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import rateLimit from "express-rate-limit";
import { ZodError } from "zod";

import { authMiddleware } from "./middleware/auth";
import authRoutes from "./routes/auth";
import categoryRoutes from "./routes/categories";
import transactionRoutes from "./routes/transactions";
import budgetRoutes from "./routes/budgets";
import importRoutes from "./routes/import";
import reportRoutes from "./routes/reports";
import recurringRoutes from "./routes/recurring";
import notificationRoutes from "./routes/notifications";
import { USD_RATES } from "./services/fx";

export function createApp() {
  const app = express();

  const allowedOrigins = (process.env.CORS_ORIGIN || "http://localhost:5173,http://localhost:3001")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
        return callback(new Error("Not allowed by CORS"));
      },
    })
  );
  app.use(express.json({ limit: "2mb" }));
  if (process.env.NODE_ENV !== "test") {
    app.use(morgan("dev"));
  }

  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: 200,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  app.get("/health", (_req, res) => {
    res.json({ status: "ok", service: "smart-expense-tracker-api" });
  });

  app.get("/rates", (_req, res) => {
    res.json({ base: "USD", rates: USD_RATES });
  });

  app.use("/auth", authRoutes);
  app.use("/categories", authMiddleware, categoryRoutes);
  app.use("/transactions", authMiddleware, transactionRoutes);
  app.use("/budgets", authMiddleware, budgetRoutes);
  app.use("/import", authMiddleware, importRoutes);
  app.use("/reports", authMiddleware, reportRoutes);
  app.use("/recurring", authMiddleware, recurringRoutes);
  app.use("/notifications", authMiddleware, notificationRoutes);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ZodError) {
      return res.status(400).json({
        error: "Validation failed",
        details: err.errors.map((e) => ({ path: e.path.join("."), message: e.message })),
      });
    }
    if (err instanceof Error) {
      return res.status(400).json({ error: err.message });
    }
    return res.status(500).json({ error: "Internal server error" });
  });

  return app;
}

export default createApp();
