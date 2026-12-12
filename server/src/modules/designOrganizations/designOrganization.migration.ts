import { INITIAL_LICENSE_VALID_UNTIL } from '@tu-registry/shared';
import { fromIsoDate } from '../../utils/kyivDate';
import { Project } from '../projects/project.model';
import { Subcontractor } from '../subcontractors/subcontractor.model';
import { DesignOrganization } from './designOrganization.model';

const BY_NAME = { locale: 'uk', strength: 2 } as const;

/**
 * The register of design organizations (2026-12-12) starts with the names typed in the projects
 * so far and those of every subcontractor (agreed with the user), licensed to 31.12.2030, once
 * case is ignored. Only into an empty register: an organization renamed or added later is not
 * put back. The projects with a name of the register are then linked to it, on every run.
 */
export async function moveDesignOrganizationsToRegister() {
  let added = 0;
  if (!(await DesignOrganization.exists({}))) {
    const names = [
      ...(await Project.distinct('designOrganization')),
      ...(await Subcontractor.distinct('name')),
    ]
      .filter((name): name is string => typeof name === 'string' && name.trim() !== '')
      .map((name) => name.trim());
    const seen = new Set<string>();
    const unique = names.filter((name) => {
      const key = name.toLocaleLowerCase('uk');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    await DesignOrganization.insertMany(
      unique.map((name) => ({
        name,
        licenseValidUntil: fromIsoDate(INITIAL_LICENSE_VALID_UNTIL),
      })),
    );
    added = unique.length;
  }
  let linked = 0;
  for (const row of await DesignOrganization.find().select('name').lean()) {
    // Only the link: the project's own name stays as typed, and its version is not bumped.
    const { modifiedCount } = await Project.updateMany(
      { designOrganizationId: null, designOrganization: row.name },
      { $set: { designOrganizationId: row._id } },
      { collation: BY_NAME },
    );
    linked += modifiedCount;
  }
  return { added, linked };
}
