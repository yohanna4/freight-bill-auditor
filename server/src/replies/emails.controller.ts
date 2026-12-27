import { Body, ConflictException, Controller, Get, HttpCode, Inject, NotFoundException, Param, Post } from '@nestjs/common';
import { CurrentPerson, type Person } from '../auth/access.decorators.js';
import { JobsService } from '../jobs/jobs.service.js';
import { IdPipe } from '../shared/parse.pipe.js';
import { linkEmailPipe, type LinkEmailDto } from './dto/link-email.dto.js';
import { EmailsService } from './emails.service.js';
import { RepliesService } from './replies.service.js';

const emailId = new IdPipe(/^[\w-]{1,100}$/);

/** Emails that a person should look at. */
@Controller('api/emails')
export class EmailsController {
  constructor(
    @Inject(EmailsService) private readonly emails: EmailsService,
    @Inject(RepliesService) private readonly replies: RepliesService,
    @Inject(JobsService) private readonly jobs: JobsService,
  ) {}

  @Get('review')
  review() {
    return this.emails.toReview();
  }

  /** A person says which bill an email is about, when the agent could not tell. */
  @Post(':id/link')
  @HttpCode(200)
  async link(@Param('id', emailId) id: string, @Body(linkEmailPipe) { issueId }: LinkEmailDto) {
    if (!(await this.replies.link(id, issueId))) throw new ConflictException('This email or bill has changed');
    void this.jobs.soon();
    return { ok: true };
  }

  @Post(':id/seen')
  @HttpCode(200)
  async seen(@Param('id', emailId) id: string, @CurrentPerson() person: Person) {
    if (!(await this.emails.markSeen(id, person.name))) throw new NotFoundException();
    return { ok: true };
  }
}
