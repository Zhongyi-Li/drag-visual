import {
  Dataset,
  DatasetFieldOptions,
  DatasetQueryResult,
  type DatasetField,
  type DatasetQueryRequest,
  type DatasetSummary,
} from "@drag-visual/contracts";
import { Inject, Injectable, Logger, type OnModuleInit } from "@nestjs/common";

import { PrismaService } from "../prisma/prisma.service.js";
import { quoteDatabaseIdentifier } from "./database-driver.js";
import { buildDatabaseQuery, DATABASE_ROW_LIMIT, normalizeDatabaseCell } from "./database-query.js";
import { DatasetQueryInvalidError, DatasetUpstreamError } from "./dataset.errors.js";
import type { DatasetRepository } from "./dataset.repository.js";
import { seedDemoDatasets } from "./demo-dataset.seed.js";

export const DEMO_DATASET_PREFIX = "demo-";
export const DEMO_RETAIL_ORDERS_DATASET_ID = "demo-retail-orders";
export const DEMO_INVENTORY_TURNOVER_DATASET_ID = "demo-inventory-turnover";
export const DEMO_STORE_PROFIT_DATASET_ID = "demo-store-profit";

export const isDemoDatasetId = (id: string): boolean => id.startsWith(DEMO_DATASET_PREFIX);

interface DemoDatasetDefinition {
  readonly id: string;
  readonly name: string;
  readonly tableName: string;
  readonly schemaVersion: string;
  readonly defaultOrderBy: string;
  readonly fields: readonly DatasetField[];
}

const DEMO_DATASETS: readonly DemoDatasetDefinition[] = [
  {
    id: DEMO_RETAIL_ORDERS_DATASET_ID,
    name: "零售订单明细",
    tableName: "demo_retail_orders",
    schemaVersion: "demo-retail-orders-v1",
    defaultOrderBy: `"orderDate" DESC, "id" DESC`,
    fields: [
      { key: "orderNo", label: "订单号", type: "string", nullable: false },
      { key: "orderDate", label: "下单日期", type: "date", nullable: false },
      { key: "channel", label: "销售渠道", type: "string", nullable: false },
      { key: "region", label: "大区", type: "string", nullable: false },
      { key: "city", label: "城市", type: "string", nullable: false },
      { key: "storeName", label: "门店/店铺", type: "string", nullable: false },
      { key: "category", label: "商品类目", type: "string", nullable: false },
      { key: "skuName", label: "商品名称", type: "string", nullable: false },
      { key: "orderStatus", label: "订单状态", type: "string", nullable: false },
      { key: "customerType", label: "客户类型", type: "string", nullable: false },
      { key: "quantity", label: "销售数量", type: "number", nullable: false },
      { key: "unitPrice", label: "商品单价", type: "number", nullable: false },
      { key: "orderAmount", label: "订单金额", type: "number", nullable: false },
      { key: "discountAmount", label: "优惠金额", type: "number", nullable: false },
      { key: "paidAmount", label: "实付金额", type: "number", nullable: false },
      { key: "grossProfit", label: "毛利额", type: "number", nullable: false },
    ],
  },
  {
    id: DEMO_INVENTORY_TURNOVER_DATASET_ID,
    name: "商品库存周转",
    tableName: "demo_inventory_turnover",
    schemaVersion: "demo-inventory-turnover-v1",
    defaultOrderBy: `"statDate" DESC, "id" DESC`,
    fields: [
      { key: "statDate", label: "统计日期", type: "date", nullable: false },
      { key: "statMonth", label: "统计月份", type: "string", nullable: false },
      { key: "warehouseName", label: "仓库名称", type: "string", nullable: false },
      { key: "region", label: "区域", type: "string", nullable: false },
      { key: "category", label: "商品类目", type: "string", nullable: false },
      { key: "skuCode", label: "SKU编码", type: "string", nullable: false },
      { key: "skuName", label: "商品名称", type: "string", nullable: false },
      { key: "openingQty", label: "期初库存", type: "number", nullable: false },
      { key: "inboundQty", label: "本期入库", type: "number", nullable: false },
      { key: "outboundQty", label: "本期出库", type: "number", nullable: false },
      { key: "closingQty", label: "期末库存", type: "number", nullable: false },
      { key: "inventoryValue", label: "库存金额", type: "number", nullable: false },
      { key: "turnoverDays", label: "周转天数", type: "number", nullable: false },
      { key: "turnoverRate", label: "周转率", type: "number", nullable: false },
      { key: "stockoutCount", label: "缺货次数", type: "number", nullable: false },
      { key: "stockStatus", label: "库存状态", type: "string", nullable: false },
    ],
  },
  {
    id: DEMO_STORE_PROFIT_DATASET_ID,
    name: "门店经营利润",
    tableName: "demo_store_profit",
    schemaVersion: "demo-store-profit-v1",
    defaultOrderBy: `"statDate" DESC, "id" DESC`,
    fields: [
      { key: "statDate", label: "核算日期", type: "date", nullable: false },
      { key: "statMonth", label: "核算月份", type: "string", nullable: false },
      { key: "region", label: "大区", type: "string", nullable: false },
      { key: "city", label: "城市", type: "string", nullable: false },
      { key: "storeName", label: "门店名称", type: "string", nullable: false },
      { key: "storeType", label: "门店类型", type: "string", nullable: false },
      { key: "revenue", label: "营业收入", type: "number", nullable: false },
      { key: "cogs", label: "商品成本", type: "number", nullable: false },
      { key: "grossProfit", label: "毛利额", type: "number", nullable: false },
      { key: "grossMarginPct", label: "毛利率(%)", type: "number", nullable: false },
      { key: "laborCost", label: "人力成本", type: "number", nullable: false },
      { key: "rentCost", label: "租金物业", type: "number", nullable: false },
      { key: "marketingCost", label: "营销费用", type: "number", nullable: false },
      { key: "netProfit", label: "净利润", type: "number", nullable: false },
      { key: "netMarginPct", label: "净利率(%)", type: "number", nullable: false },
      { key: "orderCount", label: "订单数", type: "number", nullable: false },
      { key: "avgOrderValue", label: "客单价", type: "number", nullable: false },
    ],
  },
];

