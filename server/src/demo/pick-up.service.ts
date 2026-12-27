import type { JobsService } from '../jobs/jobs.service.js';

const EVERY = 5000;
const MAX_TRIES = 12;

/**
 * Starts the agent's normal check after a demo email is sent, so nobody waits for the
 * schedule or presses Check now. Gmail needs a few seconds to deliver, so it tries for a minute.
 */
export class PickUp {
  /** Sent emails that have not arrived yet. */
  private expected = 0;
  private triesLeft = 0;
  private working: Promise<void> | null = null;

  constructor(
    private readonly jobs: Pick<JobsService, 'run'>,
    private readonly wait: () => Promise<void> = () => new Promise((done) => { setTimeout(done, EVERY); }),
  ) {}

  /** True while a sent email is still on its way to the agent. */
  get busy() {
    return this.working !== null;
  }

  sent(): Promise<void> {
    this.expected += 1;
    this.triesLeft = MAX_TRIES;
    // The schedule still picks the email up if this fails.
    this.working ??= this.work().catch(() => undefined).finally(() => {
      this.expected = 0;
      this.working = null;
    });
    return this.working;
  }

  private async work() {
    let moreToDo = false;
    while ((this.expected > 0 || moreToDo) && this.triesLeft > 0) {
      this.triesLeft -= 1;
      await this.wait();
      const result = await this.jobs.run('DEMO');
      if ('alreadyRunning' in result) continue;
      this.expected -= result.emailsSaved;
      moreToDo = result.moreToDo;
      // Trying again at once would only use up the free Gemini requests.
      if (result.errors.some((code) => code.startsWith('GEMINI_'))) return;
    }
  }
}
