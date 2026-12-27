import type {
  ApplicationChangeDto,
  ApplicationDto,
  ContractDto,
  ProcessingDto,
  ResponseDto,
  TechnicalConditionsDto,
} from '@tu-registry/shared';

/** A realistic application as the API returns it; override what a test cares about. */
export function makeApplication(overrides: Partial<ApplicationDto> = {}): ApplicationDto {
  return {
    id: 'app00000000000000000001',
    regNumber: '14т/26-8',
    regYear: 2026,
    regSeq: 14,
    regDate: '2026-03-12',
    department: 'ODESA',
    customer: 'ТОВ «Приклад»',
    customerRepresentative: 'Петренко Іван',
    phone: '+380671234567',
    email: 'office@example.ua',
    extraPhones: [],
    extraEmails: [],
    settlement: 'м. Київ',
    objectAddress: 'вул. Прикладна, 1',
    areaType: 'URBAN',
    submissionMethod: 'IN_PERSON',
    gasificationType: 'NEW',
    objectType: 'DOMESTIC',
    objectCategory: 'RESIDENTIAL_HOUSE',
    objectCategoryOther: null,
    accountNumber: null,
    inventoryNumber: null,
    comment: null,
    projectDeveloper: 'CUSTOMER',
    connectionContractor: 'GRM_OPERATOR',
    meterInstaller: 'GRM_OPERATOR',
    equipmentSupplier: 'CUSTOMER',
    registrationMode: 'AUTO',
    status: 'ACTIVE',
    createdBy: { id: 'owner000000000000000001', fullName: 'Олена Коваль' },
    annulment: null,
    scan: null,
    stage: 'REGISTERED',
    deadlinesTracked: true,
    assignment: null,
    createdAt: '2026-03-12T09:00:00.000Z',
    updatedAt: '2026-03-12T09:00:00.000Z',
    version: 3,
    ...overrides,
  };
}

/** A small but real-looking PDF file, as the browser hands it over. */
/** A Word document (2026-12-19): a ZIP archive, as the server checks. */
export function makeDocx(name = 'ТУ.docx') {
  return new File(['PK\u0003\u0004'], name, {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
}

export function makePdf(name = 'Скан заяви.pdf', size?: number) {
  const file = new File(['%PDF-1.4\n%%EOF\n'], name, { type: 'application/pdf' });
  // jsdom keeps the content in memory: fake the size instead of allocating 50 MB.
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  return file;
}

export function makeChange(overrides: Partial<ApplicationChangeDto> = {}): ApplicationChangeDto {
  return {
    id: 'chg1',
    action: 'CREATED',
    document: null,
    changedAt: '2026-03-12T09:00:00.000Z',
    changedBy: { id: 'owner000000000000000001', fullName: 'Олена Коваль' },
    changes: [],
    ...overrides,
  };
}

export function makeResponse(overrides: Partial<ResponseDto> = {}): ResponseDto {
  return {
    id: 'resp0000000000000000001',
    applicationId: 'app00000000000000000001',
    outgoingNumber: '125',
    responseDate: '2026-03-16',
    engineer: { id: 'e00000000000000000000001', fullName: 'Бойко Андрій' },
    description: 'Уточнити площу',
    document: null,
    clarification: null,
    cancelledClarifications: [],
    emailSentAt: null,
    emailSentTo: null,
    handedOverAt: null,
    workingDays: 2,
    overdueReason: null,
    scan: null,
    previousScans: [],
    cancellation: null,
    createdBy: { id: 'owner000000000000000001', fullName: 'Олена Коваль' },
    createdAt: '2026-03-16T09:00:00.000Z',
    version: 1,
    ...overrides,
  };
}

export function makeTechnicalConditions(
  overrides: Partial<TechnicalConditionsDto> = {},
): TechnicalConditionsDto {
  return {
    id: 'tu000000000000000000001',
    applicationId: 'app00000000000000000001',
    tuNumber: '32',
    preparedDate: '2026-03-20',
    engineer: { id: 'e00000000000000000000001', fullName: 'Бойко Андрій' },
    gasFlow: 2.5,
    connectionType: 'NON_STANDARD',
    gasPressure: 'LOW',
    connectionPoint: 'UNDERGROUND',
    customer: 'ТОВ «Приклад»',
    address: 'м. Київ, вул. Прикладна, 1',
    objectName: 'Житловий будинок',
    functionalPurpose: 'Опалення, гаряче водопостачання, приготування їжі',
    capacityLocation: 'Газопровід низького тиску по вул. Прикладній',
    objectConnectionPoint: 'Вузол обліку на фасаді будинку',
    meteringPoint: 'Лічильник на фасаді будинку',
    projectDeveloper: 'CUSTOMER',
    meterInstaller: 'GRM_OPERATOR',
    comment: null,
    price: null,
    workingDays: 6,
    overdueReason: null,
    scan: null,
    document: {
      name: 'ТУ 0032.docx',
      size: 4096,
      uploadedAt: '2026-03-20T09:05:00.000Z',
      uploadedBy: { id: 'owner000000000000000001', fullName: 'Олена Коваль' },
    },
    previousScans: [],
    cancellation: null,
    payment: null,
    createdBy: { id: 'owner000000000000000001', fullName: 'Олена Коваль' },
    createdAt: '2026-03-20T09:00:00.000Z',
    version: 1,
    ...overrides,
  };
}

/** A freshly registered application's processing: nothing yet, both terms running. */
export function makeProcessing(overrides: Partial<ProcessingDto> = {}): ProcessingDto {
  return {
    stage: 'REGISTERED',
    status: 'UNASSIGNED',
    deadlines: {
      tracked: true,
      response: {
        norm: 5,
        used: 0,
        remaining: 5,
        dueDate: '2026-03-19',
        overdueBy: 0,
        done: false,
        paused: false,
      },
      tu: {
        norm: 10,
        used: 0,
        remaining: 10,
        dueDate: '2026-03-26',
        overdueBy: 0,
        done: false,
        paused: false,
      },
    },
    handover: null,
    events: [
      {
        type: 'REGISTERED',
        date: '2026-03-12',
        number: '14т/26-8',
        person: 'Олена Коваль',
        documentId: null,
        scanName: null,
        workingDays: 0,
        norm: null,
        overdueBy: 0,
        sinceDocumentsReceived: null,
        cancelled: false,
        month: null,
        overdueReason: null,
      },
    ],
    ...overrides,
  };
}

export function makeContract(overrides: Partial<ContractDto> = {}): ContractDto {
  return {
    id: 'ct000000000000000000001',
    applicationId: 'app00000000000000000001',
    technicalConditionsId: 'tu000000000000000000001',
    connectionType: 'NON_STANDARD',
    contractNumber: '125-8',
    contractDate: '2026-03-20',
    department: 'ODESA',
    customer: 'Франко Іван Якович',
    address: 'м. Одеса, вул. Лесі Українки, 34',
    signedDate: null,
    representative: null,
    comment: null,
    customerPerson: null,
    customerBasis: null,
    capacityLocation: null,
    connectionLocation: null,
    meteringLocation: null,
    projectDeveloper: null,
    meterInstaller: null,
    signer: null,
    document: null,
    scan: null,
    cancellation: null,
    createdBy: { id: 'owner000000000000000001', fullName: 'Олена Коваль' },
    createdAt: '2026-03-21T09:00:00.000Z',
    version: 1,
    ...overrides,
  };
}
