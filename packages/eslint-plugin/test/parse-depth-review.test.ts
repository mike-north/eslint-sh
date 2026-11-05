/** Lexical boundaries must preserve literal words while refusing actual recursive shell syntax. */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findParseDepthViolation } from '../src/language/parse-depth-guard.js';

/** Real nested expansion text, reused both as literal heredoc data and as executable shell syntax. */
const deep = `${'${a:-'.repeat(151)}x${'}'.repeat(151)}`;
/** A chain beyond the arithmetic budget, but harmless when used as an ordinary shell word. */
const sum = `${'1+'.repeat(501)}1`;

describe('parameter words keep their own lexical context', () => {
  it('does not count literal hash lines in a default as shell comments', () => {
    expect(findParseDepthViolation(`echo "\${x:-\n${'# c\n'.repeat(3001)}}"\n`)).toBeUndefined();
  });
  it('does not hide recursive expansions after a literal hash in a parameter word', () => {
    expect(findParseDepthViolation(`echo "\${x:-\n# ${deep}}"\n`)?.kind).toBe('nesting');
  });
  it('still recognizes real comments inside a nested command substitution', () => {
    expect(findParseDepthViolation(`echo "\${x:-$(# ${deep}\necho ok)}"\n`)).toBeUndefined();
  });
});

describe('complete heredoc delimiter words own their literal bodies', () => {
  it.each(["'EOF'", '"EOF"', '\\EOF'])(
    'resumes comment checking after a CRLF heredoc with %s',
    (delimiter) => {
      const prefix = `cat <<${delimiter}\r\nx\r\nEOF\r\n`;
      expect(findParseDepthViolation(`${prefix}${'# c\r\n'.repeat(3001)}`)?.kind).toBe(
        'comment-run',
      );
    },
  );
  it.each(["E'OF'", "'E'OF", 'E"OF"', '"E"OF', 'E\\OF'])(
    'removes quotes across every segment of %s and resumes after its terminator',
    (delimiter) => {
      const prefix = `cat <<${delimiter}\n${deep}\nEOF\n`;
      expect(findParseDepthViolation(prefix)).toBeUndefined();
      expect(findParseDepthViolation(`${prefix}echo ${deep}\n`)?.kind).toBe('nesting');
    },
  );
  it.each(['\n', '\r\n'])(
    'handles tab-stripped and queued heredocs with a %j first terminator',
    (ending) => {
      const prefix = `cat <<-'E'OF <<"END"\r\n\t${deep}\r\n\tEOF${ending}${deep}\r\nEND\r\n`;
      expect(findParseDepthViolation(prefix)).toBeUndefined();
      expect(findParseDepthViolation(`${prefix}echo ${deep}\r\n`)?.kind).toBe('nesting');
    },
  );
});

describe('arithmetic belongs to expressions rather than ordinary words', () => {
  it.each([`echo a[${sum}]\n`, `a[${sum}]\n`, `echo a[${sum}]=literal\n`])(
    'accepts a bracketed ordinary argument or command: %s',
    (source) => {
      expect(findParseDepthViolation(source)).toBeUndefined();
    },
  );
  it.each([`a[${sum}]=x\n`, `declare a[${sum}]=x\n`, `echo \${a[${sum}]}\n`])(
    'still refuses recursive assignment and parameter subscripts: %s',
    (source) => {
      expect(findParseDepthViolation(source)?.kind).toBe('chain');
    },
  );
  it('starts a separate expression at each unquoted let argument', () => {
    expect(findParseDepthViolation(`let ${'a=1 '.repeat(600)}\n`)).toBeUndefined();
  });
  it('keeps shift operators inside let arithmetic rather than opening a heredoc', () => {
    expect(findParseDepthViolation(`let a=1<<${sum}\n`)?.kind).toBe('chain');
  });
  it('counts recursive subscripts in an unquoted let expression', () => {
    expect(findParseDepthViolation(`let ${'a['.repeat(151)}1${']'.repeat(151)}\n`)?.kind).toBe(
      'nesting',
    );
  });
  it('restores let mode after an embedded command and assignment prefixes after quoted values', () => {
    const chain = `${'a='.repeat(200)}1`;
    expect(findParseDepthViolation(`let a=$(echo value) ${chain}\n`)?.kind).toBe('nesting');
    expect(findParseDepthViolation(`X="$(echo value)" builtin let ${chain}\n`)?.kind).toBe(
      'nesting',
    );
  });
  it('keeps nested arithmetic inside a quoted let argument guarded', () => {
    expect(findParseDepthViolation(`let "a=$(( ${sum} ))"\n`)?.kind).toBe('chain');
  });
  it('does not turn an assignment-looking argument into a command prefix', () => {
    expect(findParseDepthViolation(`echo A=1 let ${'a='.repeat(200)}1\n`)).toBeUndefined();
  });
});

describe('command prefixes require command position', () => {
  it.each(['time', 'coproc', '!'])(
    'does not count %s arguments or let after those arguments as prefixes',
    (word) => {
      expect(findParseDepthViolation(`echo ${`${word} `.repeat(501)}\n`)).toBeUndefined();
      expect(findParseDepthViolation(`echo ${word} let ${'a='.repeat(200)}1\n`)).toBeUndefined();
    },
  );
  it('retains real prefixes and assignment passthrough', () => {
    expect(findParseDepthViolation(`${'time '.repeat(501)}true\n`)?.kind).toBe('chain');
    expect(findParseDepthViolation(`X=1 builtin let ${'a='.repeat(200)}1\n`)?.kind).toBe('nesting');
  });
});

it('scans a large colon-bearing ordinary token within a bounded subprocess', () => {
  // The old backward token scan performs billions of repeated character visits
  // here. A disposable child bounds that failure; the lexical scan should be
  // comfortably below this generous wall limit without a relative timing test.
  const moduleUrl = new URL('../src/language/parse-depth-guard.ts', import.meta.url).href;
  const script = `import { findParseDepthViolation } from ${JSON.stringify(moduleUrl)};\nif (findParseDepthViolation('echo ' + 'a:'.repeat(100_000) + '\\n')) process.exit(1);\n`;
  expect(() =>
    execFileSync(
      process.execPath,
      ['--experimental-strip-types', '--input-type=module', '-e', script],
      {
        timeout: 5000,
        cwd: fileURLToPath(new URL('../', import.meta.url)),
        stdio: 'pipe',
      },
    ),
  ).not.toThrow();
}, 10_000);
