import { type ComponentType, lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router';
import {
  CHANGE_PASSWORD_PATH,
  ProtectedRoute,
  RequireRole,
  RequireSignerRights,
} from '@/features/auth';
import { ChangePasswordPage } from '@/pages/ChangePasswordPage';
import { LoginPage } from '@/pages/LoginPage';
import { NewApplicationPage } from '@/pages/NewApplicationPage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { RegistryPage } from '@/pages/RegistryPage';
import { RouteErrorPage } from '@/pages/RouteErrorPage';
import { FullPageSpinner } from '@/shared/ui';
import { AppLayout } from './AppLayout';
import { HomePage } from './HomePage';

/** Pages opened less often are loaded on demand, keeping the initial bundle small. */
function lazyPage(load: () => Promise<{ default: ComponentType }>) {
  const Page = lazy(load);
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <Page />
    </Suspense>
  );
}

const applicationPage = lazyPage(() =>
  import('@/pages/ApplicationPage').then((m) => ({ default: m.ApplicationPage })),
);
const editApplicationPage = lazyPage(() =>
  import('@/pages/EditApplicationPage').then((m) => ({ default: m.EditApplicationPage })),
);
const editTechnicalConditionsPage = lazyPage(() =>
  import('@/pages/EditTechnicalConditionsPage').then((m) => ({
    default: m.EditTechnicalConditionsPage,
  })),
);
const tuDocumentPage = lazyPage(() =>
  import('@/pages/TuDocumentPage').then((m) => ({ default: m.TuDocumentPage })),
);
const newTechnicalConditionsPage = lazyPage(() =>
  import('@/pages/EditTechnicalConditionsPage').then((m) => ({
    default: m.NewTechnicalConditionsPage,
  })),
);
const newContractPage = lazyPage(() =>
  import('@/pages/ContractPage').then((m) => ({ default: m.NewContractPage })),
);
const editContractPage = lazyPage(() =>
  import('@/pages/ContractPage').then((m) => ({ default: m.EditContractPage })),
);
const tuInvoicePage = lazyPage(() =>
  import('@/pages/TuInvoicePage').then((m) => ({ default: m.TuInvoicePage })),
);
const usersPage = lazyPage(() =>
  import('@/pages/UsersPage').then((m) => ({ default: m.UsersPage })),
);
const departmentsPage = lazyPage(() =>
  import('@/pages/DepartmentsPage').then((m) => ({ default: m.DepartmentsPage })),
);
const engineersPage = lazyPage(() =>
  import('@/pages/EngineersPage').then((m) => ({ default: m.EngineersPage })),
);
const supervisorsPage = lazyPage(() =>
  import('@/pages/SupervisorsPage').then((m) => ({ default: m.SupervisorsPage })),
);
const subcontractorsPage = lazyPage(() =>
  import('@/pages/SubcontractorsPage').then((m) => ({ default: m.SubcontractorsPage })),
);
const designOrganizationsPage = lazyPage(() =>
  import('@/pages/DesignOrganizationsPage').then((m) => ({ default: m.DesignOrganizationsPage })),
);
const signersPage = lazyPage(() =>
  import('@/pages/SignersPage').then((m) => ({ default: m.SignersPage })),
);
const calendarPage = lazyPage(() =>
  import('@/pages/CalendarPage').then((m) => ({ default: m.CalendarPage })),
);
const priceProtocolsPage = lazyPage(() =>
  import('@/pages/PriceProtocolsPage').then((m) => ({ default: m.PriceProtocolsPage })),
);
const supplierPage = lazyPage(() =>
  import('@/pages/SupplierPage').then((m) => ({ default: m.SupplierPage })),
);
const workloadPage = lazyPage(() =>
  import('@/pages/WorkloadPage').then((m) => ({ default: m.WorkloadPage })),
);
const vtvDashboardPage = lazyPage(() =>
  import('@/pages/VtvDashboardPage').then((m) => ({ default: m.VtvDashboardPage })),
);
const auditPage = lazyPage(() =>
  import('@/pages/AuditPage').then((m) => ({ default: m.AuditPage })),
);

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage />, errorElement: <RouteErrorPage /> },
  {
    element: <ProtectedRoute />,
    errorElement: <RouteErrorPage />,
    children: [
      // The conditions' Word document in a tab of its own, without the app's frame (2026-12-21).
      { path: '/applications/:id/technical-conditions/:tid/document', element: tuDocumentPage },
      {
        element: <AppLayout />,
        children: [
          // The head of the ВТВ starts at the dashboard, the registry under «Реєстр» (2026-12-19).
          { index: true, element: <HomePage dashboard={vtvDashboardPage} /> },
          { path: '/registry', element: <RegistryPage /> },
          { path: '/applications/:id', element: applicationPage },
          { path: '/applications/:id/edit', element: editApplicationPage },
          {
            path: '/applications/:id/technical-conditions/new',
            element: newTechnicalConditionsPage,
          },
          {
            path: '/applications/:id/technical-conditions/:tid/edit',
            element: editTechnicalConditionsPage,
          },
          // The invoice for the conditions (Figma 301:839, 2026-12-23).
          { path: '/applications/:id/technical-conditions/:tid/invoice', element: tuInvoicePage },
          { path: '/applications/:id/contracts/new', element: newContractPage },
          { path: '/applications/:id/contracts/:cid/edit', element: editContractPage },
          { path: CHANGE_PASSWORD_PATH, element: <ChangePasswordPage /> },
          // The ВТВ's trackers (2026-12-19): the server scopes them to the user.
          {
            element: <RequireSignerRights />,
            children: [{ path: '/signers', element: signersPage }],
          },
          {
            // «Трекери»: admins only (2026-12-19).
            element: <RequireRole role="ADMIN" />,
            children: [{ path: '/workload', element: workloadPage }],
          },
          {
            // New applications: registrars and admins only (2026-12-19).
            element: <RequireRole role={['USER', 'ADMIN']} />,
            children: [{ path: '/applications/new', element: <NewApplicationPage /> }],
          },
          {
            // The engineers' directory: the admin and the head of the ВТВ (2026-12-19).
            element: <RequireRole role={['ADMIN', 'VTV_HEAD']} />,
            children: [{ path: '/engineers', element: engineersPage }],
          },
          {
            element: <RequireRole role="ADMIN" />,
            children: [
              { path: '/users', element: usersPage },
              { path: '/audit', element: auditPage },
              { path: '/departments', element: departmentsPage },
              { path: '/subcontractors', element: subcontractorsPage },
              { path: '/design-organizations', element: designOrganizationsPage },
              { path: '/supervisors', element: supervisorsPage },
              { path: '/calendar', element: calendarPage },
              { path: '/supplier', element: supplierPage },
              { path: '/price-protocols', element: priceProtocolsPage },
            ],
          },
        ],
      },
    ],
  },
  { path: '*', element: <NotFoundPage /> },
];
