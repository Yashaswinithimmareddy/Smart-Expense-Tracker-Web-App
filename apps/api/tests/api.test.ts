import request from "supertest";
import app from "../src/server";
import { convertCurrency } from "../src/services/fx";
import { suggestCategory } from "../src/services/categorize";

describe("Smart Expense Tracker API unit & route checks", () => {
  it("responds to /health", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("exposes /rates for multi-currency conversion", async () => {
    const res = await request(app).get("/rates");
    expect(res.status).toBe(200);
    expect(res.body.rates.INR).toBeGreaterThan(1);
    expect(convertCurrency(10, "USD", "INR")).toBeCloseTo(835, 1);
  });

  it("rejects unauthenticated access to /transactions", async () => {
    const res = await request(app).get("/transactions");
    expect(res.status).toBe(401);
  });

  it("auto-categorizes descriptions with keyword rules and ML stub", () => {
    expect(suggestCategory("Swiggy Dinner Order").category).toBe("Food");
    expect(suggestCategory("Uber Airport Ride").category).toBe("Transport");
    expect(suggestCategory("Cloud Hosting Invoice").category).toBe("Utilities");
  });
});
