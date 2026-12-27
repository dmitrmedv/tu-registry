import { describe, expect, it } from 'vitest';
import {
  cancelDocumentSchema,
  clarificationSchema,
  createResponseSchema,
  documentScanQuerySchema,
  responseFormSchema,
  updateResponseSchema,
} from './response';

const ENGINEER = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const VALID = {
  outgoingNumber: '125',
  responseDate: '2026-11-06',
  engineer: ENGINEER,
  description: 'Уточнити площу',
};

describe('response schemas', () => {
  it('takes a trimmed number, a date and an engineer', () => {
    expect(
      createResponseSchema.parse({
        outgoingNumber: ' 125 ',
        responseDate: '2026-11-06',
        engineer: ENGINEER,
        description: 'Уточнити площу',
      }),
    ).toEqual({ ...VALID, outgoingNumber: '125' });
  });

  it.each([
    { outgoingNumber: '' },
    { outgoingNumber: '0' },
    { outgoingNumber: '125/01-15' },
    { outgoingNumber: '1'.repeat(10) },
    { responseDate: '06.11.2026' },
    { engineer: 'Бойко' },
    { scan: 'x' },
    { description: undefined },
    { description: '  ' },
    { description: 'о'.repeat(5001) },
  ])('rejects %j', (input) => {
    expect(createResponseSchema.safeParse({ ...VALID, ...input }).success).toBe(false);
  });

  it('leaves the number of a new one to the server, an older one as it is (2026-12-26)', () => {
    const { outgoingNumber: _number, engineer: _engineer, ...fields } = VALID;
    const valid = (outgoingNumber: string, saved?: string) =>
      responseFormSchema(saved).safeParse({ ...fields, outgoingNumber }).success;
    expect(createResponseSchema.parse({ ...VALID, outgoingNumber: undefined }).outgoingNumber).toBe(
      undefined,
    );
    expect([valid(''), valid('7'), valid('125/01-15')]).toEqual([true, true, false]);
    expect([valid('', '7'), valid('125/01-15', '125/01-15')]).toEqual([false, true]);
  });

  it('edits any field with the version seen; the clarification may be cleared', () => {
    expect(updateResponseSchema.parse({ version: 2, clarification: null })).toEqual({
      version: 2,
      clarification: null,
    });
    expect(updateResponseSchema.safeParse({ version: 2 }).success).toBe(false);
    // The remarks may not be emptied (2026-12-26).
    for (const input of [{ description: null }, { description: ' ' }]) {
      expect(updateResponseSchema.safeParse({ version: 2, ...input }).success).toBe(false);
    }
    expect(updateResponseSchema.safeParse({ outgoingNumber: '1' }).success).toBe(false);
  });

  it('takes a letter with its number, a talk with what was said (2026-12-27)', () => {
    const valid = (input: Record<string, unknown>) =>
      clarificationSchema.safeParse({ date: '2026-12-27', ...input }).success;
    expect(valid({ method: 'LETTER', incomingNumber: '123' })).toBe(true);
    expect(valid({ method: 'LETTER', incomingNumber: ' ' })).toBe(false);
    expect(valid({ method: 'ORAL', note: 'Зателефонував' })).toBe(true);
    expect(valid({ method: 'ORAL', note: '' })).toBe(false);
    expect(valid({ incomingNumber: '123', note: 'Зателефонував' })).toBe(false);
  });

  it('marks how the customer got it: by email with the address, in person (2026-12-11)', () => {
    expect(
      updateResponseSchema.parse({
        version: 1,
        emailSentAt: '2026-12-10',
        emailSentTo: ' Ivan@Mail.com ',
        handedOverAt: '2026-12-11',
      }),
    ).toEqual({
      version: 1,
      emailSentAt: '2026-12-10',
      emailSentTo: 'ivan@mail.com',
      handedOverAt: '2026-12-11',
    });
    // Cleared by null; a date sent by email needs its address, an address its date.
    expect(updateResponseSchema.parse({ version: 1, emailSentAt: null })).toEqual({
      version: 1,
      emailSentAt: null,
    });
    expect(updateResponseSchema.safeParse({ version: 1, emailSentAt: '2026-12-10' }).success).toBe(
      false,
    );
    expect(updateResponseSchema.safeParse({ version: 1, emailSentTo: 'a@b.ua' }).success).toBe(
      false,
    );
    expect(
      updateResponseSchema.safeParse({ version: 1, emailSentAt: '2026-12-10', emailSentTo: 'x' })
        .success,
    ).toBe(false);
  });

  it('cancels with a reason', () => {
    expect(cancelDocumentSchema.safeParse({ reason: ' ', version: 1 }).success).toBe(false);
    expect(cancelDocumentSchema.parse({ reason: ' Помилка ', version: 1 }).reason).toBe('Помилка');
  });

  it('opens an earlier scan by its id only', () => {
    expect(
      documentScanQuerySchema.parse({ file: '0d4c7a52-6a35-4f5e-9f7a-1c2b3d4e5f60' }).file,
    ).toBeDefined();
    expect(documentScanQuerySchema.safeParse({ file: '../../etc/passwd' }).success).toBe(false);
  });
});
