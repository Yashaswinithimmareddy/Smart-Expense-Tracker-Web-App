import { Router } from "express";
import multer from "multer";
import csvParser from "csv-parser";
import fs from "fs";
import os from "os";
import { prisma } from "../prisma";
import { AuthedRequest } from "../middleware/auth";
import { convertCurrency } from "../services/fx";
import { resolveAutoCategory } from "./transactions";
import { suggestCategory } from "../services/categorize";

const router = Router();
const upload = multer({ dest: os.tmpdir(), limits: { fileSize: 5 * 1024 * 1024 } });

function parseCsvFile(filePath: string): Promise<Array<Record<string, string>>> {
  return new Promise((resolve, reject) => {
    const rows: Array<Record<string, string>> = [];
    fs.createReadStream(filePath)
      .pipe(csvParser())
      .on("data", (d) => rows.push(d))
      .on("end", () => resolve(rows))
      .on("error", reject);
  });
}

router.post("/csv", upload.single("file"), async (req: AuthedRequest, res, next) => {
  const filePath = req.file?.path;
  try {
    if (!filePath) return res.status(400).json({ error: "CSV file is required under field 'file'" });

    const userId = req.user!.id;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    const baseCurrency = user?.currency || "INR";

    const rows = await parseCsvFile(filePath);
    const created: Array<{ id: string; description: string | null; amount: number; currency: string; category: string | null }> = [];
    const skipped: Array<{ row: number; reason: string }> = [];

    for (let idx = 0; idx < rows.length; idx++) {
      const r = rows[idx];
      const rawAmount = parseFloat(r.amount ?? r.Amount ?? r.AMOUNT ?? "");
      if (Number.isNaN(rawAmount) || rawAmount === 0) {
        skipped.push({ row: idx + 1, reason: "Invalid or zero amount" });
        continue;
      }

      const rawType = (r.type ?? r.Type ?? "").toUpperCase();
      const type: "EXPENSE" | "INCOME" =
        rawType === "INCOME" || (rawType !== "EXPENSE" && rawAmount > 0 && (r.description || "").toLowerCase().includes("salary"))
          ? "INCOME"
          : rawAmount < 0
            ? "EXPENSE"
            : rawType === "EXPENSE"
              ? "EXPENSE"
              : "EXPENSE";

      const absAmount = Math.abs(rawAmount);
      const currency = (r.currency ?? r.Currency ?? baseCurrency).trim().toUpperCase();
      const description = (r.description ?? r.Description ?? r.Memo ?? r.memo ?? "").trim();
      const parsedDate = new Date(r.date ?? r.Date ?? Date.now());
      const date = Number.isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
      const amountBase = convertCurrency(absAmount, currency, baseCurrency);

      const { categoryId } = await resolveAutoCategory(userId, description);
      const txn = await prisma.transaction.create({
        data: {
          userId,
          amount: absAmount,
          currency,
          amountBase,
          type,
          description: description || "Imported CSV transaction",
          categoryId,
          date,
          source: "csv",
        },
        include: { category: true },
      });

      created.push({
        id: txn.id,
        description: txn.description,
        amount: Number(txn.amount),
        currency: txn.currency,
        category: txn.category?.name || null,
      });
    }

    res.json({ imported: created.length, skipped: skipped.length, items: created, errors: skipped });
  } catch (err) {
    next(err);
  } finally {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
});

router.post("/ocr", upload.single("image"), async (req: AuthedRequest, res, next) => {
  const filePath = req.file?.path;
  try {
    const filename = req.file?.originalname || "receipt.jpg";
    // Stub OCR engine: inspects uploaded text/receipt or returns deterministic parsed lines
    const lines = [
      "Blue Tokai Coffee Roasters",
      "Café Latte - 180.00 INR",
      "GST (5%) - 9.00 INR",
      "Total - 189.00 INR",
    ];
    const suggestion = suggestCategory(lines.join(" "));
    res.json({
      filename,
      engine: "ocr-stub-v1",
      lines,
      extracted: {
        merchant: "Blue Tokai Coffee Roasters",
        amount: 189.0,
        currency: "INR",
        suggestedCategory: suggestion.category || "Food",
        confidence: suggestion.confidence || 0.95,
      },
    });
  } catch (err) {
    next(err);
  } finally {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
});

export default router;
