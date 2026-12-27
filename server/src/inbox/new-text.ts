/** The email they answered, without anything quoted inside it. */
export const quotedText = (body: string): string => body.split('\n').filter((line) => /^\s*>(?!\s*>)/.test(line)).join('\n');

/**
 * Only what the sender wrote now. Our own earlier email is usually quoted below
 * a reply, and its amounts and sentences must not count as theirs.
 */
export function newText(body: string): string {
  const cut = body.search(/^\s*(?:-{2,}\s*original message\s*-{2,}|_{10,}\s*$|from:\s.+\n\s*(?:sent|date):\s)/im);
  return (cut === -1 ? body : body.slice(0, cut))
    // The date and address in "On Monday, X wrote:" can be split over two lines.
    .replace(/^On [^\n]{5,200}(?:\n[^\n>]{0,200})?\bwrote:[ \t]*$/gm, '')
    .split('\n').filter((line) => !/^\s*>/.test(line)).join('\n').trim();
}
