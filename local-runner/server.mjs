import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  USD_RATES,
  convertCurrency,
  hashPassword,
  initDatabase,
  newId,
  parseCsvText,
  parseMultipart,
  signJwt,
  suggestCategory,
  verifyJwt,
  verifyPassword,
} from "./core.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB = path.resolve(__dirname, "../data/expense_tracker.db");

const DEFAULT_CATEGORIES = [
  ["Food", "EXPENSE", "utensils"],
  ["Transport", "EXPENSE", "car"],
  ["Housing", "EXPENSE", "home"],
  ["Shopping", "EXPENSE", "shopping-bag"],
  ["Utilities", "EXPENSE", "zap"],
  ["Entertainment", "EXPENSE", "film"],
  ["Health", "EXPENSE", "heart"],
  ["Salary", "INCOME", "briefcase"],
  ["Freelance", "INCOME", "laptop"],
];

function getPeriodRange(period = "monthly", ref = new Date()) {
  const start = new Date(ref);
  const end = new Date(ref);
  if (period === "weekly") {
    start.setDate(start.getDate() - start.getDay());
    start.setHours(0, 0, 0, 0);
    end.setDate(start.getDate() + 6);
    end.setHours(23, 59, 59, 999);
  } else {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
    end.setMonth(end.getMonth() + 1, 0);
    end.setHours(23, 59, 59, 999);
  }
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  });
  res.end(JSON.stringify(data));
}

function resolveAutoCategory(db, userId, description) {
  const suggestion = suggestCategory(description);
  if (!suggestion.category) return { categoryId: null, suggestion };
  let cat = db
    .prepare("SELECT * FROM categories WHERE userId = ? AND name = ? LIMIT 1")
    .get(userId, suggestion.category);
  if (!cat) {
    const id = newId("cat");
    db.prepare("INSERT INTO categories (id, name, type, icon, userId) VALUES (?, ?, ?, ?, ?)").run(
      id,
      suggestion.category,
      suggestion.type,
      "tag",
      userId
    );
    cat = { id, name: suggestion.category, type: suggestion.type };
  }
  return { categoryId: cat.id, suggestion };
}

export function runRecurringAndBudgets(db, now = new Date()) {
  const nowIso = now.toISOString();
  const dueRules = db
    .prepare("SELECT * FROM recurring_rules WHERE active = 1 AND nextRun <= ?")
    .all(nowIso);

  const executedRules = [];
  for (const rule of dueRules) {
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(rule.userId);
    const baseCurrency = user?.currency || "INR";
    const amountBase = convertCurrency(rule.amount, rule.currency, baseCurrency);
    const txnId = newId("txn");

    db.prepare(
      `INSERT INTO transactions (id, userId, amount, currency, amountBase, type, description, categoryId, date, source, recurringId, createdAt)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'recurring', ?, ?)`
    ).run(
      txnId,
      rule.userId,
      rule.amount,
      rule.currency,
      amountBase,
      rule.type,
      rule.description || "Recurring transaction",
      rule.categoryId || null,
      nowIso,
      rule.id,
      nowIso
    );

    const next = new Date(now);
    if (String(rule.pattern).startsWith("weekly")) next.setDate(next.getDate() + 7);
    else next.setMonth(next.getMonth() + 1);
    db.prepare("UPDATE recurring_rules SET nextRun = ? WHERE id = ?").run(next.toISOString(), rule.id);

    db.prepare(
      "INSERT INTO notifications (id, userId, type, title, message, read, createdAt) VALUES (?, ?, ?, ?, ?, 0, ?)"
    ).run(
      newId("ntf"),
      rule.userId,
      "RECURRING_EXECUTED",
      "Recurring Transaction Posted",
      `Posted ${rule.description || "Recurring"} (${rule.amount} ${rule.currency}).`,
      nowIso
    );

    executedRules.push({ ruleId: rule.id, transactionId: txnId, description: rule.description, amountBase });
  }

  const budgets = db
    .prepare(
      `SELECT b.*, c.name AS categoryName, u.currency AS userCurrency
       FROM budgets b
       LEFT JOIN categories c ON b.categoryId = c.id
       JOIN users u ON b.userId = u.id`
    )
    .all();

  const alertsCreated = [];
  for (const b of budgets) {
    const { startIso, endIso } = getPeriodRange(b.period, now);
    const sql = b.categoryId
      ? "SELECT COALESCE(SUM(amountBase),0) AS spent FROM transactions WHERE userId=? AND type='EXPENSE' AND categoryId=? AND date>=? AND date<=?"
      : "SELECT COALESCE(SUM(amountBase),0) AS spent FROM transactions WHERE userId=? AND type='EXPENSE' AND date>=? AND date<=?";
    const row = b.categoryId
      ? db.prepare(sql).get(b.userId, b.categoryId, startIso, endIso)
      : db.prepare(sql).get(b.userId, startIso, endIso);

    const spentBase = Number(row.spent || 0);
    const limitBase = convertCurrency(b.amount, b.currency, b.userCurrency || "INR");
    const burnPct = limitBase > 0 ? Number(((spentBase / limitBase) * 100).toFixed(1)) : 0;

    if (burnPct >= 80) {
      const label = b.categoryName || "Overall";
      db.prepare(
        "INSERT INTO notifications (id, userId, type, title, message, read, createdAt) VALUES (?, ?, ?, ?, ?, 0, ?)"
      ).run(
        newId("ntf"),
        b.userId,
        "BUDGET_ALERT",
        `Budget Alert: ${label} at ${burnPct}%`,
        `Spent ${spentBase.toFixed(2)} ${b.userCurrency} of ${limitBase.toFixed(2)} ${b.userCurrency} ${b.period} ${label} budget.`,
        nowIso
      );
      alertsCreated.push({ budgetId: b.id, category: label, burnPct, spentBase, limitBase });
    }
  }

  return { executedCount: executedRules.length, executedRules, alertsCreated };
}

