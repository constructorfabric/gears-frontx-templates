/*
 * The mark lives twice on purpose: the tab icon is served from public/, and
 * the header imports the file so tools that read the sources can follow it.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';

const resolveFromHere = createRequire(import.meta.url);

const tabIcon = readFileSync(resolveFromHere.resolve('../../../public/frontx-mark.svg'));
const headerMark = readFileSync(resolveFromHere.resolve('./frontx-mark.svg'));

it('the tab icon and the header mark are the same file content', () => {
  expect(Buffer.compare(tabIcon, headerMark)).toBe(0);
});
