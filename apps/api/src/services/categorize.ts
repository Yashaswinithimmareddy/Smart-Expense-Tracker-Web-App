export interface CategorizationResult {
  category: string | null;
  type: "EXPENSE" | "INCOME";
  confidence: number;
  method: "keyword-rule" | "ml-stub" | "none";
}

const KEYWORD_RULES: Array<{ keywords: string[]; category: string; type: "EXPENSE" | "INCOME" }> = [
  { keywords: ["uber", "ola", "rapido", "metro", "fuel", "petrol", "diesel", "flight", "train", "irctc"], category: "Transport", type: "EXPENSE" },
  { keywords: ["zomato", "swiggy", "cafe", "coffee", "latte", "restaurant", "starbucks", "bakery", "grocery", "bigbasket", "blinkit"], category: "Food", type: "EXPENSE" },
  { keywords: ["amazon", "flipkart", "myntra", "ajio", "mall", "electronics", "clothing"], category: "Shopping", type: "EXPENSE" },
  { keywords: ["rent", "lease", "maintenance", "society", "mortgage", "airbnb"], category: "Housing", type: "EXPENSE" },
  { keywords: ["electricity", "water", "wifi", "broadband", "jio", "airtel", "recharge", "gas", "bill"], category: "Utilities", type: "EXPENSE" },
  { keywords: ["netflix", "spotify", "prime", "hotstar", "movie", "cinema", "bookmyshow", "gaming"], category: "Entertainment", type: "EXPENSE" },
  { keywords: ["pharmacy", "apollo", "doctor", "clinic", "hospital", "medplus", "gym", "fitness"], category: "Health", type: "EXPENSE" },
  { keywords: ["salary", "payroll", "stipend", "bonus"], category: "Salary", type: "INCOME" },
  { keywords: ["freelance", "consulting", "invoice", "payout", "dividend", "interest", "refund"], category: "Freelance", type: "INCOME" },
];

// Lightweight token-prior ML fallback stub for descriptions not covered by exact keywords
const ML_TOKEN_PRIORS: Record<string, { category: string; type: "EXPENSE" | "INCOME"; weight: number }> = {
  bistro: { category: "Food", type: "EXPENSE", weight: 0.72 },
  diner: { category: "Food", type: "EXPENSE", weight: 0.74 },
  cab: { category: "Transport", type: "EXPENSE", weight: 0.71 },
  parking: { category: "Transport", type: "EXPENSE", weight: 0.73 },
  cloud: { category: "Utilities", type: "EXPENSE", weight: 0.68 },
  hosting: { category: "Utilities", type: "EXPENSE", weight: 0.69 },
  subscription: { category: "Entertainment", type: "EXPENSE", weight: 0.66 },
  royalty: { category: "Freelance", type: "INCOME", weight: 0.7 },
};

export function suggestCategory(description?: string | null): CategorizationResult {
  const normalized = (description || "").toLowerCase().trim();
  if (!normalized) {
    return { category: null, type: "EXPENSE", confidence: 0, method: "none" };
  }

  for (const rule of KEYWORD_RULES) {
    if (rule.keywords.some((kw) => normalized.includes(kw))) {
      return { category: rule.category, type: rule.type, confidence: 0.95, method: "keyword-rule" };
    }
  }

  const tokens = normalized.split(/[^a-z0-9]+/).filter(Boolean);
  for (const token of tokens) {
    const match = ML_TOKEN_PRIORS[token];
    if (match) {
      return { category: match.category, type: match.type, confidence: match.weight, method: "ml-stub" };
    }
  }

  return { category: null, type: "EXPENSE", confidence: 0, method: "none" };
}
