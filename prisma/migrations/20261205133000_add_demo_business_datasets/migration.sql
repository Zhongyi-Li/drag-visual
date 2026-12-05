-- CreateTable
CREATE TABLE "demo_retail_orders" (
    "id" SERIAL NOT NULL,
    "orderNo" TEXT NOT NULL,
    "orderDate" TIMESTAMP(3) NOT NULL,
    "channel" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "storeName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "skuName" TEXT NOT NULL,
    "orderStatus" TEXT NOT NULL,
    "customerType" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" DOUBLE PRECISION NOT NULL,
    "orderAmount" DOUBLE PRECISION NOT NULL,
    "discountAmount" DOUBLE PRECISION NOT NULL,
    "paidAmount" DOUBLE PRECISION NOT NULL,
    "grossProfit" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "demo_retail_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demo_inventory_turnover" (
    "id" SERIAL NOT NULL,
    "statDate" TIMESTAMP(3) NOT NULL,
    "statMonth" TEXT NOT NULL,
    "warehouseName" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "skuCode" TEXT NOT NULL,
    "skuName" TEXT NOT NULL,
    "openingQty" INTEGER NOT NULL,
    "inboundQty" INTEGER NOT NULL,
    "outboundQty" INTEGER NOT NULL,
    "closingQty" INTEGER NOT NULL,
    "inventoryValue" DOUBLE PRECISION NOT NULL,
    "turnoverDays" DOUBLE PRECISION NOT NULL,
    "turnoverRate" DOUBLE PRECISION NOT NULL,
    "stockoutCount" INTEGER NOT NULL,
    "stockStatus" TEXT NOT NULL,

    CONSTRAINT "demo_inventory_turnover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demo_store_profit" (
    "id" SERIAL NOT NULL,
    "statDate" TIMESTAMP(3) NOT NULL,
    "statMonth" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "storeName" TEXT NOT NULL,
    "storeType" TEXT NOT NULL,
    "revenue" DOUBLE PRECISION NOT NULL,
    "cogs" DOUBLE PRECISION NOT NULL,
    "grossProfit" DOUBLE PRECISION NOT NULL,
    "grossMarginPct" DOUBLE PRECISION NOT NULL,
    "laborCost" DOUBLE PRECISION NOT NULL,
    "rentCost" DOUBLE PRECISION NOT NULL,
    "marketingCost" DOUBLE PRECISION NOT NULL,
    "netProfit" DOUBLE PRECISION NOT NULL,
    "netMarginPct" DOUBLE PRECISION NOT NULL,
    "orderCount" INTEGER NOT NULL,
    "avgOrderValue" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "demo_store_profit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "demo_retail_orders_orderNo_key" ON "demo_retail_orders"("orderNo");

-- CreateIndex
CREATE INDEX "demo_retail_orders_orderDate_idx" ON "demo_retail_orders"("orderDate");

-- CreateIndex
CREATE INDEX "demo_retail_orders_region_channel_idx" ON "demo_retail_orders"("region", "channel");

-- CreateIndex
CREATE INDEX "demo_inventory_turnover_statDate_idx" ON "demo_inventory_turnover"("statDate");

-- CreateIndex
CREATE INDEX "demo_inventory_turnover_warehouseName_category_idx" ON "demo_inventory_turnover"("warehouseName", "category");

-- CreateIndex
CREATE INDEX "demo_store_profit_statDate_idx" ON "demo_store_profit"("statDate");

-- CreateIndex
CREATE INDEX "demo_store_profit_region_storeType_idx" ON "demo_store_profit"("region", "storeType");
