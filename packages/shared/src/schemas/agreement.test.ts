import { describe, expect, it } from 'vitest';
import { constructionTotal } from './agreement';

const agreement = (
  id: string,
  agreementNumber: number,
  amount: number,
  more: { contractId?: string; cancellation?: unknown } = {},
) => ({ id, contractId: 'c1', agreementNumber, amount, cancellation: null, ...more });

describe('constructionTotal', () => {
  it('adds the earlier valid agreements of the contract to this one (2026-11-29)', () => {
    const all = [
      agreement('a1', 1, 2228653.2),
      agreement('a2', 2, 121792.51),
      agreement('x', 2, 999, { cancellation: { reason: 'помилка' } }),
      agreement('y', 1, 500, { contractId: 'c2' }),
      agreement('a3', 3, 0.1),
    ];

    expect(constructionTotal(all[1]!, all)).toBe(2350445.71);
    expect(constructionTotal(all[4]!, all)).toBe(2350445.81);
    // As typed in the dialog: a new one, or the agreement changed with its new sum.
    expect(constructionTotal({ contractId: 'c1', agreementNumber: 2, amount: 100 }, all)).toBe(
      2228753.2,
    );
    expect(constructionTotal({ ...all[1]!, amount: 0.29 }, all)).toBe(2228653.49);
  });
});
