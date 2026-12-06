/**
 * Static multi-currency FX rates expressed relative to 1 USD.
 * Replace with a live FX feed (e.g. OpenExchangeRates / ECB) in production.
 */
export const USD_RATES: Record<string, number> = {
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

export function getRate(fromCurrency: string, toCurrency: string): number {
  const from = (fromCurrency || "INR").toUpperCase();
  const to = (toCurrency || "INR").toUpperCase();
  if (from === to) return 1;
  const fromUsd = USD_RATES[from];
  const toUsd = USD_RATES[to];
  if (!fromUsd || !toUsd) {
    throw new Error(`Unsupported currency conversion: ${from} -> ${to}`);
  }
  return Number((toUsd / fromUsd).toFixed(6));
}

export function convertCurrency(amount: number, fromCurrency: string, toCurrency: string): number {
  const rate = getRate(fromCurrency, toCurrency);
  return Number((amount * rate).toFixed(2));
}
