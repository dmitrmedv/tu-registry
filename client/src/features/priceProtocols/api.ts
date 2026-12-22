import type { PriceProtocolDto, SavePriceProtocolInput } from '@tu-registry/shared';
import { http } from '@/shared/api/http';

export const priceProtocolsApi = {
  /** Every protocol, the latest approved first: the admin's. */
  list: () => http.get<PriceProtocolDto[]>('/price-protocols').then((r) => r.data),
  /** The protocol in force on a date, for the form of the conditions; null before the first. */
  inForce: (date: string) =>
    http
      .get<PriceProtocolDto | null>('/price-protocols/in-force', { params: { date } })
      .then((r) => r.data),
  create: (input: SavePriceProtocolInput) =>
    http.post<PriceProtocolDto>('/price-protocols', input).then((r) => r.data),
  update: (id: string, input: SavePriceProtocolInput) =>
    http.put<PriceProtocolDto>(`/price-protocols/${id}`, input).then((r) => r.data),
  remove: (id: string, version: number) =>
    http.delete(`/price-protocols/${id}`, { params: { version } }).then(() => undefined),
};
