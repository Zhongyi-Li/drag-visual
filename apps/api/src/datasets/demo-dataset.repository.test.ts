import { describe, expect, it, vi } from "vitest";

import {
  DEMO_INVENTORY_TURNOVER_DATASET_ID,
  DEMO_RETAIL_ORDERS_DATASET_ID,
  DEMO_STORE_PROFIT_DATASET_ID,
  DemoDatasetRepository,
  isDemoDatasetId,
} from "./demo-dataset.repository.js";
import {
  generateDemoInventoryTurnover,
  generateDemoRetailOrders,
  generateDemoStoreProfit,
  seedDemoDatasets,
} from "./demo-dataset.seed.js";

describe("demo-dataset.seed", () => {
  it("generates deterministic retail, inventory, and store profit records", () => {
    const orders = generateDemoRetailOrders();
    const inventory = generateDemoInventoryTurnover();
    const profit = generateDemoStoreProfit();

    expect(orders).toHaveLength(800);
    expect(inventory).toHaveLength(480);
    expect(profit).toHaveLength(360);
    expect(orders[0]).toEqual(generateDemoRetailOrders()[0]);
    expect(new Set(orders.map((o) => o.orderNo)).size).toBe(800);
    expect(profit.every((p) => p.revenue > 0 && p.orderCount > 0)).toBe(true);
  });

  it("seeds empty tables idempotently and supports reset", async () => {
    const prisma = {
      demoRetailOrder: {
        count: vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(800),
        createMany: vi.fn().mockResolvedValue({ count: 800 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 800 }),
      },
      demoInventoryTurnover: {
        count: vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(480),
        createMany: vi.fn().mockResolvedValue({ count: 480 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 480 }),
      },
      demoStoreProfit: {
        count: vi.fn().mockResolvedValueOnce(0).mockResolvedValueOnce(360),
        createMany: vi.fn().mockResolvedValue({ count: 360 }),
        deleteMany: vi.fn().mockResolvedValue({ count: 360 }),
      },
    };

    const first = await seedDemoDatasets(prisma as never);
    expect(first).toEqual({ retailOrders: 800, inventoryTurnover: 480, storeProfit: 360 });
    expect(prisma.demoRetailOrder.createMany).toHaveBeenCalledTimes(1);

    const second = await seedDemoDatasets(prisma as never);
    expect(second).toEqual({ retailOrders: 800, inventoryTurnover: 480, storeProfit: 360 });
    expect(prisma.demoRetailOrder.createMany).toHaveBeenCalledTimes(1);
  });
});

describe("DemoDatasetRepository", () => {
  it("lists all 3 public demo datasets and resolves their schemas", async () => {
    const repo = new DemoDatasetRepository({} as never);
    const list = await repo.list();

    expect(list.map((d) => d.id)).toEqual([
      DEMO_RETAIL_ORDERS_DATASET_ID,
      DEMO_INVENTORY_TURNOVER_DATASET_ID,
      DEMO_STORE_PROFIT_DATASET_ID,
    ]);
    expect(isDemoDatasetId(DEMO_RETAIL_ORDERS_DATASET_ID)).toBe(true);
    expect(isDemoDatasetId("uploaded-123")).toBe(false);

    const schema = await repo.getSchema(DEMO_RETAIL_ORDERS_DATASET_ID);
    expect(schema?.name).toBe("零售订单明细");
    expect(schema?.fields.some((f) => f.key === "paidAmount" && f.type === "number")).toBe(true);
    expect(await repo.getSchema("unknown-id")).toBeNull();
  });

  it("queries PostgreSQL with parameterized filters and aggregations", async () => {
    const $queryRawUnsafe = vi.fn().mockResolvedValue([
      { region: "华东", paidAmount: "123456.78" },
    ]);
    const repo = new DemoDatasetRepository({ $queryRawUnsafe } as never);

    const result = await repo.query(DEMO_RETAIL_ORDERS_DATASET_ID, {
      parameters: {},
      filters: [{ kind: "fieldValue", fieldKey: "region", values: ["华东"] }],
      aggregation: {
        groupBy: ["region"],
        measures: [{ fieldKey: "paidAmount", aggregation: "sum" }],
      },
    });

    expect($queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('SELECT "region", SUM("paidAmount") AS "paidAmount" FROM "public"."demo_retail_orders" WHERE "region" IN ($1) GROUP BY "region"'),
      "华东",
    );
    expect(result?.rows).toEqual([{ region: "华东", paidAmount: 123456.78 }]);
  });

  it("returns distinct field options with optional search", async () => {
    const $queryRawUnsafe = vi.fn().mockResolvedValue([{ value: "华东" }, { value: "华南" }]);
    const repo = new DemoDatasetRepository({ $queryRawUnsafe } as never);

    const options = await repo.getFieldOptions(DEMO_STORE_PROFIT_DATASET_ID, "region", "华", 50);

    expect($queryRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('FROM "public"."demo_store_profit"'),
      "华",
    );
    expect(options).toEqual({ options: ["华东", "华南"] });
  });
});
