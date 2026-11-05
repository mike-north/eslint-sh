/**
 * Keeps command-analysis depth failures inside parsing without eagerly resolving
 * and sorting every command in ordinary files. This is a resource preflight,
 * not a second definition of command sites or analysis's structural depth.
 */
import { buildCommandSiteIndex } from './command-resolution.js';
import { childNodes } from './syntax-view.js';
import type { ShellFile, ShellNode } from './syntax-view.js';

/**
 * A conservative trigger below sh-ast 0.7's 500 structural frames. Every
 * structural increment in analysis descends through at least one projected
 * syntax record, including auxiliary records. Thus a whole tree shallower than
 * this cannot hit analysis's limit; a deeper tree needs upstream's authoritative
 * answer. Counting all syntax edges deliberately overestimates structural depth,
 * including long pipelines that analysis itself traverses iteratively.
 */
const ANALYSIS_PREFLIGHT_DEPTH = 150;

/**
 * Validates potentially deep trees with upstream analysis before rules can run.
 * Shallow trees retain lazy command resolution. When full analysis is needed,
 * its complete index is cached for later helpers; no partial answer is exposed.
 * The iterative scan cannot itself exhaust the JavaScript call stack.
 *
 * @throws `ShAnalyzeMaxDepthError` when upstream refuses the file.
 * @internal
 */
export function validateCommandAnalysis(file: ShellFile): void {
  const pending: { readonly node: ShellNode; readonly depth: number }[] = [
    { node: file, depth: 0 },
  ];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) break;
    if (current.depth >= ANALYSIS_PREFLIGHT_DEPTH) {
      buildCommandSiteIndex(file);
      return;
    }
    for (const node of childNodes(current.node)) {
      pending.push({ node, depth: current.depth + 1 });
    }
  }
}
