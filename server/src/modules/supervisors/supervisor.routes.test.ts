import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../app';
import { type ApiSession, signedInWithAuth } from '../../test/applications';
import { useTestDb } from '../../test/db';
import { AuditLog } from '../audit/auditLog.model';
import { InstallationOrganization } from './installationOrganization.model';
import { Supervisor } from './supervisor.model';
import { ensureInitialSupervisors } from './supervisor.service';

const app = createApp();
const SUPERVISORS = '/api/v1/supervisors';
const ORGANIZATIONS = '/api/v1/installation-organizations';

describe('the installation organizations and their people (2026-12-02)', () => {
  useTestDb();

  let admin: ApiSession;
  let user: ApiSession;

  beforeEach(async () => {
    admin = await signedInWithAuth(app, { login: 'boss', role: 'ADMIN' });
    user = await signedInWithAuth(app, { login: 'plain' });
  });

  it('an organization: changed by an admin, both names unique', async () => {
    const created = await request(app)
      .post(ORGANIZATIONS)
      .set(admin.auth)
      .send({ name: 'Служба врізок та підключень', shortName: 'СВП' });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ shortName: 'СВП', isActive: true });

    const twice = await request(app)
      .post(ORGANIZATIONS)
      .set(admin.auth)
      .send({ name: 'Інша служба', shortName: 'свп' });
    expect(twice.status).toBe(409);
    expect(twice.body.error.details.fieldErrors).toEqual({
      shortName: ['Така скорочена назва вже є'],
    });

    const refused = await request(app)
      .post(ORGANIZATIONS)
      .set(user.auth)
      .send({ name: 'Монтажна дільниця', shortName: 'МД' });
    expect(refused.status).toBe(403);

    const off = await request(app)
      .patch(`${ORGANIZATIONS}/${created.body.id}`)
      .set(admin.auth)
      .send({ isActive: false });
    expect(off.body.isActive).toBe(false);
    expect(await AuditLog.exists({ action: 'INSTALLATION_ORGANIZATION_DEACTIVATED' })).toBeTruthy();
    expect((await request(app).get(ORGANIZATIONS).set(user.auth)).body).toHaveLength(1);
  });

  it('a person of an organization: unique within it', async () => {
    const svp = (
      await request(app)
        .post(ORGANIZATIONS)
        .set(admin.auth)
        .send({ name: 'Служба врізок та підключень', shortName: 'СВП' })
    ).body;
    const md = (
      await request(app)
        .post(ORGANIZATIONS)
        .set(admin.auth)
        .send({ name: 'Монтажна дільниця', shortName: 'МД' })
    ).body;
    const created = await request(app)
      .post(SUPERVISORS)
      .set(admin.auth)
      .send({ organizationId: svp.id, fullName: 'Людковський В.О.' });
    expect(created.status).toBe(201);
    const twice = await request(app)
      .post(SUPERVISORS)
      .set(admin.auth)
      .send({ organizationId: svp.id, fullName: 'людковський в.о.' });
    expect(twice.status).toBe(409);
    expect(twice.body.error.details.fieldErrors.fullName).toBeDefined();
    // The same name in another organization is another person.
    await request(app)
      .post(SUPERVISORS)
      .set(admin.auth)
      .send({ organizationId: md.id, fullName: 'Людковський В.О.' })
      .expect(201);

    const refused = await request(app)
      .post(SUPERVISORS)
      .set(user.auth)
      .send({ organizationId: svp.id, fullName: 'Тімофєєв С.О.' });
    expect(refused.status).toBe(403);

    const off = await request(app)
      .patch(`${SUPERVISORS}/${created.body.id}`)
      .set(admin.auth)
      .send({ isActive: false });
    expect(off.body).toMatchObject({ fullName: 'Людковський В.О.', isActive: false });
    expect(await AuditLog.exists({ action: 'SUPERVISOR_DEACTIVATED' })).toBeTruthy();

    const seen = await request(app).get(SUPERVISORS).set(user.auth);
    expect(seen.body).toContainEqual({
      id: created.body.id,
      organizationId: svp.id,
      fullName: 'Людковський В.О.',
      isActive: false,
    });
  });

  it('starts with МД and СВП and their people, once; earlier people get theirs', async () => {
    // A person put in before the organizations were (the first version, same day).
    await Supervisor.collection.insertOne({ fullName: 'Людковський В.О.', isActive: true });
    expect(await ensureInitialSupervisors()).toEqual({ organizations: 2, people: 0, linked: 1 });
    expect(await ensureInitialSupervisors()).toEqual({ organizations: 0, people: 0, linked: 0 });
    const svp = await InstallationOrganization.findOne({ shortName: 'СВП' }).lean();
    expect(String((await Supervisor.findOne().lean())?.organizationId)).toBe(String(svp?._id));

    await Supervisor.deleteMany({});
    expect(await ensureInitialSupervisors()).toEqual({ organizations: 0, people: 2, linked: 0 });
    const people = (await request(app).get(SUPERVISORS).set(admin.auth)).body as {
      fullName: string;
      organizationId: string;
    }[];
    expect(people.find((row) => row.fullName === 'Людковський В.О.')?.organizationId).toBe(
      String(svp?._id),
    );
  });
});
