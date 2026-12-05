import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";

import { PrismaClient } from "../src/generated/prisma/client.js";
import { seedDemoDatasets } from "../src/datasets/demo-dataset.seed.js";

const reset = process.argv.includes("--reset");
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});

try {
  const summary = await seedDemoDatasets(prisma, { reset });
  console.log(
    `[seed:demo] ${reset ? "Reset and seeded" : "Ensured"} demo datasets: `
    + `demo_retail_orders=${summary.retailOrders}, `
    + `demo_inventory_turnover=${summary.inventoryTurnover}, `
    + `demo_store_profit=${summary.storeProfit}`,
  );
} finally {
  await prisma.$disconnect();
}
