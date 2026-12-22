import type { Department } from '@tu-registry/shared';
import mongoose, { type ClientSession } from 'mongoose';
import { Application } from '../applications/application.model';
import { Bill } from '../bills/bill.model';
import { TuPayment } from '../tuPayments/tuPayment.model';
import { Counter, billCounterId, counterId } from './counter.model';

/** Safety net against an endless loop if the year is somehow full of manual numbers. */
const MAX_SKIPS = 10_000;

/**
 * Issues the next automatic sequence number for `year` in `department`. MUST run inside a
 * transaction: the $inc on the counter document is rolled back if the registration fails
 * (no burnt numbers), and concurrent transactions conflict on that document, so
 * MongoDB serializes them and withTransaction retries the loser with the next number.
 * Numbers already taken by manual registrations are skipped.
 */
export async function issueNextNumber(
  year: number,
  department: Department,
  session: ClientSession,
) {
  for (let skips = 0; skips < MAX_SKIPS; skips++) {
    const counter = await Counter.findOneAndUpdate(
      { _id: counterId(year, department) },
      { $inc: { lastSeq: 1 } },
      { upsert: true, returnDocument: 'after', session },
    );
    const seq = counter!.lastSeq;
    const taken = await Application.exists({ department, regYear: year, regSeq: seq }).session(
      session,
    );
    if (!taken) return seq;
  }
  throw new Error(`No free registration number found for ${year} in ${department}`);
}

/** What the next automatic number would be right now. Read-only: reserves nothing. */
export async function peekNextNumber(year: number, department: Department) {
  const counter = await Counter.findById(counterId(year, department));
  let seq = (counter?.lastSeq ?? 0) + 1;
  while (await Application.exists({ department, regYear: year, regSeq: seq })) seq++;
  return seq;
}

/** A bill numbered `seq` in `year`: given by the registry, or typed in for a bill of that year. */
async function billNumberTaken(year: number, seq: number, session: ClientSession) {
  const number = String(seq);
  const inYear = { $gte: new Date(Date.UTC(year, 0, 1)), $lt: new Date(Date.UTC(year + 1, 0, 1)) };
  // Our own operators: trusted past sanitizeFilter.
  const [issued, typed, tuInvoice] = await Promise.all([
    Bill.exists({
      lines: mongoose.trusted({ $elemMatch: { 'issue.year': year, 'issue.seq': seq } }),
    }).session(session),
    Bill.exists({
      lines: mongoose.trusted({
        $elemMatch: {
          billNumber: number,
          billDate: inYear,
        },
      }),
    }).session(session),
    // The bills for the technical conditions share the numbering (2026-12-20).
    TuPayment.exists({ invoiceNumber: number, invoiceDate: mongoose.trusted(inYear) }).session(
      session,
    ),
  ]);
  return !!issued || !!typed || !!tuInvoice;
}

/**
 * The next bill number of `year`, one sequence for the whole company (2026-12-20). Like the
 * registration numbers it MUST run inside a transaction: the counter's $inc is rolled back with
 * a failed bill, and concurrent transactions are serialized on the counter document. Numbers the
 * accounts department already gave by hand in that year are skipped.
 */
export async function issueNextBillNumber(year: number, session: ClientSession) {
  for (let skips = 0; skips < MAX_SKIPS; skips++) {
    const counter = await Counter.findOneAndUpdate(
      { _id: billCounterId(year) },
      { $inc: { lastSeq: 1 } },
      { upsert: true, returnDocument: 'after', session },
    );
    const seq = counter!.lastSeq;
    if (!(await billNumberTaken(year, seq, session))) return seq;
  }
  throw new Error(`No free bill number found for ${year}`);
}
