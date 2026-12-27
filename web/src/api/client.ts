import type { CheckResult, Choice, DemoChoices, Doing, IssueDetail, IssueSummary, NewPrice, ReviewEmail, Settings, Status } from './types';

export class ApiError extends Error {
  constructor(readonly status: number) {
    super(`The server answered ${status}`);
  }
}

export type Api = ReturnType<typeof createApi>;

export function createApi(token: () => Promise<string | null>) {
  async function send(method: string, path: string, body?: unknown): Promise<Response> {
    const response = await fetch(`/api/${path}`, {
      method,
      headers: { authorization: `Bearer ${await token()}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    if (!response.ok) throw new ApiError(response.status);
    return response;
  }
  const call = async <T>(method: string, path: string, body?: unknown) => (await (await send(method, path, body)).json()) as T;
  const id = encodeURIComponent;
  return {
    issues: () => call<{ items: IssueSummary[]; savedCents: number }>('GET', 'issues'),
    issue: (issueId: string) => call<IssueDetail>('GET', `issues/${id(issueId)}`),
    /** An original file from an email of this bill. */
    file: async (issueId: string, emailId: string, number: number) => (await send('GET', `issues/${id(issueId)}/emails/${id(emailId)}/files/${number}`)).blob(),
    answer: (issueId: string, version: number, choice: Choice) => call<IssueDetail>('POST', `issues/${id(issueId)}/answer`, { version, choice }),
    setPrice: (issueId: string, version: number, price: NewPrice) => call<IssueDetail>('POST', `issues/${id(issueId)}/price`, { version, ...price }),
    approve: (issueId: string, version: number, text?: string) =>
      call<IssueDetail>('POST', `issues/${id(issueId)}/approve`, { version, ...(text !== undefined && { text }) }),
    reject: (issueId: string, version: number) => call<IssueDetail>('POST', `issues/${id(issueId)}/reject`, { version }),
    review: () => call<ReviewEmail[]>('GET', 'emails/review'),
    link: (emailId: string, issueId: string) => call<unknown>('POST', `emails/${id(emailId)}/link`, { issueId }),
    seen: (emailId: string) => call<unknown>('POST', `emails/${id(emailId)}/seen`),
    status: () => call<Status>('GET', 'status'),
    progress: () => call<{ doing: Doing | null }>('GET', 'progress'),
    checkNow: () => call<CheckResult>('POST', 'check-now'),
    settings: () => call<Settings>('GET', 'settings'),
    changeSettings: (change: Partial<Pick<Settings, 'limitCents' | 'automaticSending' | 'paused'>>) => call<Settings>('PATCH', 'settings', change),
    demo: () => call<DemoChoices>('GET', 'demo'),
    connectDemo: () => call<{ url: string }>('POST', 'demo/connect'),
    sendDemo: (demoId: string, issueId?: string) => call<unknown>('POST', 'demo/send', { id: demoId, ...(issueId && { issueId }) }),
    startDemoOver: () => call<unknown>('POST', 'demo/start-over'),
    connectGmail: () => call<{ url: string }>('POST', 'gmail/connect'),
  };
}
