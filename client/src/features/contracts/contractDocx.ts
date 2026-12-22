import {
  type ApplicationDto,
  type ContractDto,
  formatPhone,
  OBJECT_CATEGORY_LABELS,
  RESPONSIBLE_PARTY_LABELS,
  type TechnicalConditionsDto,
} from '@tu-registry/shared';
import {
  dateText,
  fillTemplateXml,
  linesOf,
  longDate,
  templateDocx,
} from '@/shared/lib/docxTemplate';
import { formatGasFlow } from '@/shared/lib/format';
import templateUrl from './templates/contract-non-standard.docx?url';

/**
 * The non-standard connection's contract as a Word document (agreed 2026-12-16): the user's
 * template «Договір не стандарт» itself, with `{{key}}` where the contract's data go. The
 * operator's requisites and the contract's terms are the template's text: to change them,
 * change the template in Word (type each `{{key}}` in one go, so that Word keeps it whole).
 * What is missing stays a blank to fill in by hand; so do the shared-participation sum and the
 * payment schedule (section IV), as in the template.
 */

const BLANK_LINE = '____________________';

export type ContractDocument = {
  contract: ContractDto;
  /** The phone and the object's kind. */
  app: Pick<ApplicationDto, 'phone' | 'objectCategory' | 'objectCategoryOther'>;
  /** The TU the contract was made after: their number, date and capacity. */
  tu: Pick<TechnicalConditionsDto, 'tuNumber' | 'preparedDate' | 'gasFlow' | 'objectName'> | null;
};

const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase('uk') + text.slice(1);

/** «житловий будинок»: the application's category, the user's own words for «Інше». */
const objectKind = (app: ContractDocument['app']) =>
  app.objectCategory === 'OTHER'
    ? app.objectCategoryOther || BLANK_LINE
    : lowerFirst(OBJECT_CATEGORY_LABELS[app.objectCategory]);

/** A place ends its sentence with a full stop. */
const sentence = (text: string | null) => {
  if (!text) return `${BLANK_LINE}.`;
  return /[.!?]$/.test(text) ? text : `${text}.`;
};
/** As it continues «… – »: without the full stop the template has after it. */
const phrase = (text: string | null) => (text ? text.replace(/\.$/, '') : BLANK_LINE);

/**
 * «Т.В. Козлова» from «Козлова Тетяна Володимирівна»; a name of another shape (a company) is
 * left as a blank to sign by.
 */
export function signatureName(fullName: string) {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length !== 3 || parts.some((part) => !/^[\p{Lu}][\p{L}'ʼ’-]+$/u.test(part))) {
    return BLANK_LINE;
  }
  const [surname, name, patronymic] = parts as [string, string, string];
  return `${name[0]}.${patronymic[0]}. ${surname}`;
}

function values({ contract, app, tu }: ContractDocument): Record<string, string> {
  const signer = contract.signer;
  const party = (value: ContractDto['projectDeveloper']) =>
    value ? RESPONSIBLE_PARTY_LABELS[value] : BLANK_LINE;
  return {
    number: contract.contractNumber,
    city: signer?.city ?? BLANK_LINE,
    date: longDate(contract.contractDate),
    signerPerson: signer?.person ?? BLANK_LINE,
    signerBasis: signer?.basis ?? BLANK_LINE,
    signerName: signer?.name ?? BLANK_LINE,
    customer: contract.customer,
    customerPerson: contract.customerPerson ?? BLANK_LINE,
    customerBasis: contract.customerBasis ?? BLANK_LINE,
    customerSignature: signatureName(contract.customer),
    tuNumber: tu?.tuNumber ?? BLANK_LINE,
    tuDate: tu?.preparedDate ? dateText(tu.preparedDate) : BLANK_LINE,
    gasFlow: tu?.gasFlow ? formatGasFlow(tu.gasFlow, false) : BLANK_LINE,
    // The TU's name of the object (2026-12-16); older TU have none: the application's category.
    objectKind: tu?.objectName ? lowerFirst(tu.objectName) : objectKind(app),
    address: contract.address,
    capacityLocation: sentence(contract.capacityLocation),
    connectionLocation: sentence(contract.connectionLocation),
    meteringLocation: phrase(contract.meteringLocation),
    projectDeveloper: party(contract.projectDeveloper),
    meterInstaller: party(contract.meterInstaller),
    phone: app.phone ? formatPhone(app.phone) : BLANK_LINE,
  };
}

/** The template's `word/document.xml` with the contract's data. */
export function fillContractXml(xml: string, doc: ContractDocument) {
  const position = linesOf(doc.contract.signer?.position ?? null);
  return fillTemplateXml(xml, values(doc), {
    signerPosition: position.length > 0 ? position : [BLANK_LINE],
  });
}

export const contractDocx = (doc: ContractDocument) =>
  templateDocx(templateUrl, (xml) => fillContractXml(xml, doc));

/** «Договір № 6668.docx». */
export const contractFileName = (contract: Pick<ContractDto, 'contractNumber'>) =>
  `Договір № ${contract.contractNumber.replace(/[\\/:*?"<>|]/g, '-')}.docx`;
