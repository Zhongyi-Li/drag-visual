import type { Prisma, PrismaClient } from "../generated/prisma/client.js";

const createSeededRandom = (initialSeed: number) => {
  let state = initialSeed >>> 0;
  return (): number => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
};

const round2 = (value: number): number => Math.round(value * 100) / 100;

const pickWeighted = <T>(rand: () => number, items: readonly { value: T; weight: number }[]): T => {
  const total = items.reduce((sum, item) => sum + item.weight, 0);
  let target = rand() * total;
  for (const item of items) {
    target -= item.weight;
    if (target <= 0) return item.value;
  }
  return items[items.length - 1]!.value;
};

interface RegionProfile {
  readonly region: string;
  readonly warehouse: string;
  readonly weight: number;
  readonly cities: readonly string[];
}

const REGIONS: readonly RegionProfile[] = [
  { region: "华东", warehouse: "上海中心仓", weight: 32, cities: ["上海", "杭州", "南京", "苏州"] },
  { region: "华南", warehouse: "广州华南仓", weight: 24, cities: ["深圳", "广州", "佛山"] },
  { region: "华北", warehouse: "北京华北仓", weight: 20, cities: ["北京", "天津", "青岛"] },
  { region: "西南", warehouse: "成都西南仓", weight: 13, cities: ["成都", "重庆"] },
  { region: "华中", warehouse: "武汉华中仓", weight: 11, cities: ["武汉", "长沙"] },
];

const CHANNELS = [
  { value: "线上天猫", weight: 28 },
  { value: "京东自营", weight: 24 },
  { value: "抖音电商", weight: 20 },
  { value: "微信小程序", weight: 12 },
  { value: "线下门店", weight: 16 },
] as const;

interface SkuProfile {
  readonly skuCode: string;
  readonly skuName: string;
  readonly category: string;
  readonly basePrice: number;
  readonly marginRate: number;
}

const SKUS: readonly SkuProfile[] = [
  { skuCode: "SKU-3C-001", skuName: "降噪蓝牙耳机 Pro", category: "3C数码", basePrice: 699, marginRate: 0.34 },
  { skuCode: "SKU-3C-002", skuName: "氮化镓 100W 快充套装", category: "3C数码", basePrice: 199, marginRate: 0.42 },
  { skuCode: "SKU-3C-003", skuName: "智能运动手表 S4", category: "3C数码", basePrice: 1299, marginRate: 0.31 },
  { skuCode: "SKU-HM-001", skuName: "空气循环无叶风扇", category: "家居生活", basePrice: 459, marginRate: 0.38 },
  { skuCode: "SKU-HM-002", skuName: "全棉四件套轻奢款", category: "家居生活", basePrice: 329, marginRate: 0.46 },
  { skuCode: "SKU-HM-003", skuName: "多功能破壁料理机", category: "家居生活", basePrice: 549, marginRate: 0.36 },
  { skuCode: "SKU-BT-001", skuName: "玻尿酸保湿修护精华", category: "美妆个护", basePrice: 268, marginRate: 0.58 },
  { skuCode: "SKU-BT-002", skuName: "氨基酸温和洁面慕斯", category: "美妆个护", basePrice: 118, marginRate: 0.62 },
  { skuCode: "SKU-FD-001", skuName: "每日坚果混合礼盒", category: "食品饮料", basePrice: 138, marginRate: 0.41 },
  { skuCode: "SKU-FD-002", skuName: "精品冷萃挂耳咖啡", category: "食品饮料", basePrice: 89, marginRate: 0.49 },
  { skuCode: "SKU-AP-001", skuName: "轻薄防晒皮肤衣", category: "服饰鞋包", basePrice: 239, marginRate: 0.52 },
  { skuCode: "SKU-AP-002", skuName: "城市通勤双肩背包", category: "服饰鞋包", basePrice: 359, marginRate: 0.48 },
];

