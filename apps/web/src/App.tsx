import React, { useEffect, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge, Button, Card, KpiCard } from "@expense-tracker/ui";
import { apiRequest } from "./api";

const COLORS = ["#4f46e5", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6"];

type Tab = "dashboard" | "transactions" | "budgets" | "import" | "recurring";

export default function App() {
  const [token, setToken] = useState<string>(() => localStorage.getItem("expense_token") || "");
  const [user, setUser] = useState<any>(null);
  const [tab, setTab] = useState<Tab>("dashboard");
  const [error, setError] = useState<string>("");

  const [summary, setSummary] = useState({ monthIncome: 0, monthSpend: 0, net: 0, savingsRate: 0, currency: "INR" });
  const [txns, setTxns] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [budgets, setBudgets] = useState<any[]>([]);
  const [cashflow, setCashflow] = useState<any[]>([]);
  const [catBreakdown, setCatBreakdown] = useState<any[]>([]);
  const [budgetBurn, setBudgetBurn] = useState<any[]>([]);
  const [recurring, setRecurring] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);

  const [txnForm, setTxnForm] = useState({
    amount: "",
    currency: "INR",
    type: "EXPENSE",
    description: "",
    categoryId: "",
    date: new Date().toISOString().slice(0, 10),
  });

  const [budgetForm, setBudgetForm] = useState({
    categoryId: "",
    period: "monthly",
    amount: "",
    currency: "INR",
  });

  const [recurringForm, setRecurringForm] = useState({
    description: "",
    amount: "",
    currency: "INR",
    pattern: "monthly:1",
    nextRun: new Date().toISOString().slice(0, 10),
  });

  const [ocrResult, setOcrResult] = useState<any>(null);
  const [csvResult, setCsvResult] = useState<any>(null);
  const [search, setSearch] = useState("");

  async function loadAll(activeToken = token) {
    if (!activeToken) return;
    try {
      setError("");
      const [me, sum, txnData, cats, bList, cf, cb, bb, rec, notif] = await Promise.all([
        apiRequest("/auth/me", activeToken),
        apiRequest("/reports/summary?period=monthly", activeToken),
        apiRequest(`/transactions?page=1&size=25${search ? `&search=${encodeURIComponent(search)}` : ""}`, activeToken),
        apiRequest("/categories", activeToken),
        apiRequest("/budgets", activeToken),
        apiRequest("/reports/cashflow", activeToken),
        apiRequest("/reports/categories", activeToken),
        apiRequest("/reports/budget-burn", activeToken),
        apiRequest("/recurring", activeToken),
        apiRequest("/notifications", activeToken),
      ]);
      setUser(me);
      setSummary(sum);
      setTxns(txnData.items || []);
      setCategories(cats);
      setBudgets(bList);
      setCashflow(cf);
      setCatBreakdown(cb);
      setBudgetBurn(bb);
      setRecurring(rec);
      setNotifications(notif);
    } catch (err: any) {
      setError(err.message || "Failed to load dashboard data");
    }
  }

  useEffect(() => {
    if (token) loadAll();
  }, [token]);

  async function handleAddTxn(e: React.FormEvent) {
    e.preventDefault();
    if (!txnForm.amount) return;
    await apiRequest("/transactions", token, {
      method: "POST",
      body: JSON.stringify({
        amount: Number(txnForm.amount),
        currency: txnForm.currency,
        type: txnForm.type,
        description: txnForm.description,
        categoryId: txnForm.categoryId || null,
        date: txnForm.date,
      }),
    });
    setTxnForm({ ...txnForm, amount: "", description: "", categoryId: "" });
    loadAll();
  }

  async function handleAddBudget(e: React.FormEvent) {
    e.preventDefault();
    if (!budgetForm.amount) return;
    await apiRequest("/budgets", token, {
      method: "POST",
      body: JSON.stringify({
        categoryId: budgetForm.categoryId || null,
        period: budgetForm.period,
        amount: Number(budgetForm.amount),
        currency: budgetForm.currency,
        startOn: new Date().toISOString().slice(0, 10),
      }),
    });
    setBudgetForm({ ...budgetForm, amount: "" });
    loadAll();
  }

  async function handleAddRecurring(e: React.FormEvent) {
    e.preventDefault();
    if (!recurringForm.amount) return;
    await apiRequest("/recurring", token, {
      method: "POST",
      body: JSON.stringify({
        ...recurringForm,
        amount: Number(recurringForm.amount),
      }),
    });
    setRecurringForm({ ...recurringForm, description: "", amount: "" });
    loadAll();
  }

  async function handleRunRecurringNow() {
    await apiRequest("/recurring/run-now", token, { method: "POST" });
    loadAll();
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    const res = await apiRequest("/import/csv", token, { method: "POST", body: fd });
    setCsvResult(res);
    loadAll();
  }

  async function handleOcrUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append("image", file);
    const res = await apiRequest("/import/ocr", token, { method: "POST", body: fd });
    setOcrResult(res);
  }

  if (!token) {
    return (
      <AuthScreen
        onAuth={(t) => {
          localStorage.setItem("expense_token", t);
          setToken(t);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 text-white font-bold flex items-center justify-center">
              ₹
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">Smart Expense Tracker</h1>
              <p className="text-xs text-slate-500">
                {user ? `${user.name || user.email} · Base ${user.currency}` : "Loading profile..."}
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap items-center gap-1">
            {(["dashboard", "transactions", "budgets", "import", "recurring"] as Tab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium capitalize transition ${
                  tab === t ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {t}
              </button>
            ))}
          </nav>

          <Button
            variant="secondary"
            onClick={() => {
              localStorage.removeItem("expense_token");
              setToken("");
            }}
          >
            Sign out
          </Button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 md:p-6 space-y-6">
        {error && (
          <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <KpiCard label="Monthly Income" value={`${summary.currency} ${summary.monthIncome.toLocaleString()}`} tone="positive" />
          <KpiCard label="Monthly Spend" value={`${summary.currency} ${summary.monthSpend.toLocaleString()}`} tone="negative" />
          <KpiCard label="Net Cashflow" value={`${summary.currency} ${summary.net.toLocaleString()}`} tone="accent" />
          <KpiCard label="Savings Rate" value={`${summary.savingsRate}%`} hint={`${notifications.filter((n) => !n.read).length} unread alerts`} />
        </section>

        {tab === "dashboard" && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <Card title="Quick Add Transaction" subtitle="Auto-categorizes & converts FX to base currency">
              <form onSubmit={handleAddTxn} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    className="input"
                    type="number"
                    step="0.01"
                    placeholder="Amount"
                    value={txnForm.amount}
                    onChange={(e) => setTxnForm({ ...txnForm, amount: e.target.value })}
                    required
                  />
                  <select
                    className="input"
                    value={txnForm.currency}
                    onChange={(e) => setTxnForm({ ...txnForm, currency: e.target.value })}
                  >
                    <option>INR</option>
                    <option>USD</option>
                    <option>EUR</option>
                    <option>GBP</option>
                  </select>
                </div>
                <input
                  className="input"
                  placeholder="Description (e.g., Swiggy Dinner, Uber Ride)"
                  value={txnForm.description}
                  onChange={(e) => setTxnForm({ ...txnForm, description: e.target.value })}
                />
                <div className="grid grid-cols-2 gap-2">
                  <select
                    className="input"
                    value={txnForm.type}
                    onChange={(e) => setTxnForm({ ...txnForm, type: e.target.value })}
                  >
                    <option value="EXPENSE">Expense</option>
                    <option value="INCOME">Income</option>
                  </select>
                  <select
                    className="input"
                    value={txnForm.categoryId}
                    onChange={(e) => setTxnForm({ ...txnForm, categoryId: e.target.value })}
                  >
                    <option value="">Auto-Categorize</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  className="input"
                  type="date"
                  value={txnForm.date}
                  onChange={(e) => setTxnForm({ ...txnForm, date: e.target.value })}
                />
                <Button type="submit" className="w-full">
                  Save Transaction
                </Button>
              </form>
            </Card>

            <Card title="Cashflow Trend" subtitle="Income vs Expense in base currency" className="lg:col-span-2">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={cashflow}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Area type="monotone" dataKey="income" stroke="#10b981" fill="#d1fae5" />
                    <Area type="monotone" dataKey="expense" stroke="#ef4444" fill="#fee2e2" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card title="Spending by Category">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={catBreakdown} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label>
                      {catBreakdown.map((_, idx) => (
                        <Cell key={idx} fill={COLORS[idx % COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card title="Budget Burn" subtitle="Actual spend vs limit" className="lg:col-span-2">
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={budgetBurn}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="category" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip />
                    <Bar dataKey="spent" fill="#4f46e5" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="limit" fill="#cbd5e1" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>
        )}

        {tab === "transactions" && (
          <Card
            title="Transactions"
            action={
              <div className="flex gap-2">
                <input
                  className="input w-56"
                  placeholder="Search description..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                <Button variant="secondary" onClick={() => loadAll()}>
                  Filter
                </Button>
              </div>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-slate-500 border-b">
                  <tr>
                    <th className="py-2">Date</th>
                    <th className="py-2">Description</th>
                    <th className="py-2">Category</th>
                    <th className="py-2">Source</th>
                    <th className="py-2 text-right">Amount</th>
                    <th className="py-2 text-right">Base ({summary.currency})</th>
                  </tr>
                </thead>
                <tbody>
                  {txns.map((t) => (
                    <tr key={t.id} className="border-b border-slate-100">
                      <td className="py-2.5">{new Date(t.date).toLocaleDateString()}</td>
                      <td className="py-2.5 font-medium">{t.description || "-"}</td>
                      <td className="py-2.5">
                        <Badge variant="info">{t.category?.name || "Uncategorized"}</Badge>
                      </td>
                      <td className="py-2.5 text-slate-500">{t.source}</td>
                      <td className={`py-2.5 text-right font-medium ${t.type === "INCOME" ? "text-emerald-600" : "text-slate-900"}`}>
                        {t.type === "INCOME" ? "+" : "-"}
                        {Number(t.amount).toLocaleString()} {t.currency}
                      </td>
                      <td className="py-2.5 text-right text-slate-500">{Number(t.amountBase).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        {tab === "budgets" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card title="Create Budget">
              <form onSubmit={handleAddBudget} className="space-y-3">
                <select
                  className="input"
                  value={budgetForm.categoryId}
                  onChange={(e) => setBudgetForm({ ...budgetForm, categoryId: e.target.value })}
                >
                  <option value="">Overall Spend</option>
                  {categories
                    .filter((c) => c.type === "EXPENSE")
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
                <select
                  className="input"
                  value={budgetForm.period}
                  onChange={(e) => setBudgetForm({ ...budgetForm, period: e.target.value })}
                >
                  <option value="monthly">Monthly</option>
                  <option value="weekly">Weekly</option>
                </select>
                <input
                  className="input"
                  type="number"
                  placeholder="Limit Amount"
                  value={budgetForm.amount}
                  onChange={(e) => setBudgetForm({ ...budgetForm, amount: e.target.value })}
                  required
                />
                <Button type="submit" className="w-full">
                  Save Budget
                </Button>
              </form>
            </Card>
            <Card title="Active Budgets" className="md:col-span-2">
              <div className="space-y-4">
                {budgets.map((b) => (
                  <div key={b.id} className="p-4 border border-slate-200 rounded-xl">
                    <div className="flex items-center justify-between mb-2">
                      <div>
                        <span className="font-semibold">{b.category?.name || "Overall"}</span>{" "}
                        <span className="text-xs text-slate-500">({b.period})</span>
                      </div>
                      <Badge variant={b.burnPct >= 80 ? "danger" : "success"}>{b.burnPct}% used</Badge>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2.5">
                      <div
                        className={`h-2.5 rounded-full ${b.burnPct >= 80 ? "bg-rose-500" : "bg-indigo-600"}`}
                        style={{ width: `${Math.min(100, b.burnPct)}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-500 mt-2">
                      {b.spentBase} / {b.limitBase} {b.baseCurrency}
                    </p>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}

        {tab === "import" && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card title="CSV Statement Import" subtitle="Upload bank/card CSV with date, description, amount, currency">
              <input type="file" accept=".csv" onChange={handleCsvUpload} className="input" />
              {csvResult && (
                <pre className="mt-4 bg-slate-900 text-slate-100 p-3 rounded-xl text-xs overflow-auto">
                  {JSON.stringify(csvResult, null, 2)}
                </pre>
              )}
            </Card>
            <Card title="Receipt OCR Stub" subtitle="Upload receipt image to extract line items & merchant">
              <input type="file" accept="image/*,.txt" onChange={handleOcrUpload} className="input" />
              {ocrResult && (
                <pre className="mt-4 bg-slate-900 text-slate-100 p-3 rounded-xl text-xs overflow-auto">
                  {JSON.stringify(ocrResult, null, 2)}
                </pre>
              )}
            </Card>
          </div>
        )}

        {tab === "recurring" && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <Card title="Add Recurring Rule">
              <form onSubmit={handleAddRecurring} className="space-y-3">
                <input
                  className="input"
                  placeholder="Description (e.g. Broadband)"
                  value={recurringForm.description}
                  onChange={(e) => setRecurringForm({ ...recurringForm, description: e.target.value })}
                  required
                />
                <input
                  className="input"
                  type="number"
                  placeholder="Amount"
                  value={recurringForm.amount}
                  onChange={(e) => setRecurringForm({ ...recurringForm, amount: e.target.value })}
                  required
                />
                <select
                  className="input"
                  value={recurringForm.pattern}
                  onChange={(e) => setRecurringForm({ ...recurringForm, pattern: e.target.value })}
                >
                  <option value="monthly:1">Monthly</option>
                  <option value="weekly:1">Weekly</option>
                </select>
                <input
                  className="input"
                  type="date"
                  value={recurringForm.nextRun}
                  onChange={(e) => setRecurringForm({ ...recurringForm, nextRun: e.target.value })}
                />
                <Button type="submit" className="w-full">
                  Create Rule
                </Button>
              </form>
            </Card>
            <Card
              title="Recurring Rules & Alerts"
              className="md:col-span-2"
              action={<Button onClick={handleRunRecurringNow}>Run Due Rules Now</Button>}
            >
              <div className="space-y-2 mb-6">
                {recurring.map((r) => (
                  <div key={r.id} className="flex items-center justify-between p-3 border rounded-xl text-sm">
                    <div>
                      <p className="font-medium">{r.description}</p>
                      <p className="text-xs text-slate-500">
                        {r.pattern} · Next: {new Date(r.nextRun).toLocaleDateString()}
                      </p>
                    </div>
                    <span className="font-semibold">
                      {r.amount} {r.currency}
                    </span>
                  </div>
                ))}
              </div>
              <h4 className="text-sm font-semibold mb-2">Notifications</h4>
              <div className="space-y-2">
                {notifications.map((n) => (
                  <div key={n.id} className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs">
                    <p className="font-semibold text-amber-900">{n.title}</p>
                    <p className="text-amber-800">{n.message}</p>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}

function AuthScreen({ onAuth }: { onAuth: (token: string) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("demo@expensetracker.dev");
  const [password, setPassword] = useState("DemoPass123!");
  const [name, setName] = useState("");
  const [err, setErr] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr("");
    try {
      const path = mode === "login" ? "/auth/login" : "/auth/register";
      const data = await apiRequest<{ token: string }>(path, "", {
        method: "POST",
        body: JSON.stringify(mode === "login" ? { email, password } : { email, password, name }),
      });
      onAuth(data.token);
    } catch (error: any) {
      setErr(error.message || "Authentication failed");
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-sm p-6">
        <h1 className="text-xl font-bold text-slate-900">Smart Expense Tracker</h1>
        <p className="text-sm text-slate-500 mt-1">
          {mode === "login" ? "Sign in to manage budgets, expenses & insights" : "Create your account"}
        </p>

        {err && <p className="mt-3 text-sm text-rose-600 bg-rose-50 p-2.5 rounded-lg">{err}</p>}

        <form onSubmit={submit} className="space-y-3 mt-4">
          {mode === "register" && (
            <input className="input" placeholder="Full name" value={name} onChange={(e) => setName(e.target.value)} />
          )}
          <input className="input" type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          <input
            className="input"
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
          <Button type="submit" className="w-full">
            {mode === "login" ? "Sign In" : "Create Account"}
          </Button>
        </form>

        <button
          type="button"
          onClick={() => setMode(mode === "login" ? "register" : "login")}
          className="mt-4 text-xs text-indigo-600 hover:underline w-full text-center"
        >
          {mode === "login" ? "Need an account? Register" : "Already have an account? Sign in"}
        </button>
      </div>
    </div>
  );
}