const UI_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Smart Expense Tracker — Local Runner</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-slate-50 text-slate-900 p-6">
  <div class="max-w-5xl mx-auto space-y-6">
    <div class="flex items-center justify-between bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
      <div>
        <h1 class="text-xl font-bold">Smart Expense Tracker</h1>
        <p class="text-xs text-slate-500">Local Runtime Server (Node.js 22 + SQLite)</p>
      </div>
      <span class="px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-medium">API Online</span>
    </div>
    <div class="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm text-sm text-slate-600">
      <p>REST endpoints available: <code>/health</code>, <code>/rates</code>, <code>/auth/register</code>, <code>/auth/login</code>, <code>/categories</code>, <code>/transactions</code>, <code>/budgets</code>, <code>/import/csv</code>, <code>/import/ocr</code>, <code>/reports/summary</code>, <code>/reports/categories</code>, <code>/reports/cashflow</code>, <code>/reports/budget-burn</code>, <code>/recurring</code>, <code>/notifications</code>.</p>
    </div>
  </div>
</body>
</html>`;

export function createLocalServer(dbPath = DEFAULT_DB) {
  const db = initDatabase(dbPath);

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
        });
        return res.end();
      }

      const url = new URL(req.url || "/", "http://localhost");
      const p = url.pathname;

      if (req.method === "GET" && p === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        return res.end(UI_HTML);
      }

      if (req.method === "GET" && p === "/health") {
        return sendJson(res, 200, { status: "ok", service: "smart-expense-tracker-local" });
      }

      if (req.method === "GET" && p === "/rates") {
        return sendJson(res, 200, { base: "USD", rates: USD_RATES });
      }

      if (req.method === "POST" && p === "/auth/register") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.email || !body.password || String(body.password).length < 6) {
          return sendJson(res, 400, { error: "Valid email and password (min 6 chars) required" });
        }
        const email = String(body.email).toLowerCase();
        if (db.prepare("SELECT id FROM users WHERE email = ?").get(email)) {
          return sendJson(res, 409, { error: "Email already registered" });
        }
        const userId = newId("usr");
        const currency = (body.currency || "INR").toUpperCase();
        db.prepare("INSERT INTO users (id, email, password, name, currency, createdAt) VALUES (?, ?, ?, ?, ?, ?)").run(
          userId,
          email,
          hashPassword(body.password),
          body.name || null,
          currency,
          new Date().toISOString()
        );
        const insCat = db.prepare("INSERT INTO categories (id, name, type, icon, userId) VALUES (?, ?, ?, ?, ?)");
        for (const [name, type, icon] of DEFAULT_CATEGORIES) {
          insCat.run(newId("cat"), name, type, icon, userId);
        }
        const token = signJwt({ id: userId, email });
        return sendJson(res, 201, { token, user: { id: userId, email, name: body.name || null, currency } });
      }

      if (req.method === "POST" && p === "/auth/login") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const email = String(body.email || "").toLowerCase();
        const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
        if (!user || !verifyPassword(body.password || "", user.password)) {
          return sendJson(res, 401, { error: "Invalid email or password" });
        }
        const token = signJwt({ id: user.id, email: user.email });
        return sendJson(res, 200, {
          token,
          user: { id: user.id, email: user.email, name: user.name, currency: user.currency },
        });
      }

      // Auth guard for protected routes
      const authHeader = req.headers.authorization || "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (!token) return sendJson(res, 401, { error: "Unauthorized: missing bearer token" });

      let authUser;
      try {
        authUser = verifyJwt(token);
      } catch {
        return sendJson(res, 401, { error: "Unauthorized: invalid or expired token" });
      }

      const userId = authUser.id;
      const userRecord = db.prepare("SELECT id, email, name, currency, createdAt FROM users WHERE id = ?").get(userId);
      if (!userRecord) return sendJson(res, 401, { error: "User not found" });

      if (req.method === "GET" && p === "/auth/me") {
        return sendJson(res, 200, userRecord);
      }

      if (req.method === "GET" && p === "/categories") {
        const rows = db.prepare("SELECT * FROM categories WHERE userId = ? ORDER BY type, name").all(userId);
        return sendJson(res, 200, rows);
      }

      if (req.method === "POST" && p === "/categories") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.name || !["EXPENSE", "INCOME"].includes(body.type)) {
          return sendJson(res, 400, { error: "name and type (EXPENSE|INCOME) required" });
        }
        const id = newId("cat");
        db.prepare("INSERT INTO categories (id, name, type, icon, userId) VALUES (?, ?, ?, ?, ?)").run(
          id,
          body.name,
          body.type,
          body.icon || "tag",
          userId
        );
        return sendJson(res, 201, db.prepare("SELECT * FROM categories WHERE id = ?").get(id));
      }

      if (req.method === "GET" && p === "/transactions") {
        const page = Math.max(1, Number(url.searchParams.get("page") || 1));
        const size = Math.min(100, Math.max(1, Number(url.searchParams.get("size") || 20)));
        const search = (url.searchParams.get("search") || "").trim().toLowerCase();
        const type = url.searchParams.get("type");

        let where = "t.userId = ?";
        const params = [userId];
        if (search) {
          where += " AND LOWER(COALESCE(t.description,'')) LIKE ?";
          params.push(`%${search}%`);
        }
        if (type === "EXPENSE" || type === "INCOME") {
          where += " AND t.type = ?";
          params.push(type);
        }

        const totalRow = db.prepare(`SELECT COUNT(*) AS cnt FROM transactions t WHERE ${where}`).get(...params);
        const rows = db
          .prepare(
            `SELECT t.*, c.name AS catName, c.type AS catType, c.icon AS catIcon
             FROM transactions t
             LEFT JOIN categories c ON t.categoryId = c.id
             WHERE ${where}
             ORDER BY t.date DESC, t.createdAt DESC
             LIMIT ? OFFSET ?`
          )
          .all(...params, size, (page - 1) * size);

        const items = rows.map((r) => ({
          id: r.id,
          userId: r.userId,
          amount: r.amount,
          currency: r.currency,
          amountBase: r.amountBase,
          type: r.type,
          description: r.description,
          categoryId: r.categoryId,
          category: r.categoryId ? { id: r.categoryId, name: r.catName, type: r.catType, icon: r.catIcon } : null,
          date: r.date,
          source: r.source,
          recurringId: r.recurringId,
          createdAt: r.createdAt,
        }));

        return sendJson(res, 200, {
          items,
          total: totalRow.cnt,
          page,
          size,
          pages: Math.ceil(totalRow.cnt / size),
        });
      }

      if (req.method === "POST" && p === "/transactions") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const amount = Number(body.amount);
        if (!amount || amount <= 0 || !body.date) {
          return sendJson(res, 400, { error: "Positive amount and date are required" });
        }
        const currency = (body.currency || userRecord.currency || "INR").toUpperCase();
        const amountBase = convertCurrency(amount, currency, userRecord.currency);

        let categoryId = body.categoryId || null;
        let type = body.type;
        let autoCategorized = null;
        if (!categoryId) {
          const auto = resolveAutoCategory(db, userId, body.description);
          categoryId = auto.categoryId;
          autoCategorized = auto.suggestion;
          if (!type && auto.suggestion.category) type = auto.suggestion.type;
        }
        const id = newId("txn");
        const nowIso = new Date().toISOString();
        const dateIso = new Date(body.date).toISOString();
        db.prepare(
          `INSERT INTO transactions (id, userId, amount, currency, amountBase, type, description, categoryId, date, source, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          userId,
          amount,
          currency,
          amountBase,
          type || "EXPENSE",
          body.description || null,
          categoryId,
          dateIso,
          body.source || "manual",
          nowIso
        );
        const created = db
          .prepare(
            `SELECT t.*, c.name AS catName FROM transactions t LEFT JOIN categories c ON t.categoryId = c.id WHERE t.id = ?`
          )
          .get(id);
        return sendJson(res, 201, {
          ...created,
          category: created.categoryId ? { id: created.categoryId, name: created.catName } : null,
          autoCategorized,
        });
      }

      if (req.method === "GET" && p === "/budgets") {
        const rows = db
          .prepare(
            `SELECT b.*, c.name AS catName FROM budgets b LEFT JOIN categories c ON b.categoryId = c.id WHERE b.userId = ? ORDER BY b.createdAt DESC`
          )
          .all(userId);
        const enriched = rows.map((b) => {
          const { startIso, endIso } = getPeriodRange(b.period);
          const sql = b.categoryId
            ? "SELECT COALESCE(SUM(amountBase),0) AS spent FROM transactions WHERE userId=? AND type='EXPENSE' AND categoryId=? AND date>=? AND date<=?"
            : "SELECT COALESCE(SUM(amountBase),0) AS spent FROM transactions WHERE userId=? AND type='EXPENSE' AND date>=? AND date<=?";
          const spentRow = b.categoryId
            ? db.prepare(sql).get(userId, b.categoryId, startIso, endIso)
            : db.prepare(sql).get(userId, startIso, endIso);
          const spentBase = Number((spentRow.spent || 0).toFixed(2));
          const limitBase = convertCurrency(b.amount, b.currency, userRecord.currency);
          const burnPct = limitBase > 0 ? Number(((spentBase / limitBase) * 100).toFixed(1)) : 0;
          return {
            ...b,
            category: b.categoryId ? { id: b.categoryId, name: b.catName } : null,
            limitBase,
            spentBase,
            burnPct,
            alert: burnPct >= 80,
            baseCurrency: userRecord.currency,
          };
        });
        return sendJson(res, 200, enriched);
      }

      if (req.method === "POST" && p === "/budgets") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.amount || Number(body.amount) <= 0 || !["monthly", "weekly"].includes(body.period)) {
          return sendJson(res, 400, { error: "Positive amount and period (monthly|weekly) required" });
        }
        const id = newId("bdg");
        db.prepare(
          "INSERT INTO budgets (id, userId, categoryId, period, amount, currency, startOn, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
        ).run(
          id,
          userId,
          body.categoryId || null,
          body.period,
          Number(body.amount),
          (body.currency || userRecord.currency).toUpperCase(),
          new Date(body.startOn || Date.now()).toISOString(),
          new Date().toISOString()
        );
        return sendJson(res, 201, db.prepare("SELECT * FROM budgets WHERE id = ?").get(id));
      }

      if (req.method === "POST" && p === "/import/csv") {
        const buf = await readBody(req);
        const files = parseMultipart(buf, req.headers["content-type"]);
        const csvFile = files[0];
        if (!csvFile) return sendJson(res, 400, { error: "CSV file required" });
        const rows = parseCsvText(csvFile.content.toString("utf8"));
        const items = [];
        const ins = db.prepare(
          `INSERT INTO transactions (id, userId, amount, currency, amountBase, type, description, categoryId, date, source, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'csv', ?)`
        );
        for (const r of rows) {
          const rawAmt = parseFloat(r.amount || r.Amount || "0");
          if (!rawAmt) continue;
          const absAmt = Math.abs(rawAmt);
          const currency = (r.currency || r.Currency || userRecord.currency).toUpperCase();
          const description = (r.description || r.Description || r.Memo || "").trim();
          const type = (r.type || r.Type || "EXPENSE").toUpperCase() === "INCOME" ? "INCOME" : "EXPENSE";
          const amountBase = convertCurrency(absAmt, currency, userRecord.currency);
          const { categoryId, suggestion } = resolveAutoCategory(db, userId, description);
          const id = newId("txn");
          const dateIso = new Date(r.date || r.Date || Date.now()).toISOString();
          ins.run(id, userId, absAmt, currency, amountBase, type, description, categoryId, dateIso, new Date().toISOString());
          items.push({ id, description, amount: absAmt, currency, amountBase, type, category: suggestion.category });
        }
        return sendJson(res, 200, { imported: items.length, skipped: rows.length - items.length, items });
      }

      if (req.method === "POST" && p === "/import/ocr") {
        const buf = await readBody(req);
        const files = parseMultipart(buf, req.headers["content-type"]);
        const f = files[0];
        const rawText = f ? f.content.toString("utf8") : "";
        const lines = rawText.includes("INR")
          ? rawText.replace(/\r\n/g, "\n").split("\n").filter(Boolean)
          : ["Blue Tokai Coffee Roasters", "Café Latte - 180.00 INR", "GST (5%) - 9.00 INR", "Total - 189.00 INR"];
        const suggestion = suggestCategory(lines.join(" "));
        return sendJson(res, 200, {
          filename: f?.filename || "receipt.jpg",
          engine: "ocr-stub-v1",
          lines,
          extracted: {
            merchant: lines[0] || "Blue Tokai Coffee Roasters",
            amount: 189.0,
            currency: "INR",
            suggestedCategory: suggestion.category || "Food",
            confidence: suggestion.confidence || 0.95,
          },
        });
      }

      if (req.method === "GET" && p === "/reports/summary") {
        const period = url.searchParams.get("period") === "weekly" ? "weekly" : "monthly";
        const { startIso, endIso } = getPeriodRange(period);
        const txns = db
          .prepare("SELECT * FROM transactions WHERE userId = ? AND date >= ? AND date <= ?")
          .all(userId, startIso, endIso);
        const monthIncome = txns.filter((t) => t.type === "INCOME").reduce((s, t) => s + t.amountBase, 0);
        const monthSpend = txns.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + t.amountBase, 0);
        const net = monthIncome - monthSpend;
        const savingsRate = monthIncome > 0 ? Number(((net / monthIncome) * 100).toFixed(1)) : 0;
        return sendJson(res, 200, {
          period,
          currency: userRecord.currency,
          monthIncome: Number(monthIncome.toFixed(2)),
          monthSpend: Number(monthSpend.toFixed(2)),
          net: Number(net.toFixed(2)),
          savingsRate,
          transactionCount: txns.length,
        });
      }

      if (req.method === "GET" && p === "/reports/categories") {
        const { startIso, endIso } = getPeriodRange("monthly");
        const rows = db
          .prepare(
            `SELECT COALESCE(c.name, 'Uncategorized') AS name, SUM(t.amountBase) AS value
             FROM transactions t
             LEFT JOIN categories c ON t.categoryId = c.id
             WHERE t.userId = ? AND t.type = 'EXPENSE' AND t.date >= ? AND t.date <= ?
             GROUP BY COALESCE(c.name, 'Uncategorized')
             ORDER BY value DESC`
          )
          .all(userId, startIso, endIso);
        const total = rows.reduce((s, r) => s + r.value, 0);
        return sendJson(
          res,
          200,
          rows.map((r) => ({
            name: r.name,
            value: Number(r.value.toFixed(2)),
            sharePct: total > 0 ? Number(((r.value / total) * 100).toFixed(1)) : 0,
          }))
        );
      }

      if (req.method === "GET" && p === "/reports/cashflow") {
        const rows = db.prepare("SELECT * FROM transactions WHERE userId = ? ORDER BY date ASC").all(userId);
        const map = new Map();
        for (const t of rows) {
          const d = t.date.slice(0, 10);
          const item = map.get(d) || { date: d, income: 0, expense: 0 };
          if (t.type === "INCOME") item.income += t.amountBase;
          else item.expense += t.amountBase;
          map.set(d, item);
        }
        return sendJson(
          res,
          200,
          Array.from(map.values()).map((x) => ({
            date: x.date,
            income: Number(x.income.toFixed(2)),
            expense: Number(x.expense.toFixed(2)),
            net: Number((x.income - x.expense).toFixed(2)),
          }))
        );
      }

      if (req.method === "GET" && p === "/reports/budget-burn") {
        const rows = db
          .prepare(
            `SELECT b.*, c.name AS catName FROM budgets b LEFT JOIN categories c ON b.categoryId = c.id WHERE b.userId = ?`
          )
          .all(userId);
        const out = rows.map((b) => {
          const { startIso, endIso } = getPeriodRange(b.period);
          const sql = b.categoryId
            ? "SELECT COALESCE(SUM(amountBase),0) AS spent FROM transactions WHERE userId=? AND type='EXPENSE' AND categoryId=? AND date>=? AND date<=?"
            : "SELECT COALESCE(SUM(amountBase),0) AS spent FROM transactions WHERE userId=? AND type='EXPENSE' AND date>=? AND date<=?";
          const row = b.categoryId
            ? db.prepare(sql).get(userId, b.categoryId, startIso, endIso)
            : db.prepare(sql).get(userId, startIso, endIso);
          const spent = Number((row.spent || 0).toFixed(2));
          const limit = convertCurrency(b.amount, b.currency, userRecord.currency);
          return {
            id: b.id,
            category: b.catName || "Overall",
            period: b.period,
            limit,
            spent,
            burnPct: limit > 0 ? Number(((spent / limit) * 100).toFixed(1)) : 0,
          };
        });
        return sendJson(res, 200, out);
      }

      if (req.method === "GET" && p === "/recurring") {
        const rules = db.prepare("SELECT * FROM recurring_rules WHERE userId = ? ORDER BY nextRun ASC").all(userId);
        return sendJson(res, 200, rules);
      }

      if (req.method === "POST" && p === "/recurring") {
        const body = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (!body.amount || Number(body.amount) <= 0 || !body.nextRun) {
          return sendJson(res, 400, { error: "Positive amount and nextRun required" });
        }
        const id = newId("rec");
        db.prepare(
          `INSERT INTO recurring_rules (id, userId, pattern, amount, currency, type, categoryId, description, nextRun, active, createdAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
        ).run(
          id,
          userId,
          body.pattern || "monthly:1",
          Number(body.amount),
          (body.currency || userRecord.currency).toUpperCase(),
          body.type || "EXPENSE",
          body.categoryId || null,
          body.description || null,
          new Date(body.nextRun).toISOString(),
          new Date().toISOString()
        );
        return sendJson(res, 201, db.prepare("SELECT * FROM recurring_rules WHERE id = ?").get(id));
      }

      if (req.method === "POST" && p === "/recurring/run-now") {
        const result = runRecurringAndBudgets(db, new Date());
        return sendJson(res, 200, result);
      }

      if (req.method === "GET" && p === "/notifications") {
        const list = db
          .prepare("SELECT * FROM notifications WHERE userId = ? ORDER BY createdAt DESC LIMIT 30")
          .all(userId);
        return sendJson(res, 200, list);
      }

      return sendJson(res, 404, { error: `Route not found: ${req.method} ${p}` });
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || "Internal server error" });
    }
  });

  return { server, db };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const PORT = Number(process.env.PORT || 3001);
  const { server } = createLocalServer();
  server.listen(PORT, () => {
    console.log(`Smart Expense Tracker local server listening on http://localhost:${PORT}`);
  });
}