const ORDER_STATUSES = [
  { value: "已完成", weight: 74 },
  { value: "已签收", weight: 14 },
  { value: "已发货", weight: 7 },
  { value: "售后退款", weight: 5 },
] as const;

const CUSTOMER_TYPES = [
  { value: "复购会员", weight: 46 },
  { value: "新客", weight: 34 },
  { value: "VIP会员", weight: 20 },
] as const;

const STORE_TYPES = ["旗舰店", "标准店", "社区店", "奥莱店"] as const;

const SEASONAL_MULTIPLIER: readonly number[] = [
  1.15, // Dec (双十二/年终)
  1.08, // Jan (年货节)
  0.84, // Feb (春节后淡季)
  0.94, // Mar
  0.98, // Apr
  1.04, // May
  1.24, // Jun (618)
  0.96, // Jul
  1.00, // Aug
  1.05, // Sep
  1.08, // Oct
  1.32, // Nov (双十一)
];

interface MonthWindow {
  readonly year: number;
  readonly month: number; // 1..12
  readonly label: string;
  readonly startDate: Date;
  readonly daysInMonth: number;
  readonly seasonality: number;
}

const buildLast12Months = (): readonly MonthWindow[] => {
  // Fixed 12-month window ending 2026-11 so seeded data is deterministic and always fresh for demos
  const startYear = 2025;
  const startMonth = 12;
  const windows: MonthWindow[] = [];
  for (let i = 0; i < 12; i += 1) {
    const totalMonths = startYear * 12 + (startMonth - 1) + i;
    const year = Math.floor(totalMonths / 12);
    const month = (totalMonths % 12) + 1;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    windows.push({
      year,
      month,
      label: `${year}-${String(month).padStart(2, "0")}`,
      startDate: new Date(Date.UTC(year, month - 1, 1)),
      daysInMonth,
      seasonality: SEASONAL_MULTIPLIER[i] ?? 1,
    });
  }
  return windows;
};

interface StoreProfile {
  readonly region: string;
  readonly city: string;
  readonly storeName: string;
  readonly storeType: (typeof STORE_TYPES)[number];
  readonly baseMonthlyRevenue: number;
}

const buildStores = (): readonly StoreProfile[] => {
  const stores: StoreProfile[] = [];
  const suffixes: readonly { label: string; type: (typeof STORE_TYPES)[number]; scale: number }[] = [
    { label: "万象城旗舰店", type: "旗舰店", scale: 1.55 },
    { label: "中心广场标准店", type: "标准店", scale: 1.0 },
    { label: "悦荟社区店", type: "社区店", scale: 0.72 },
  ];
  for (const region of REGIONS) {
    for (const city of region.cities) {
      for (const suffix of suffixes.slice(0, stores.length < 24 ? 2 : 3)) {
        if (stores.length >= 30) break;
        const type = city === "佛山" || city === "青岛" ? "奥莱店" : suffix.type;
        const base = (region.region === "华东" || region.region === "华南" ? 260_000 : 195_000) * suffix.scale;
        stores.push({
          region: region.region,
          city,
          storeName: `${city}${suffix.label}`,
          storeType: type,
          baseMonthlyRevenue: base,
        });
      }
      if (stores.length >= 30) break;
    }
    if (stores.length >= 30) break;
  }
  return stores;
};

