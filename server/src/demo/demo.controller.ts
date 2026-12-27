import { Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Post, UseGuards } from '@nestjs/common';
import { CurrentPerson, type Person } from '../auth/access.decorators.js';
import { TRUCKING_SIGN_IN, type GmailSignIn } from '../gmail/gmail-sign-in.service.js';
import { DemoOnGuard } from './demo-on.guard.js';
import { DemoService } from './demo.service.js';
import { sendDemoPipe, type SendDemoDto } from './dto/send-demo.dto.js';
import { PickUp } from './pick-up.service.js';
import { StartOver } from './start-over.service.js';

const PROBLEMS = {
  NOT_CONNECTED: 'Connect the trucking company\'s Gmail first',
  NOT_RECEIVED: 'The agent\'s email has not arrived there yet. Try again in a moment',
} as const;

@Controller('api/demo')
@UseGuards(DemoOnGuard)
export class DemoController {
  constructor(
    @Inject(DemoService) private readonly demo: DemoService,
    @Inject(PickUp) private readonly pickUp: PickUp,
    @Inject(StartOver) private readonly startOverService: StartOver,
    @Inject(TRUCKING_SIGN_IN) private readonly signIn: GmailSignIn,
  ) {}

  @Get()
  choices() {
    return this.demo.choices();
  }

  @Post('connect')
  @HttpCode(200)
  async connect(@CurrentPerson() person: Person) {
    return { url: await this.signIn.start(person.email) };
  }

  /** Sends one prepared email. With an issueId, it answers the agent's email about that bill. */
  @Post('send')
  @HttpCode(200)
  async send(@Body(sendDemoPipe) { id, issueId }: SendDemoDto) {
    const result = issueId === null ? await this.demo.sendBill(id) : await this.demo.sendReply(id, issueId);
    if (result === 'NOT_FOUND') throw new NotFoundException();
    if (result !== 'SENT') throw new ConflictException(PROBLEMS[result]);
    // Not waited for: the page shows what the agent is doing.
    void this.pickUp.sent();
    return { ok: true };
  }

  /** Deletes the agent's bills, emails and history for good. The page asks first. */
  @Post('start-over')
  @HttpCode(200)
  async startOver() {
    if ((await this.startOverService.run()) !== 'DONE') throw new ConflictException('The agent is still working. Try again in a moment');
    return { ok: true };
  }
}
