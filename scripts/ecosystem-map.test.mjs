/**
 * The owner-ratified ecosystem map is a shared byte contract, not locally editable prose.
 * Check the tracked AGENTS document without an external source or a duplicate map fixture.
 * Marker structure and the final newline are part of the contract; normalization is forbidden.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/** The owner-approved version 4 digest is independent of this repository's document. */
const RATIFIED_SHA256 = 'b343beb73d6d82beed7147f37c8252f98bc9bcafd7c25ec6305f0f82db7f0ca8';
/** Delimiters must each occupy one separate LF-terminated line, in this order. */
const BEGIN = '<!-- ecosystem-map:begin -->';
const END = '<!-- ecosystem-map:end -->';
/** Read bytes from the repository file, regardless of the test process's working directory. */
const agents = readFileSync(new URL('../AGENTS.md', import.meta.url));

/**
 * Accept only one framed, unmodified map. Hash the bytes immediately after the begin-line
 * newline through the byte before the end marker, retaining the source's final newline.
 * @param {Buffer} document the complete AGENTS file, with its original bytes.
 */
function assertRatifiedMap(document) {
  for (const marker of [BEGIN, END]) {
    const offset = document.indexOf(marker);
    assert.ok(
      offset !== -1 && document.indexOf(marker, offset + marker.length) === -1,
      `expected exactly one ${marker}`,
    );
    assert.ok(offset === 0 || document[offset - 1] === 10, 'marker must start a separate line');
    assert.equal(document[offset + marker.length], 10, 'marker must end with LF');
  }
  const start = document.indexOf(BEGIN) + BEGIN.length + 1;
  const end = document.indexOf(END);
  assert.ok(start < end, 'begin marker must precede end marker');
  assert.equal(
    createHash('sha256').update(document.subarray(start, end)).digest('hex'),
    RATIFIED_SHA256,
    'ecosystem map bytes must match the owner-ratified SHA256',
  );
}

test('AGENTS contains exactly the owner-ratified ecosystem map bytes', () => {
  assertRatifiedMap(agents);
});

test('missing or duplicate markers cannot supply an authoritative map', () => {
  for (const marker of [BEGIN, END]) {
    const missing = Buffer.from(agents.toString('utf8').replace(marker, ''));
    assert.throws(() => assertRatifiedMap(missing), /expected exactly one/);
    const duplicate = Buffer.concat([agents, Buffer.from(`${marker}\n`)]);
    assert.throws(() => assertRatifiedMap(duplicate), /expected exactly one/);
  }
});

test('reversed markers and markers embedded in prose are rejected', () => {
  assert.throws(
    () => assertRatifiedMap(Buffer.from(`${END}\n${BEGIN}\n`)),
    /begin marker must precede/,
  );
  for (const malformed of [`prefix ${BEGIN}\ntext\n${END}\n`, `${BEGIN} suffix\ntext\n${END}\n`]) {
    assert.throws(() => assertRatifiedMap(Buffer.from(malformed)), /marker must/);
  }
});

test('byte drift fails even when whitespace normalization would preserve the prose', () => {
  const start = agents.indexOf(BEGIN) + BEGIN.length + 1;
  const end = agents.indexOf(END);
  for (const changed of [
    Buffer.concat([agents.subarray(0, start), Buffer.from(' '), agents.subarray(start)]),
    Buffer.concat([agents.subarray(0, end), Buffer.from('\n'), agents.subarray(end)]),
    Buffer.from(agents.toString('utf8').replace(/\n/g, '\r\n')),
    Buffer.concat([agents.subarray(0, end - 1), agents.subarray(end)]),
  ]) {
    assert.throws(() => assertRatifiedMap(changed), /SHA256|marker must/);
  }
});
