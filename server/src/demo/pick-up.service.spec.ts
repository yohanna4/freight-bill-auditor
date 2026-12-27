import { describe, expect, it } from 'vitest';
import { PickUp } from './pick-up.service.js';
import type { RunResult } from '../jobs/jobs.service.js';

const run = (emailsSaved: number, more: object = {}) => ({ emailsSaved, moreToDo: false, errors: [], ...more }) as unknown as RunResult;

/** Answers in order, then keeps finding nothing. */
function agent(...results: (RunResult | Error)[]) {
  const triggers: string[] = [];
  const pickUp = new PickUp({
    run: async (trigger) => {
      triggers.push(trigger);
      const result = results.shift() ?? run(0);
      if (result instanceof Error) throw result;
      return result;
    },
  }, async () => undefined);
  return { pickUp, triggers };
}

describe('starting by itself after a demo email', () => {
  it('checks until the email has arrived, then stops', async () => {
    const { pickUp, triggers } = agent(run(0), { alreadyRunning: true }, run(1));
    await pickUp.sent();
    expect(triggers).toEqual(['DEMO', 'DEMO', 'DEMO']);
  });
  it('waits for both when two are sent, and finishes what is left', async () => {
    const { pickUp, triggers } = agent(run(1), run(1, { moreToDo: true }), run(0));
    await Promise.all([pickUp.sent(), pickUp.sent()]);
    expect(triggers).toHaveLength(3);
  });
  it('gives up when nothing arrives, and works again next time', async () => {
    const { pickUp, triggers } = agent();
    await pickUp.sent();
    expect(triggers).toHaveLength(12);
    await pickUp.sent();
    expect(triggers).toHaveLength(24);
  });
  it('does not keep asking Gemini after it refuses, and survives a failed check', async () => {
    const refused = agent(run(0, { moreToDo: true, errors: ['GEMINI_LIMIT'] }));
    await refused.pickUp.sent();
    expect(refused.triggers).toHaveLength(1);
    const failed = agent(new Error('no'), run(1));
    await failed.pickUp.sent();
    await failed.pickUp.sent();
    expect(failed.triggers).toHaveLength(2);
  });
});
