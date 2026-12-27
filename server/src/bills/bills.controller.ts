import { BadRequestException, Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { CurrentPerson, type Person } from '../auth/access.decorators.js';
import { ISSUE_ID, ISSUE_STATES, type IssueState } from '../issues/states.js';
import { IdPipe } from '../shared/parse.pipe.js';
import { BillsService } from './bills.service.js';
import { answerPipe, approvePipe, pricePipe, versionPipe, type AnswerDto, type ApproveDto, type PriceDto, type VersionDto } from './dto/decision.dto.js';

const issueId = new IdPipe(ISSUE_ID);
const fileNumber = new IdPipe(/^\d{1,2}$/);

@Controller('api/issues')
export class BillsController {
  constructor(@Inject(BillsService) private readonly bills: BillsService) {}

  @Get()
  list(@Query('state') state?: string) {
    if (state !== undefined && !ISSUE_STATES.includes(state as IssueState)) throw new BadRequestException('Unknown state');
    return this.bills.list(state as IssueState | undefined);
  }

  @Get(':id')
  one(@Param('id', issueId) id: string) {
    return this.bills.one(id);
  }

  /** The original bill or document, by its place in the email. */
  @Get(':id/emails/:emailId/files/:number')
  @Header('Cache-Control', 'no-store')
  async file(@Param('id', issueId) id: string, @Param('emailId') emailId: string, @Param('number', fileNumber) number: string) {
    const { bytes, type } = await this.bills.file(id, emailId, Number(number));
    return new StreamableFile(bytes, { type, disposition: 'inline' });
  }

  /** A person's decision about a held bill. */
  @Post(':id/answer')
  @HttpCode(200)
  answer(@Param('id', issueId) id: string, @Body(answerPipe) { version, choice }: AnswerDto, @CurrentPerson() person: Person) {
    return this.bills.answer(id, version, choice, person.name);
  }

  /** What was agreed for a load that has no price yet. */
  @Post(':id/price')
  @HttpCode(200)
  price(@Param('id', issueId) id: string, @Body(pricePipe) { version, price }: PriceDto, @CurrentPerson() person: Person) {
    return this.bills.setPrice(id, version, price, person.name);
  }

  /** Approves one exact version of an email, with the person's own text if they changed it. */
  @Post(':id/approve')
  @HttpCode(200)
  approve(@Param('id', issueId) id: string, @Body(approvePipe) { version, text }: ApproveDto, @CurrentPerson() person: Person) {
    return this.bills.approve(id, version, text, person.name);
  }

  @Post(':id/reject')
  @HttpCode(200)
  reject(@Param('id', issueId) id: string, @Body(versionPipe) { version }: VersionDto, @CurrentPerson() person: Person) {
    return this.bills.reject(id, version, person.name);
  }
}
