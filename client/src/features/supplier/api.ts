import type { SupplierDto, UpdateSupplierInput } from '@tu-registry/shared';
import { http } from '@/shared/api/http';

export const supplierApi = {
  get: () => http.get<SupplierDto>('/supplier').then((r) => r.data),
  update: (input: UpdateSupplierInput) =>
    http.put<SupplierDto>('/supplier', input).then((r) => r.data),
};
