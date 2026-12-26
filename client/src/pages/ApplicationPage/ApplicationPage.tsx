import { canRegisterApplications, fullAddress, type TimelineEventDto } from '@tu-registry/shared';
import { useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  AnnulDialog,
  canAddResponse,
  ApplicationDetails,
  canAnnul,
  canAssign,
  canDelete,
  canEdit,
  canManageDocuments,
  canRestore,
  DeleteDialog,
  HistoryDialog,
  openScan,
  useApplication,
  useRestoreApplication,
} from '@/features/applications';
import { useCurrentUser } from '@/features/auth';
import {
  addDialogOf,
  addPathOf,
  CARD_MODULES,
  type CardModuleId,
  ChooseModuleDialog,
  useCardModules,
  useModulePresence,
} from '@/features/cardModules';
import { useContracts } from '@/features/contracts';
import { ScanButton, TabToolsContext } from '@/features/documents';
import { ApplicationStatus, ProcessingSection } from '@/features/processing';
import { tuTitle, useTechnicalConditions } from '@/features/technicalConditions';
import { toApiError } from '@/shared/api/apiError';
import { useHeightVariable } from '@/shared/hooks/useHeightVariable';
import { CONNECTION_TYPE_TITLES } from '@/shared/lib/labels';
import {
  Badge,
  Button,
  CardFooter,
  ConfirmDialog,
  Icon,
  IconButton,
  IconLink,
  LoadFailed,
  Spinner,
  Tabs,
  ShortText,
} from '@/shared/ui';
import pageStyles from '../page.module.scss';
import { notifyError, notifySuccess } from '@/shared/lib/notify';
import styles from './ApplicationPage.module.scss';

/** Navigation state: where "back to registry" returns, and a one-off message. */
export type ApplicationPageState = { registrySearch?: string; registryPath?: string } | null;

type TabId = 'application' | CardModuleId;

/** The tab of a timeline event: the module it belongs to, or the application itself. */
const tabOfEvent = (event: TimelineEventDto): TabId =>
  CARD_MODULES.find((module) => (module.eventTypes as string[]).includes(event.type))?.id ??
  'application';

