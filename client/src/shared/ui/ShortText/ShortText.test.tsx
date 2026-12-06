import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ShortText } from './ShortText';
import { shortenText } from './shortenText';

const LONG =
  'Одеська обл., Одеський р-н., Таїровська тг, масив №9, земельні ділянки: ' +
  Array.from({ length: 40 }, (_, i) => `5123755800:01:002:${5001 + i}`).join(', ');

describe('a long address shortened (2026-12-05)', () => {
  it('cuts at the last comma that fits, with «…»', () => {
    expect(shortenText(LONG)).toBe(
      'Одеська обл., Одеський р-н., Таїровська тг, масив №9, земельні ділянки: 5123755800:01:002:5001, 5123755800:01:002:5002…',
    );
    expect(shortenText('вул. Прикладна, 1')).toBe('вул. Прикладна, 1');
  });

  it('shows the short one, all of it on hover and to screen readers', () => {
    render(<ShortText text={LONG} />);
    const hint = screen.getByTitle(LONG);
    expect(hint).toHaveTextContent(/5123755800:01:002:5002…/);
    expect(hint).toHaveTextContent(/5123755800:01:002:5040/);
  });
});
