import type { ProcessingDto, VtvBoardDto, WorkloadDto } from '@tu-registry/shared';
import { http } from '@/shared/api/http';

export const processingApi = {
  get: (applicationId: string) =>
    http.get<ProcessingDto>(`/applications/${applicationId}/processing`).then((r) => r.data),
  /** The ВТВ's trackers (2026-12-19). */
  workload: () => http.get<WorkloadDto>('/applications/workload').then((r) => r.data),
  /** The head of the ВТВ's dashboard (2026-12-19). */
  vtvBoard: (year?: number) =>
    http.get<VtvBoardDto>('/applications/vtv-board', { params: { year } }).then((r) => r.data),
};