export const generateDemoRetailOrders = (): Prisma.DemoRetailOrderCreateManyInput[] => {
  const rand = createSeededRandom(20261205);
  const months = buildLast12Months();
  const stores = buildStores();
  const storesByCity = new Map<string, StoreProfile[]>();
  for (const store of stores) {
    const list = storesByCity.get(store.city) ?? [];
    list.push(store);
    storesByCity.set(store.city, list);
  }

  const rows: Prisma.DemoRetailOrderCreateManyInput[] = [];
  const totalOrders = 800;
  const monthWeights = months.map((m) => ({ value: m, weight: m.seasonality }));
  const regionWeights = REGIONS.map((r) => ({ value: r, weight: r.weight }));

  for (let i = 1; i <= totalOrders; i += 1) {
    const month = pickWeighted(rand, monthWeights);
    const region = pickWeighted(rand, regionWeights);
    const city = region.cities[Math.floor(rand() * region.cities.length)]!;
    const channel = pickWeighted(rand, CHANNELS);
    const cityStores = storesByCity.get(city) ?? stores;
    const store = cityStores[Math.floor(rand() * cityStores.length)]!;
    const storeName = channel === "线下门店" ? store.storeName : `${channel}官方旗舰店`;
    const sku = SKUS[Math.floor(rand() * SKUS.length)]!;
    const orderStatus = pickWeighted(rand, ORDER_STATUSES);
    const customerType = pickWeighted(rand, CUSTOMER_TYPES);

    const day = 1 + Math.floor(rand() * month.daysInMonth);
    const hour = 8 + Math.floor(rand() * 15);
    const minute = Math.floor(rand() * 60);
    const orderDate = new Date(Date.UTC(month.year, month.month - 1, day, hour, minute, 0));

    const quantity = 1 + Math.floor(rand() * (sku.basePrice < 200 ? 6 : 3));
    const unitPrice = round2(sku.basePrice * (0.94 + rand() * 0.12));
    const orderAmount = round2(unitPrice * quantity);
    const discountRate = customerType === "VIP会员" ? 0.08 + rand() * 0.08 : rand() * 0.1;
    const discountAmount = round2(orderAmount * discountRate);
    const paidAmount = round2(orderAmount - discountAmount);
    const grossProfit = orderStatus === "售后退款"
      ? round2(-paidAmount * 0.15)
      : round2(paidAmount * (sku.marginRate + (rand() - 0.5) * 0.06));

    rows.push({
      orderNo: `ORD-${month.year}${String(month.month).padStart(2, "0")}-${String(i).padStart(4, "0")}`,
      orderDate,
      channel,
      region: region.region,
      city,
      storeName,
      category: sku.category,
      skuName: sku.skuName,
      orderStatus,
      customerType,
      quantity,
      unitPrice,
      orderAmount,
      discountAmount,
      paidAmount,
      grossProfit,
    });
  }
  return rows;
};

export const generateDemoInventoryTurnover = (): Prisma.DemoInventoryTurnoverCreateManyInput[] => {
  const rand = createSeededRandom(20261206);
  const months = buildLast12Months();
  const rows: Prisma.DemoInventoryTurnoverCreateManyInput[] = [];
  // 5 warehouses * 8 representative SKUs * 12 months = 480 rows
  const trackedSkus = SKUS.slice(0, 8);

  for (const region of REGIONS) {
    for (const sku of trackedSkus) {
      let prevClosing = 180 + Math.floor(rand() * 320);
      for (const month of months) {
        const openingQty = prevClosing;
        const demandBase = Math.round((120 + rand() * 190) * month.seasonality * (region.weight / 20));
        const inboundQty = Math.max(40, Math.round(demandBase * (0.85 + rand() * 0.35)));
        const available = openingQty + inboundQty;
        const outboundQty = Math.min(available, Math.max(20, demandBase));
        const closingQty = Math.max(0, available - outboundQty);
        prevClosing = closingQty;

        const avgQty = Math.max(1, (openingQty + closingQty) / 2);
        const turnoverRate = round2(outboundQty / avgQty);
        const turnoverDays = round2(Math.min(120, 30 / Math.max(0.25, turnoverRate)));
        const inventoryValue = round2(closingQty * sku.basePrice * (1 - sku.marginRate));
        const stockoutCount = closingQty < 35 ? 1 + Math.floor(rand() * 4) : rand() < 0.08 ? 1 : 0;

        let stockStatus = "健康";
        if (closingQty < 30 || stockoutCount >= 2) stockStatus = "缺货";
        else if (turnoverDays > 55) stockStatus = "积压";
        else if (closingQty < 80 || turnoverDays > 40) stockStatus = "预警";

        rows.push({
          statDate: month.startDate,
          statMonth: month.label,
          warehouseName: region.warehouse,
          region: region.region,
          category: sku.category,
          skuCode: sku.skuCode,
          skuName: sku.skuName,
          openingQty,
          inboundQty,
          outboundQty,
          closingQty,
          inventoryValue,
          turnoverDays,
          turnoverRate,
          stockoutCount,
          stockStatus,
        });
      }
    }
  }
  return rows;
};

