import { BadRequestException, NotFoundException, type PipeTransform } from '@nestjs/common';

/** Checks what the browser sent. parse returns null for anything it does not accept. */
export class ParsePipe<T> implements PipeTransform<unknown, T> {
  constructor(
    private readonly parse: (value: unknown) => T | null,
    private readonly problem: string,
  ) {}

  transform(value: unknown): T {
    const parsed = this.parse(value);
    if (parsed === null) throw new BadRequestException(this.problem);
    return parsed;
  }
}

/** An ID that cannot exist is answered like one that does not exist. */
export class IdPipe implements PipeTransform<string, string> {
  constructor(private readonly pattern: RegExp) {}

  transform(id: string): string {
    if (!this.pattern.test(id)) throw new NotFoundException();
    return id;
  }
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
