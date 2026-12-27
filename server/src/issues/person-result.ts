import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

/** What happened to a person's decision. CHANGED means the bill moved on while they were looking. */
export type PersonResult = 'SAVED' | 'NOT_FOUND' | 'CHANGED' | 'NOT_ALLOWED' | 'NO_DIESEL_PRICE';

export function mustBeSaved(result: PersonResult): void {
  if (result === 'NOT_FOUND') throw new NotFoundException();
  if (result === 'NO_DIESEL_PRICE') throw new BadRequestException('There is no diesel price for this pickup time');
  if (result !== 'SAVED') throw new ConflictException('This bill has changed. Look at it again before deciding');
}
