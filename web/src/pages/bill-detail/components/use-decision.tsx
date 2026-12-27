import { useState } from 'react';
import { ApiError, type Api } from '../../../api/client';
import type { IssueDetail } from '../../../api/types';
import { useAction } from '../../../hooks/use-action';

export interface PanelProps {
  bill: IssueDetail;
  api: Api;
  say: (text: string) => void;
  loaded: { reload: () => Promise<void>; replace: (bill: IssueDetail) => void };
}

/** Saves one decision. When the bill changed in the meantime, it shows the new version and says so. */
export function useDecision({ say, loaded }: PanelProps, refused = 'This was not saved. Try again.') {
  const { busy, run } = useAction();
  const [problem, setProblem] = useState('');
  const save = (work: () => Promise<IssueDetail>, done: (bill: IssueDetail) => string, changed: () => void = () => undefined) => run(async () => {
    setProblem('');
    try {
      const bill = await work();
      loaded.replace(bill);
      say(done(bill));
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setProblem('This bill changed while you were looking at it. Check the new details before deciding.');
        changed();
        await loaded.reload();
      } else setProblem(error instanceof ApiError && error.status === 400 ? refused : 'This was not saved. Try again.');
    }
  });
  return { busy, problem: problem && <p className="red" role="alert">{problem}</p>, save };
}
