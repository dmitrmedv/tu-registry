import { screen, within } from '@testing-library/react';
import type { DesignOrganizationDto } from '@tu-registry/shared';
import { http as mock, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { chooseSetting, renderApp } from '@/test/renderApp';
import { makeUser, server, signedInAs } from '@/test/server';

const admin = makeUser({ role: 'ADMIN', department: 'ODESA' });

const ROW: DesignOrganizationDto = {
  id: 'd1',
  name: 'ТОВ «Проєктбуд»',
  licenseValidUntil: '2030-12-31',
};

describe('DesignOrganizationsPage (2026-12-12)', () => {
  it('is reached from the settings menu; adds and renews organizations', async () => {
    const created: unknown[] = [];
    const updated: unknown[] = [];
    server.use(
      signedInAs(admin),
      mock.get('*/api/v1/design-organizations', () =>
        HttpResponse.json([
          { id: 'd2', name: 'ПП «Застара»', licenseValidUntil: '2020-01-31' },
          ROW,
        ]),
      ),
      mock.post('*/api/v1/design-organizations', async ({ request }) => {
        created.push(await request.json());
        return HttpResponse.json({ ...ROW, id: 'd3', name: 'ТОВ «Нова»' }, { status: 201 });
      }),
      mock.patch('*/api/v1/design-organizations/:id', async ({ request }) => {
        updated.push(await request.json());
        return HttpResponse.json({
          id: 'd2',
          name: 'ПП «Застара»',
          licenseValidUntil: '2031-01-31',
        });
      }),
    );
    const { user, router } = renderApp('/');
    await chooseSetting(user, 'Проєктні організації');
    expect(router.state.location.pathname).toBe('/design-organizations');

    const table = await screen.findByRole('table', { name: 'Проєктні організації' });
    const [expired, valid] = within(table).getAllByRole('row').slice(1) as [
      HTMLElement,
      HTMLElement,
    ];
    expect(expired).toHaveTextContent('31.01.2020');
    expect(expired).toHaveTextContent('Ліцензія закінчилась');
    expect(valid).toHaveTextContent('31.12.2030');
    expect(valid).not.toHaveTextContent('Ліцензія закінчилась');

    await user.click(screen.getByRole('button', { name: 'Додати проєктну організацію' }));
    const dialog = await screen.findByRole('dialog', { name: 'Нова проєктна організація' });
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await within(dialog).findByText('Вкажіть назву')).toBeVisible();
    expect(within(dialog).getByText('Вкажіть строк дії ліцензії')).toBeVisible();
    await user.type(within(dialog).getByLabelText(/Назва/), 'ТОВ «Нова»');
    await user.type(within(dialog).getByLabelText(/Строк дії ліцензії/), '2029-06-30');
    await user.click(within(dialog).getByRole('button', { name: 'Додати' }));
    expect(await screen.findByText('Проєктну організацію «ТОВ «Нова»» додано')).toBeVisible();
    expect(created).toEqual([{ name: 'ТОВ «Нова»', licenseValidUntil: '2029-06-30' }]);

    await user.click(screen.getByRole('button', { name: 'Редагувати: ПП «Застара»' }));
    const edit = await screen.findByRole('dialog', { name: 'Редагування: ПП «Застара»' });
    const date = within(edit).getByLabelText(/Строк дії ліцензії/);
    await user.clear(date);
    await user.type(date, '2031-01-31');
    await user.click(within(edit).getByRole('button', { name: 'Зберегти' }));
    expect(await screen.findByText('Проєктну організацію «ПП «Застара»» збережено')).toBeVisible();
    expect(updated).toEqual([{ name: 'ПП «Застара»', licenseValidUntil: '2031-01-31' }]);
  });
});
