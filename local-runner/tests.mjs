import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { convertCurrency, hashPassword, parseCsvText, signJwt, suggestCategory, verifyJwt, verifyPassword } from "./core.mjs";
import { createLocalServer } from "./server.mjs";

test("FX multi-currency conversion converts USD and EUR to INR accurately", () => {
  assert.equal(convertCurrency(100, "INR", "INR"), 100);
  assert.equal(convertCurrency(10, "USD", "INR"), 835);
  assert.ok(convertCurrency(100, "EUR", "INR") > 9000);
});

test("Auto-categorization handles keyword rules and ML token-prior fallback", () => {
  assert.equal(suggestCategory("Swiggy Dinner Biryani").category, "Food");
  assert.equal(suggestCategory("Uber Airport Cab").category, "Transport");
  assert.equal(suggestCategory("Monthly Tech Salary").type, "INCOME");
  const mlFallback = suggestCategory("Corner Bistro Lunch");
  assert.equal(mlFallback.category, "Food");
  assert.equal(mlFallback.method, "ml-stub");
});

test("Password hashing and JWT sign/verify roundtrip", () => {
  const hash = hashPassword("Secret123!");
  assert.equal(verifyPassword("Secret123!", hash), true);
  assert.equal(verifyPassword("WrongPass", hash), false);
  const token = signJwt({ id: "usr_1", email: "a@b.com" });
  const decoded = verifyJwt(token);
  assert.equal(decoded.id, "usr_1");
});

test("CSV parser parses multi-row bank statement", () => {
  const rows = parseCsvText("date,description,amount,currency\n2026-12-01,Uber,250,INR\n");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].description, "Uber");
});

test("HTTP server enforces auth and completes register -> create txn -> summary flow", async () => {
  const tmpDb = path.join(os.tmpdir(), `expense-test-${Date.now()}.db`);
  const { server, db } = createLocalServer(tmpDb);
  await new Promise((resolve) => server.listen(0, resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const unauth = await fetch(`${base}/transactions`);
    assert.equal(unauth.status, 401);

    const reg = await fetch(`${base}/auth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "test@example.com", password: "Password123!", name: "Test User", currency: "INR" }),
    });
    assert.equal(reg.status, 201);
    const { token } = await reg.json();

    const txnRes = await fetch(`${base}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ amount: 10, currency: "USD", description: "Uber Airport Ride", date: new Date().toISOString().slice(0, 10) }),
    });
    assert.equal(txnRes.status, 201);
    const txn = await txnRes.json();
    assert.equal(txn.amountBase, 835);
    assert.equal(txn.category.name, "Transport");

    const sumRes = await fetch(`${base}/reports/summary`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(sumRes.status, 200);
    const sum = await sumRes.json();
    assert.equal(sum.monthSpend, 835);
  } finally {
    db.close();
    await new Promise((resolve) => server.close(resolve));
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
  }
});
