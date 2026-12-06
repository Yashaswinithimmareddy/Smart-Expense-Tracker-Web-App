import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export const JWT_SECRET = process.env.JWT_SECRET || "local-runner-dev-secret-key";

export const USD_RATES = {
  USD: 1.0,
  INR: 83.5,
  EUR: 0.92,
  GBP: 0.79,
  JPY: 151.2,
  AED: 3.67,
  SGD: 1.34,
  CAD: 1.39,
  AUD: 1.53,
};

export function getRate(fromCurrency, toCurrency) {
  const from = (fromCurrency || "INR").toUpperCase();
  const to = (toCurrency || "INR").toUpperCase();
  if (from === to) return 1;
  const fromUsd = USD_RATES[from];
  const toUsd = USD_RATES[to];
  if (!fromUsd || !toUsd) throw new Error(`Unsupported currency conversion: ${from} -> ${to}`);
  return Number((toUsd / fromUsd).toFixed(6));
}

export function convertCurrency(amount, fromCurrency, toCurrency) {
  return Number((amount * getRate(fromCurrency, toCurrency)).toFixed(2));
}

const KEYWORD_RULES = [
  { keywords: ["uber", "ola", "rapido", "metro", "fuel", "petrol", "diesel", "flight", "train", "irctc", "cab"], category: "Transport", type: "EXPENSE" },
  { keywords: ["zomato", "swiggy", "cafe", "coffee", "latte", "restaurant", "starbucks", "bakery", "grocery", "bigbasket", "blinkit", "biryani"], category: "Food", type: "EXPENSE" },
  { keywords: ["amazon", "flipkart", "myntra", "ajio", "mall", "electronics", "clothing", "keyboard"], category: "Shopping", type: "EXPENSE" },
  { keywords: ["rent", "lease", "maintenance", "society", "mortgage", "airbnb"], category: "Housing", type: "EXPENSE" },
  { keywords: ["electricity", "water", "wifi", "broadband", "jio", "airtel", "recharge", "gas", "bill", "hosting", "cloud"], category: "Utilities", type: "EXPENSE" },
  { keywords: ["netflix", "spotify", "prime", "hotstar", "movie", "cinema", "bookmyshow", "gaming"], category: "Entertainment", type: "EXPENSE" },
  { keywords: ["pharmacy", "apollo", "doctor", "clinic", "hospital", "medplus", "gym", "fitness", "vitamins"], category: "Health", type: "EXPENSE" },
  { keywords: ["salary", "payroll", "stipend", "bonus"], category: "Salary", type: "INCOME" },
  { keywords: ["freelance", "consulting", "invoice", "payout", "dividend", "interest", "refund"], category: "Freelance", type: "INCOME" },
];

const ML_TOKEN_PRIORS = {
  bistro: { category: "Food", type: "EXPENSE", weight: 0.72 },
  diner: { category: "Food", type: "EXPENSE", weight: 0.74 },
  parking: { category: "Transport", type: "EXPENSE", weight: 0.73 },
  subscription: { category: "Entertainment", type: "EXPENSE", weight: 0.66 },
  royalty: { category: "Freelance", type: "INCOME", weight: 0.7 },
};

export function suggestCategory(description) {
  const normalized = (description || "").toLowerCase().trim();
  if (!normalized) return { category: null, type: "EXPENSE", confidence: 0, method: "none" };
  for (const rule of KEYWORD_RULES) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      return { category: rule.category, type: rule.type, confidence: 0.95, method: "keyword-rule" };
    }
  }
  const tokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  for (const token of tokens) {
    if (ML_TOKEN_PRIORS[token]) {
      const m = ML_TOKEN_PRIORS[token];
      return { category: m.category, type: m.type, confidence: m.weight, method: "ml-stub" };
    }
  }
  return { category: null, type: "EXPENSE", confidence: 0, method: "none" };
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password, stored) {
  const [salt, keyHex] = String(stored).split(":");
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, "hex");
  return derived.length === keyBuf.length && crypto.timingSafeEqual(derived, keyBuf);
}

function b64url(input) {
  return Buffer.from(input).toString("base64url");
}

export function signJwt(payload, expiresInSec = 7 * 24 * 3600) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + expiresInSec }));
  const sig = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyJwt(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("Malformed token");
  const [header, body, sig] = parts;
  const expected = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    throw new Error("Invalid signature");
  }
  const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  if (parsed.exp && parsed.exp < Math.floor(Date.now() / 1000)) {
    throw new Error("Token expired");
  }
  return parsed;
}

export function newId(prefix = "id") {
  return `${prefix}_${crypto.randomBytes(8).toString("hex")}`;
}

export function parseCsvText(csvText) {
  const lines = csvText.replace(/\r\n/g, "\n").split("\n").filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(",").map((c) => c.trim());
    const obj = {};
    headers.forEach((h, i) => {
      obj[h] = cols[i] ?? "";
    });
    return obj;
  });
}

export function parseMultipart(bodyBuffer, contentType) {
  const match = /boundary=([^;]+)/i.exec(contentType || "");
  if (!match) return [];
  const boundary = match[1].replace(/^"|"$/g, "");
  const raw = bodyBuffer.toString("latin1");
  const parts = raw.split(`--${boundary}`).slice(1, -1);
  const files = [];
  for (const part of parts) {
    const headerEnd = part.indexOf("\r\n\r\n");
    if (headerEnd === -1) continue;
    const headerStr = part.slice(0, headerEnd);
    let contentStr = part.slice(headerEnd + 4);
    if (contentStr.endsWith("\r\n")) contentStr = contentStr.slice(0, -2);
    const nameMatch = /name="([^"]+)"/i.exec(headerStr);
    const fileMatch = /filename="([^"]+)"/i.exec(headerStr);
    files.push({
      fieldName: nameMatch ? nameMatch[1] : "file",
      filename: fileMatch ? fileMatch[1] : "upload.bin",
      content: Buffer.from(contentStr, "latin1"),
    });
  }
  return files;
}

export function initDatabase(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      name TEXT,
      currency TEXT NOT NULL DEFAULT 'INR',
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      type TEXT NOT NULL CHECK(type IN ('EXPENSE','INCOME')),
      icon TEXT,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      UNIQUE(userId, name, type)
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      amountBase REAL NOT NULL,
      type TEXT NOT NULL DEFAULT 'EXPENSE' CHECK(type IN ('EXPENSE','INCOME')),
      description TEXT,
      categoryId TEXT REFERENCES categories(id) ON DELETE SET NULL,
      date TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'manual',
      recurringId TEXT,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS budgets (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      categoryId TEXT REFERENCES categories(id) ON DELETE SET NULL,
      period TEXT NOT NULL CHECK(period IN ('monthly','weekly')),
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      startOn TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recurring_rules (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      pattern TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      type TEXT NOT NULL DEFAULT 'EXPENSE' CHECK(type IN ('EXPENSE','INCOME')),
      categoryId TEXT,
      description TEXT,
      nextRun TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      createdAt TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      createdAt TEXT NOT NULL
    );
  `);
  return db;
}
