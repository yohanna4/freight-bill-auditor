import { useEffect, useRef, useState } from 'react';
import type { Api } from '../api/client';
import type { Doing } from '../api/types';

/**
 * What the agent is doing now, or null. Asks every two seconds while a check is expected or
 * running, and every five otherwise, so a check nobody here started also shows. Calls finished
 * once after each check.
 */
export function useDoing(api: Api, expected: boolean, finished: () => void): Doing | null {
  const [doing, setDoing] = useState<Doing | null>(null);
  const seen = useRef(false);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      if (!document.hidden) {
        try {
          const answer = await api.progress();
          if (stopped) return;
          setDoing(answer.doing);
          if (seen.current && !answer.doing) finished();
          seen.current = answer.doing !== null;
        } catch {
          // The check itself goes on. The next try may work.
        }
      }
      if (!stopped) timer = setTimeout(() => void ask(), expected || seen.current ? 2000 : 5000);
    };
    void ask();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [api, expected, finished]);
  return doing;
}