export function ApplicationPage() {
  const { id = '' } = useParams();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as ApplicationPageState;
  const [searchParams, setSearchParams] = useSearchParams();
  const application = useApplication(id);
  const restore = useRestoreApplication(id);
  const presence = useModulePresence(id);
  const modules = useCardModules(id);
  // The valid TU: its number, date and connection name the case in the header.
  const validTu = useTechnicalConditions(id).data?.find((tu) => !tu.cancellation);
  const connection = validTu?.connectionType;
  // Above them, the latest contract in force (2026-11-26): «Договір № 5994».
  const contract = useContracts(id)
    .data?.filter((item) => !item.cancellation)
    .sort((a, b) => a.contractDate.localeCompare(b.contractDate))
    .at(-1);
  const headerRef = useHeightVariable<HTMLElement>('--card-header-height');
  const [dialog, setDialog] = useState<
    'annul' | 'restore' | 'delete' | 'history' | 'module' | null
  >(null);
  const [adding, setAdding] = useState<CardModuleId | null>(null);
  // The strip under the tabs, where a tab puts its paging and ＋ (2026-12-11).
  const [tabTools, setTabTools] = useState<HTMLDivElement | null>(null);

  // «/registry» for the head of the ВТВ, whose «/» is the dashboard (2026-12-19).
  const registry = { pathname: state?.registryPath ?? '/', search: state?.registrySearch ?? '' };

  if (application.isPending) return <Spinner label="Завантаження заяви…" />;
  if (application.isError) {
    const error = toApiError(application.error);
    return (
      <section className={pageStyles.narrow}>
        <h1>{error.status === 404 ? 'Заяву не знайдено' : 'Не вдалося завантажити заяву'}</h1>
        {error.status !== 404 && (
          <LoadFailed error={application.error} onRetry={() => application.refetch()} />
        )}
      </section>
    );
  }

  const app = application.data;
  const present = modules.filter((module) => presence[module.id]);
  const tabs = [
    { id: 'application' as TabId, label: 'Заява' },
    ...present.map((module) => ({ id: module.id as TabId, label: module.tabLabel })),
  ];
  // The tab lives in the address, so a reload or a shared link opens the same one.
  const requested = searchParams.get('tab');
  const selected = tabs.find((tab) => tab.id === requested)?.id ?? 'application';
  const selectTab = (tab: TabId) =>
    setSearchParams(
      (params) => {
        if (tab === 'application') params.delete('tab');
        else params.set('tab', tab);
        return params;
      },
      { replace: true, state },
    );
  const AddDialog = adding ? addDialogOf(adding) : undefined;
  const SelectedTab = CARD_MODULES.find((module) => module.id === selected)?.Tab;

  const closeDialog = () => setDialog(null);
  const viewScan = async () => {
    try {
      await openScan(app.id, app.scan!.name);
    } catch (e) {
      notifyError(`Не вдалося відкрити скан: ${toApiError(e).message}`);
    }
  };
  const confirmRestore = async () => {
    try {
      await restore.mutateAsync(app.version);
      closeDialog();
    } catch (e) {
      notifyError(toApiError(e).message);
    }
  };

  return (
    <section className={pageStyles.wide}>
      {/* The title stays in view while the card scrolls: which application this is. As in the
          mock-up (2026-12-09): one sheet, its columns parted by lines. */}
      <header ref={headerRef} className={styles.header}>
        <div className={styles.column}>
          <div className={styles.title}>
            <h1>Заява {app.regNumber}</h1>
            {/* The state itself is on the right of the title (2026-12-26). */}
            {app.status === 'ANNULLED' && <Badge tone="danger">Анульовано</Badge>}
          </div>
          {/* A long address (2026-12-05): shortened with «…», all of it on hover. */}
          <p>
            <ShortText text={fullAddress(app.settlement, app.objectAddress)} />
          </p>
          <p>{app.customer}</p>
        </div>
        {(contract || validTu) && (
          <div className={styles.column}>
            {/* The valid TU as the title, its connection and the latest contract in force
                under it (2026-12-10). */}
            {validTu && <p className={styles.columnTitle}>ТУ {tuTitle(validTu)}</p>}
            {connection && <p>{CONNECTION_TYPE_TITLES[connection]}</p>}
            {contract && (
              <p className={validTu ? undefined : styles.columnTitle}>
                Договір № {contract.contractNumber}
              </p>
            )}
          </div>
        )}
        {/* The object's inventory number, when given (mock-up of 2026-12-10). */}
        {app.inventoryNumber && (
          <div className={styles.column}>
            <p className={styles.columnTitle}>інв. №{app.inventoryNumber}</p>
          </div>
        )}
        {/* The state and the TU's term, on the right of the title (2026-12-26). */}
        <div className={styles.notice}>
          <ApplicationStatus app={app} />
        </div>
      </header>

      <div className={styles.layout}>
        <aside className={styles.side}>
          <ProcessingSection
            app={app}
            onSelectEvent={(event) => selectTab(tabOfEvent(event))}
            toolbar={
              <Button size="sm" onClick={() => setDialog('history')}>
                <Icon name="history" /> Історія змін
              </Button>
            }
          />
        </aside>
        <TabToolsContext.Provider value={tabTools}>
          <Tabs
            label="Модулі заяви"
            tabs={tabs}
            selected={selected}
            onSelect={selectTab}
            panelClassName={styles.tabPanel}
            listClassName={styles.tabList}
            toolbar={<div ref={setTabTools} className={styles.tabTools} />}
            after={
              // «Додати модуль» after the modules' tabs: a tab with a folder and a plus (2026-12-09).
              canManageDocuments(app, user) && (
                <button
                  type="button"
                  aria-label="Додати модуль"
                  className={styles.addModule}
                  onClick={() => setDialog('module')}
                >
                  <svg viewBox="17 11 28 24" aria-hidden="true" focusable="false">
                    <path d="M27.4 12.71c.32 0 .62.12.85.34l2.05 1.95H40.6c1.32 0 2.4 1.03 2.4 2.29V31c0 1.26-1.08 2.29-2.4 2.29H21.4c-1.32 0-2.4-1.03-2.4-2.29V15c0-1.26 1.08-2.29 2.4-2.29h6ZM21.4 17.29V31h19.2l-.01-13.71H21.4Zm10.8 2.28V23h3.6v2.29h-3.6v3.42h-2.4v-3.42h-3.6V23h3.6v-3.43h2.4Z" />
                  </svg>
                </button>
              )
            }
          >
            {SelectedTab ? (
              <SelectedTab key={selected} app={app} />
            ) : (
              <>
                <ApplicationDetails
                  app={app}
                  assignable={canAssign(app, user)}
                  showEnteredAt={canRegisterApplications(user.role)}
                />
                <CardFooter
                  start={app.scan && <ScanButton title={app.scan.name} onClick={viewScan} />}
                  actions={
                    (canEdit(app, user) ||
                      canAnnul(app, user) ||
                      canRestore(app, user) ||
                      canDelete(app, user)) && (
                      <>
                        {canEdit(app, user) && (
                          <IconLink
                            icon="pencil"
                            label="Редагувати"
                            to={`/applications/${app.id}/edit`}
                            state={state}
                          />
                        )}
                        {canAnnul(app, user) && (
                          <IconButton
                            icon="ban"
                            label="Анулювати"
                            tone="danger"
                            onClick={() => setDialog('annul')}
                          />
                        )}
                        {canRestore(app, user) && (
                          <IconButton
                            icon="restore"
                            label="Відновити"
                            onClick={() => setDialog('restore')}
                          />
                        )}
                        {canDelete(app, user) && (
                          <IconButton
                            icon="trash"
                            label="Видалити"
                            tone="danger"
                            onClick={() => setDialog('delete')}
                          />
                        )}
                      </>
                    )
                  }
                />
              </>
            )}
          </Tabs>
        </TabToolsContext.Provider>
      </div>

      {adding && AddDialog && (
        <AddDialog
          app={app}
          onClose={() => setAdding(null)}
          onAdded={(message) => {
            setAdding(null);
            notifySuccess(message);
            selectTab(adding);
          }}
        />
      )}
      {dialog === 'module' && (
        <ChooseModuleDialog
          modules={modules.filter(
            // A registrar gives no response (2026-12-26): not offered.
            (module) => module.id !== 'response' || canAddResponse(app, user),
          )}
          added={(module) => presence[module] !== false}
          onClose={closeDialog}
          onChoose={(module) => {
            closeDialog();
            const path = addPathOf(module, app.id);
            if (path) navigate(path);
            else setAdding(module);
          }}
        />
      )}
      {dialog === 'history' && <HistoryDialog applicationId={app.id} onClose={closeDialog} />}
      {dialog === 'annul' && <AnnulDialog app={app} onClose={closeDialog} />}
      {dialog === 'delete' && (
        <DeleteDialog
          app={app}
          onClose={closeDialog}
          onDeleted={() => {
            notifySuccess(`Заяву ${app.regNumber} видалено`);
            navigate(registry);
          }}
        />
      )}
      {dialog === 'restore' && (
        <ConfirmDialog
          open
          title={`Відновити заяву ${app.regNumber}?`}
          confirmLabel="Відновити"
          loading={restore.isPending}
          onCancel={closeDialog}
          onConfirm={confirmRestore}
        >
          <p>Заява знову стане активною, і її можна буде редагувати.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