export const generateDemoStoreProfit = (): Prisma.DemoStoreProfitCreateManyInput[] => {
  const rand = createSeededRandom(20261207);
  const months = buildLast12Months();
  const stores = buildStores();
  const rows: Prisma.DemoStoreProfitCreateManyInput[] = [];

  for (const store of stores) {
    for (const month of months) {
      const revenue = round2(store.baseMonthlyRevenue * month.seasonality * (0.88 + rand() * 0.24));
      const cogsRate = store.storeType === "奥莱店" ? 0.62 : store.storeType === "旗舰店" ? 0.52 : 0.56;
      const cogs = round2(revenue * (cogsRate + (rand() - 0.5) * 0.04));
      const grossProfit = round2(revenue - cogs);
      const grossMarginPct = round2((grossProfit / revenue) * 100);

      const laborCost = round2(revenue * (0.11 + rand() * 0.03));
      const rentCost = round2(store.baseMonthlyRevenue * (store.storeType === "旗舰店" ? 0.13 : 0.095));
      const marketingCost = round2(revenue * (0.04 + rand() * 0.035) * month.seasonality);
      const netProfit = round2(grossProfit - laborCost - rentCost - marketingCost);
      const netMarginPct = round2((netProfit / revenue) * 100);

      const avgOrderValue = round2(260 + rand() * 240);
      const orderCount = Math.max(80, Math.round(revenue / avgOrderValue));

      rows.push({
        statDate: month.startDate,
        statMonth: month.label,
        region: store.region,
        city: store.city,
        storeName: store.storeName,
        storeType: store.storeType,
        revenue,
        cogs,
        grossProfit,
        grossMarginPct,
        laborCost,
        rentCost,
        marketingCost,
        netProfit,
        netMarginPct,
        orderCount,
        avgOrderValue,
      });
    }
  }
  return rows;
};

export interface DemoSeedSummary {
  readonly retailOrders: number;
  readonly inventoryTurnover: number;
  readonly storeProfit: number;
}

export const seedDemoDatasets = async (
  prisma: Pick<PrismaClient, "demoRetailOrder" | "demoInventoryTurnover" | "demoStoreProfit">,
  options: { reset?: boolean } = {},
): Promise<DemoSeedSummary> => {
  if (options.reset) {
    await prisma.demoRetailOrder.deleteMany();
    await prisma.demoInventoryTurnover.deleteMany();
    await prisma.demoStoreProfit.deleteMany();
  }

  let retailOrders = await prisma.demoRetailOrder.count();
  if (retailOrders === 0) {
    const data = generateDemoRetailOrders();
    await prisma.demoRetailOrder.createMany({ data });
    retailOrders = data.length;
  }

  let inventoryTurnover = await prisma.demoInventoryTurnover.count();
  if (inventoryTurnover === 0) {
    const data = generateDemoInventoryTurnover();
    await prisma.demoInventoryTurnover.createMany({ data });
    inventoryTurnover = data.length;
  }

  let storeProfit = await prisma.demoStoreProfit.count();
  if (storeProfit === 0) {
    const data = generateDemoStoreProfit();
    await prisma.demoStoreProfit.createMany({ data });
    storeProfit = data.length;
  }

  return { retailOrders, inventoryTurnover, storeProfit };
};
