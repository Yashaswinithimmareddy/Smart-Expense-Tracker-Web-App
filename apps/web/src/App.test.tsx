import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("Smart Expense Tracker App", () => {
  it("renders sign-in screen when no token is present", () => {
    localStorage.clear();
    render(<App />);
    expect(screen.getByText(/Smart Expense Tracker/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sign In/i })).toBeInTheDocument();
  });
});
