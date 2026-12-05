import { DatabaseDatasetRepository } from "./database-dataset.repository.js";
import type {
  Dataset,
  DatasetCalculatedField,
  DatasetDraft,
  DatasetDraftPreviewRequest,
  DatasetProcessingPublishRequest,
  DatasetProcessingPublishResult,
  DatasetProcessingRecord,
  DatasetProcessingTask,
  DatasetFieldOptions,
  DatasetQueryRequest,
  DatasetQueryResult,
  DatasetSummary,
} from "@drag-visual/contracts";
import { Inject, Injectable, Logger } from "@nestjs/common";

import type { DatasetRepository } from "./dataset.repository.js";
import { DemoDatasetRepository, isDemoDatasetId } from "./demo-dataset.repository.js";
import { UploadedDatasetRepository } from "./uploaded-dataset.repository.js";

@Injectable()
export class DatasetCatalogRepository implements DatasetRepository {
  private readonly logger = new Logger(DatasetCatalogRepository.name);

  constructor(
    @Inject(DemoDatasetRepository)
    private readonly demoDatasets: DemoDatasetRepository,
    @Inject(UploadedDatasetRepository)
    private readonly uploadedDatasets: UploadedDatasetRepository,
    @Inject(DatabaseDatasetRepository)
    private readonly databaseDatasets: DatabaseDatasetRepository,
  ) {}

  async list(ownerId?: string): Promise<readonly DatasetSummary[]> {
    const sources: readonly { name: string; load: () => Promise<readonly DatasetSummary[]> }[] = [
      { name: "demo", load: () => this.demoDatasets.list() },
      { name: "database", load: () => this.databaseDatasets.list(ownerId) },
      { name: "uploaded", load: () => this.uploadedDatasets.list(ownerId) },
    ];
    const results = await Promise.allSettled(sources.map((source) => source.load()));
    return results.flatMap((result, index) => {
      if (result.status === "fulfilled") return result.value;
      this.logger.warn(`Dataset source ${sources[index]!.name} is unavailable; omitted from catalog list.`);
      return [];
    });
  }

  async getSchema(id: string, ownerId?: string): Promise<Dataset | null> {
    if (id.startsWith("database-")) return this.databaseDatasets.getSchema(id, ownerId);
    if (isDemoDatasetId(id)) return this.demoDatasets.getSchema(id);
    return this.uploadedDatasets.getSchema(id, ownerId);
  }

  async query(
    id: string,
    request: DatasetQueryRequest,
    ownerId?: string,
  ): Promise<DatasetQueryResult | null> {
    if (id.startsWith("database-")) return this.databaseDatasets.query(id, request, ownerId);
    if (isDemoDatasetId(id)) return this.demoDatasets.query(id, request);
    return this.uploadedDatasets.query(id, request, ownerId);
  }

  async getFieldOptions(id: string, fieldKey: string, search: string | undefined, limit: number, ownerId?: string): Promise<DatasetFieldOptions | null> {
    if (id.startsWith("database-")) return this.databaseDatasets.getFieldOptions(id, fieldKey, search, limit, ownerId);
    if (isDemoDatasetId(id)) return this.demoDatasets.getFieldOptions(id, fieldKey, search, limit);
    return this.uploadedDatasets.getFieldOptions(id, fieldKey, search, limit, ownerId);
  }

  async getDraft(id: string, ownerId?: string): Promise<DatasetDraft | null> {
    return this.uploadedDatasets.getDraft(id, ownerId);
  }

  async updateDraft(id: string, ownerId: string, request: import("@drag-visual/contracts").DatasetDraftUpdateRequest): Promise<DatasetDraft | null> {
    return this.uploadedDatasets.updateDraft(id, ownerId, request);
  }

  async publishDraft(id: string, ownerId: string, request: DatasetProcessingPublishRequest): Promise<DatasetProcessingPublishResult | null> {
    return this.uploadedDatasets.publishDraft(id, ownerId, request);
  }

  async previewDraft(id: string, ownerId: string, request: DatasetDraftPreviewRequest): Promise<DatasetQueryResult | null> {
    return this.uploadedDatasets.previewDraft(id, ownerId, request);
  }

  async listProcessingTasks(ownerId: string): Promise<readonly DatasetProcessingTask[]> {
    return this.uploadedDatasets.listProcessingTasks(ownerId);
  }

  async listProcessingRecords(ownerId: string): Promise<readonly DatasetProcessingRecord[]> {
    return this.uploadedDatasets.listProcessingRecords(ownerId);
  }
}
