import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

export interface Person {
  email: string;
  name: string;
}
export type SignedInRequest = Request & { person?: Person };

export const ACCESS = 'access';
/** No sign-in needed. Used only for the health check and Google's return address. */
export const Public = () => SetMetadata(ACCESS, 'public');
/** Only the scheduler, which has the job secret. */
export const JobOnly = () => SetMetadata(ACCESS, 'job');

export const CurrentPerson = createParamDecorator((_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<SignedInRequest>().person);