const DEMO_DATASET_BY_ID = new Map(DEMO_DATASETS.map((def) => [def.id, def]));

const toDatasetSchema = (def: DemoDatasetDefinition): Dataset =>
  Dataset.parse({
    id: def.id,
    name: def.name,
    fields: def.fields,
    parameters: [],
    schemaVersion: def.schemaVersion,
  });

@Injectable()
export class DemoDatasetRepository implements DatasetRepository, OnModuleInit {
  private readonly logger = new Logger(DemoDatasetRepository.name);

  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === "test") return;
    if (typeof this.prisma?.demoRetailOrder?.count !== "function") return;
    try {
      const summary = await seedDemoDatasets(this.prisma);
      this.logger.log(
        `Demo datasets ready (orders=${summary.retailOrders}, inventory=${summary.inventoryTurnover}, profit=${summary.storeProfit})`,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `Skipped demo dataset initialization: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async list(): Promise<readonly DatasetSummary[]> {
    return DEMO_DATASETS.map((def) => ({
      id: def.id,
      name: def.name,
      sourceName: `public.${def.tableName}`,
      schemaVersion: def.schemaVersion,
    }));
  }

  async getSchema(id: string): Promise<Dataset | null> {
    const def = DEMO_DATASET_BY_ID.get(id);
    return def ? toDatasetSchema(def) : null;
  }

  async query(id: string, request: DatasetQueryRequest): Promise<DatasetQueryResult | null> {
    const def = DEMO_DATASET_BY_ID.get(id);
    if (!def) return null;
    const schema = toDatasetSchema(def);
    const { sql, values, columns } = buildDatabaseQuery(
      "postgresql",
      { schema: "public", name: def.tableName },
      schema,
      request,
    );
    const orderedSql = request.aggregation
      ? sql
      : sql.replace(/ LIMIT (\d+)$/, ` ORDER BY ${def.defaultOrderBy} LIMIT $1`);
    try {
      const rows = await this.prisma.$queryRawUnsafe<Record<string, unknown>[]>(orderedSql, ...values);
      return DatasetQueryResult.parse({
        columns,
        rows: rows
          .slice(0, DATABASE_ROW_LIMIT)
          .map((row) => Object.fromEntries(columns.map((field) => [field.key, normalizeDatabaseCell(row[field.key], field)]))),
        sampledAt: new Date().toISOString(),
        datasetName: def.name,
        ...(rows.length > DATABASE_ROW_LIMIT
          ? { warnings: [`数据超过 ${DATABASE_ROW_LIMIT} 行，当前返回前 ${DATABASE_ROW_LIMIT} 行；请添加筛选或使用图表聚合。`] }
          : { total: rows.length }),
      });
    } catch (error: unknown) {
      if (error instanceof DatasetQueryInvalidError) throw error;
      throw new DatasetUpstreamError();
    }
  }

  async getFieldOptions(
    id: string,
    fieldKey: string,
    search: string | undefined,
    limit: number,
  ): Promise<DatasetFieldOptions | null> {
    const def = DEMO_DATASET_BY_ID.get(id);
    if (!def) return null;
    const field = def.fields.find((candidate) => candidate.key === fieldKey);
    if (!field || !["string", "boolean"].includes(field.type)) throw new DatasetQueryInvalidError();
    const quote = (value: string) => quoteDatabaseIdentifier("postgresql", value);
    const column = quote(fieldKey);
    const source = `${quote("public")}.${quote(def.tableName)}`;
    const textValue = `CAST(${column} AS TEXT)`;
    const matching = search ? ` AND STRPOS(LOWER(${textValue}), $1) > 0` : "";
    const cappedLimit = Math.max(1, Math.min(200, Math.floor(limit)));
    const sql = `SELECT DISTINCT ${textValue} AS ${quote("value")} FROM ${source} WHERE ${column} IS NOT NULL${matching} ORDER BY ${quote("value")} LIMIT ${cappedLimit}`;
    try {
      const rows = await this.prisma.$queryRawUnsafe<{ value: unknown }[]>(
        sql,
        ...(search ? [search.toLowerCase()] : []),
      );
      return DatasetFieldOptions.parse({ options: rows.map((row) => String(row.value)) });
    } catch {
      throw new DatasetUpstreamError();
    }
  }
}
