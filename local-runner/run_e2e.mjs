import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalServer } from "./server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DB_PATH = path.join(ROOT, "data", "expense_tracker.db");
const OUT_DIR = path.join(ROOT, "outputs");

fs.mkdirSync(OUT_DIR, { recursive: true });
if (fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);

const logs = [];
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  logs.push(line);
  console.log(line);
}

async function run() {
  const { server, db } = createLocalServer(DB_PATH);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const BASE = `http://127.0.0.1:${port}`;
  log(`Local Smart Expense Tracker API booted on ${BASE}`);

  const apiResponses = {};
  const checks = [];
  function recordCheck(name, ok, detail = "") {
    checks.push({ name, passed: Boolean(ok), detail });
    assert.ok(ok, `Assertion failed: ${name} (${detail})`);
  }

  try {
    // Step 3: Health, FX Rates, Auth Register & Login
    const health = await (await fetch(`${BASE}/health`)).json();
    apiResponses.health = health;
    recordCheck("Health endpoint returns ok", health.status === "ok");

    const rates = await (await fetch(`${BASE}/rates`)).json();
    apiResponses.rates = rates;
    recordCheck("FX rates returned", rates.rates.INR === 83.5);

    const regRes = await fetch(`${BASE}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "aarav@expensetracker.dev",
        password: "StrongPassword123!",
        name: "Aarav Sharma",
        currency: "INR",
      }),
    });
    const regData = await regRes.json();
    apiResponses.register = { status: regRes.status, user: regData.user, tokenIssued: Boolean(regData.token) };
    recordCheck("User registered with JWT", regRes.status === 201 && Boolean(regData.token));

    const loginRes = await fetch(`${BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "aarav@expensetracker.dev", password: "StrongPassword123!" }),
    });
    const loginData = await loginRes.json();
    const token = loginData.token;
    apiResponses.login = { status: loginRes.status, user: loginData.user };
    recordCheck("User login returns valid JWT", loginRes.status === 200 && Boolean(token));

    const authHeaders = { Authorization: `Bearer ${token}` };

    // Step 4 & 6: Categories + Multi-currency Manual Transaction + Auto-Categorization
    const categories = await (await fetch(`${BASE}/categories`, { headers: authHeaders })).json();
    apiResponses.categories = categories;
    recordCheck("Default categories seeded for user", categories.length >= 9);

    const foodCat = categories.find((c) => c.name === "Food");
    const today = new Date().toISOString().slice(0, 10);

    const manualTxnRes = await fetch(`${BASE}/transactions`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        amount: 25,
        currency: "USD",
        description: "Starbucks Coffee & Bagel",
        date: today,
      }),
    });
    const manualTxn = await manualTxnRes.json();
    apiResponses.manualTransactionUsd = manualTxn;
    recordCheck("USD transaction converted to INR base", manualTxn.amountBase === 2087.5);
    recordCheck("Auto-categorization assigned Food", manualTxn.category?.name === "Food");

    // Step 5: CSV Statement Import & OCR Receipt Stub
    const csvBlob = new Blob([fs.readFileSync(path.join(ROOT, "data", "sample_statement.csv"))], { type: "text/csv" });
    const csvForm = new FormData();
    csvForm.append("file", csvBlob, "sample_statement.csv");
    const csvImport = await (await fetch(`${BASE}/import/csv`, { method: "POST", headers: authHeaders, body: csvForm })).json();
    fs.writeFileSync(path.join(OUT_DIR, "csv_import_report.json"), JSON.stringify(csvImport, null, 2));
    recordCheck("CSV import imported 10 statement rows", csvImport.imported === 10);
    log(`CSV import completed: ${csvImport.imported} transactions imported.`);

    const receiptBlob = new Blob([fs.readFileSync(path.join(ROOT, "data", "sample_receipt.txt"))], { type: "text/plain" });
    const ocrForm = new FormData();
    ocrForm.append("image", receiptBlob, "sample_receipt.txt");
    const ocrResult = await (await fetch(`${BASE}/import/ocr`, { method: "POST", headers: authHeaders, body: ocrForm })).json();
    fs.writeFileSync(path.join(OUT_DIR, "ocr_receipt_result.json"), JSON.stringify(ocrResult, null, 2));
    recordCheck("OCR stub extracted receipt lines & total", ocrResult.extracted.amount === 189 && ocrResult.extracted.suggestedCategory === "Food");
    log(`OCR stub extracted total ${ocrResult.extracted.amount} ${ocrResult.extracted.currency} (${ocrResult.extracted.suggestedCategory}).`);

    // Step 4 & 8: Create Budget (set Food budget to 4000 INR so >80% burn triggers alert!)
    const budgetRes = await fetch(`${BASE}/budgets`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        categoryId: foodCat.id,
        period: "monthly",
        amount: 4000,
        currency: "INR",
        startOn: today,
      }),
    });
    apiResponses.createdBudget = await budgetRes.json();

    const txnList = await (await fetch(`${BASE}/transactions?page=1&size=20`, { headers: authHeaders })).json();
    apiResponses.transactionsList = txnList;
    recordCheck("Transactions pagination returns 11 total items", txnList.total === 11);

    // Step 9: Create due Recurring Rule & execute worker
    const recRes = await fetch(`${BASE}/recurring`, {
      method: "POST",
      headers: { ...authHeaders, "Content-Type": "application/json" },
      body: JSON.stringify({
        pattern: "monthly:1",
        amount: 1499,
        currency: "INR",
        type: "EXPENSE",
        description: "Fiber Broadband Plan",
        nextRun: new Date(Date.now() - 60000).toISOString(),
      }),
    });
    apiResponses.createdRecurringRule = await recRes.json();

    const workerResult = await (await fetch(`${BASE}/recurring/run-now`, { method: "POST", headers: authHeaders })).json();
    fs.writeFileSync(path.join(OUT_DIR, "recurring_worker_report.json"), JSON.stringify(workerResult, null, 2));
    recordCheck("Recurring worker executed due rule", workerResult.executedCount === 1);
    recordCheck("Budget burn >80% alert generated", workerResult.alertsCreated.length >= 1);
    log(`Recurring worker executed ${workerResult.executedCount} rule(s) and created ${workerResult.alertsCreated.length} budget alert(s).`);

    // Step 8: Reports & Analytics
    const [summary, byCategory, cashflow, budgetBurn, budgets, notifications] = await Promise.all([
      fetch(`${BASE}/reports/summary?period=monthly`, { headers: authHeaders }).then((r) => r.json()),
      fetch(`${BASE}/reports/categories`, { headers: authHeaders }).then((r) => r.json()),
      fetch(`${BASE}/reports/cashflow`, { headers: authHeaders }).then((r) => r.json()),
      fetch(`${BASE}/reports/budget-burn`, { headers: authHeaders }).then((r) => r.json()),
      fetch(`${BASE}/budgets`, { headers: authHeaders }).then((r) => r.json()),
      fetch(`${BASE}/notifications`, { headers: authHeaders }).then((r) => r.json()),
    ]);

    const reportsPayload = { summary, byCategory, cashflow, budgetBurn, budgets, notifications };
    fs.writeFileSync(path.join(OUT_DIR, "reports_summary.json"), JSON.stringify(reportsPayload, null, 2));
    recordCheck("Monthly summary has positive income and spend", summary.monthIncome > 0 && summary.monthSpend > 0);
    recordCheck("Category breakdown covers multiple categories", byCategory.length >= 5);
    log(`Summary: Income=${summary.monthIncome} ${summary.currency}, Spend=${summary.monthSpend} ${summary.currency}, Net=${summary.net} ${summary.currency}, SavingsRate=${summary.savingsRate}%`);

    fs.writeFileSync(path.join(OUT_DIR, "api_responses.json"), JSON.stringify(apiResponses, null, 2));

    const verificationReport = {
      timestamp: new Date().toISOString(),
      totalChecks: checks.length,
      passedChecks: checks.filter((c) => c.passed).length,
      failedChecks: checks.filter((c) => !c.passed).length,
      checks,
      summary,
    };
    fs.writeFileSync(path.join(OUT_DIR, "e2e_verification_report.json"), JSON.stringify(verificationReport, null, 2));
    log(`E2E verification complete: ${verificationReport.passedChecks}/${verificationReport.totalChecks} checks passed.`);
  } finally {
    fs.writeFileSync(path.join(OUT_DIR, "execution_log.txt"), logs.join("\n") + "\n");
    db.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

run().catch((err) => {
  console.error("E2E failed:", err);
  process.exit(1);
});
