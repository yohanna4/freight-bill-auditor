import { Inject, Injectable } from '@nestjs/common';
import { CONFIG, type Config } from '../config/config.js';
import { REJECTED_NUMBERS } from '../audit/confirm.js';
import type { IssueRecord } from '../store/records.js';
import { STORE, type Store } from '../store/store.js';
import { JobsService } from './jobs.service.js';

const RECENT = 10;

/** A sudden increase: at least 3 of the last 10 bills, and more than twice the usual share before them. */
export function manyRejected(issues: IssueRecord[]): boolean {
  const bills = issues.filter(({ billId }) => billId !== null).sort((a, b) => b.number - a.number);
  const rejected = (list: IssueRecord[]) =>
    list.filter(({ decision }) => decision?.action === 'ASK_PERSON' && REJECTED_NUMBERS.includes(decision.reason)).length;
  const [recent, earlier] = [bills.slice(0, RECENT), bills.slice(RECENT)];
  const usual = earlier.length > 0 ? rejected(earlier) / earlier.length : 0;
  return rejected(recent) >= 3 && rejected(recent) / recent.length > 2 * usual;
}

@Injectable()
export class StatusService {
  constructor(
    @Inject(STORE) private readonly store: Store,
    @Inject(JobsService) private readonly jobs: JobsService,
    @Inject(CONFIG) private readonly config: Pick<Config, 'demoEmails'>,
  ) {}

  /** Whether Gmail works, how the last check went, and what is waiting. */
  async current() {
    const [gmail, runs, waiting, doing, issues] = await Promise.all([
      this.store.get('gmail', 'connection'), this.store.list('runs'), this.store.list('emails', { status: 'TO_READ' }), this.jobs.progress(), this.store.list('issues'),
    ]);
    const last = runs.filter((run) => run.finishedAt).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
    const next = waiting.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))[0];
    return {
      doing, demo: this.config.demoEmails,
      gmail: { status: gmail?.status ?? 'NOT_CONNECTED', address: gmail?.address ?? null },
      lastCheckAt: last?.finishedAt ?? null, lastErrors: last?.errors ?? [], lastRead: last?.emailsRead ?? 0,
      manyRejected: manyRejected(issues),
      emailsWaitingToBeRead: waiting.length, nextToRead: next?.subject ?? null, oldestWaitingAt: next?.receivedAt ?? null,
    };
  }
}
