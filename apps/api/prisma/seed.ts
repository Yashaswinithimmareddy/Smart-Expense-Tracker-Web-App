import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const email = "demo@expensetracker.dev";
  const passwordHash = await bcrypt.hash("DemoPass123!", 10);

  const user = await prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      password: passwordHash,
      name: "Aarav Sharma",
      currency: "INR",
    },
  });

  const catDefs = [
    { name: "Food", type: "EXPENSE" as const, icon: "utensils" },
    { name: "Transport", type: "EXPENSE" as const, icon: "car" },
    { name: "Housing", type: "EXPENSE" as const, icon: "home" },
    { name: "Utilities", type: "EXPENSE" as const, icon: "zap" },
    { name: "Salary", type: "INCOME" as const, icon: "briefcase" },
  ];

  const cats: Record<string, string> = {};
  for (const c of catDefs) {
    const row = await prisma.category.upsert({
      where: { userId_name_type: { userId: user.id, name: c.name, type: c.type } },
      update: {},
      create: { ...c, userId: user.id },
    });
    cats[c.name] = row.id;
  }

  const now = new Date();
  await prisma.transaction.createMany({
    data: [
      {
        userId: user.id,
        amount: 95000,
        currency: "INR",
        amountBase: 95000,
        type: "INCOME",
        description: "Monthly Tech Salary",
        categoryId: cats["Salary"],
        date: new Date(now.getFullYear(), now.getMonth(), 1),
        source: "manual",
      },
      {
        userId: user.id,
        amount: 22000,
        currency: "INR",
        amountBase: 22000,
        type: "EXPENSE",
        description: "Apartment Rent",
        categoryId: cats["Housing"],
        date: new Date(now.getFullYear(), now.getMonth(), 2),
        source: "manual",
      },
      {
        userId: user.id,
        amount: 45,
        currency: "USD",
        amountBase: 3757.5,
        type: "EXPENSE",
        description: "Cloud Hosting Bill",
        categoryId: cats["Utilities"],
        date: new Date(now.getFullYear(), now.getMonth(), 4),
        source: "manual",
      },
    ],
  });

  await prisma.budget.create({
    data: {
      userId: user.id,
      categoryId: cats["Food"],
      period: "monthly",
      amount: 8000,
      currency: "INR",
      startOn: new Date(now.getFullYear(), now.getMonth(), 1),
    },
  });

  await prisma.recurringRule.create({
    data: {
      userId: user.id,
      pattern: "monthly:1",
      amount: 1499,
      currency: "INR",
      type: "EXPENSE",
      categoryId: cats["Utilities"],
      description: "Fiber Broadband Plan",
      nextRun: now,
      active: true,
    },
  });

  console.log("Seeded demo user:", email);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
