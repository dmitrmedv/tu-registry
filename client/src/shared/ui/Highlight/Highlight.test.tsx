import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Highlight } from './Highlight';

const marks = (container: HTMLElement) =>
  [...container.querySelectorAll('mark')].map((mark) => mark.textContent);

describe('Highlight: the searched text marked (2026-12-12)', () => {
  it('marks every match, case ignored, the text kept as written', () => {
    const { container } = render(<Highlight text={'ТОВ "ДАЙБЕРГ", масив Дайберг'} query="дай" />);
    expect(container).toHaveTextContent('ТОВ "ДАЙБЕРГ", масив Дайберг');
    expect(marks(container)).toEqual(['ДАЙ', 'Дай']);
  });

  it('takes the query literally and ignores blanks around it', () => {
    const { container } = render(
      <Highlight text="ТОВ (Приклад) і ТОВ Приклад" query=" (Приклад) " />,
    );
    expect(marks(container)).toEqual(['(Приклад)']);
  });

  it('marks nothing without a query or a match', () => {
    expect(marks(render(<Highlight text="Одеса" query="" />).container)).toEqual([]);
    expect(marks(render(<Highlight text="Одеса" query="Київ" />).container)).toEqual([]);
  });
});
