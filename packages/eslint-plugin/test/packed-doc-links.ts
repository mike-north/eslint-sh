/**
 * Checks the documentation boundary of an extracted package. Markdown parsing supplies real
 * links (including references and images) while excluding code examples; filesystem checks
 * resolve those links relative to their document, never relative to the repository checkout.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { marked } from 'marked';

/** Discover shipped Markdown recursively so new docs require no hand-maintained target list. */
function markdownDocuments(root: string, directory: string): string[] {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return markdownDocuments(root, path);
    }
    return entry.isFile() && entry.name.endsWith('.md') ? [path] : [];
  });
}

/** A relative link may name a parent directory only while it remains inside the package. */
function staysInside(root: string, target: string): boolean {
  const path = relative(root, target);
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

/**
 * Return readable document-to-destination failures for the README and all shipped docs.
 * External URLs and same-document anchors have no file-reachability obligation here. Query
 * strings and fragments do not change the linked file; directory links are valid when their
 * directory is present. A target outside the package cannot be rescued by a checkout file.
 *
 * @internal
 */
export function brokenDocLinks(root: string): string[] {
  const packageRoot = realpathSync(root);
  const documents = [
    'README.md',
    ...(existsSync(join(packageRoot, 'docs')) ? markdownDocuments(packageRoot, 'docs') : []),
  ].sort();
  const failures: string[] = [];
  for (const document of documents) {
    const tokens = marked.lexer(readFileSync(join(packageRoot, document), 'utf8'));
    // This visitor is synchronous; marked also supports async visitors, whose result array
    // would require awaiting. No asynchronous work is scheduled by this check.
    void marked.walkTokens(tokens, (token) => {
      if (token.type !== 'link' && token.type !== 'image') {
        return;
      }
      // marked permits extension tokens with arbitrary properties, so check the destination
      // at this boundary rather than assuming a token's type field guarantees its shape.
      const href: unknown = token.href;
      if (typeof href !== 'string') {
        throw new Error(`Markdown link in ${document} has no string destination`);
      }
      // Schemes include https:, mailto:, and data:. A leading slash is a site-relative URL,
      // not a path relative to an installed package (and also covers protocol-relative URLs).
      if (/^(?:[a-z][a-z\d+.-]*:|\/|#)/i.test(href)) {
        return;
      }
      let path: string;
      try {
        path = decodeURIComponent(href.split(/[?#]/, 1)[0] ?? '');
      } catch {
        // A malformed URL is a broken documentation destination too. Preserve its document
        // context and keep collecting failures instead of stopping at a generic URIError.
        failures.push(`${document} -> ${href}`);
        return;
      }
      const target = resolve(packageRoot, dirname(document), path);
      let reachable = false;
      // Reject lexical escapes before any target lookup, and symlink escapes before stat.
      // A missing, inaccessible, or cyclic target is a broken link with the same diagnostic.
      if (staysInside(packageRoot, target)) {
        try {
          const actualTarget = realpathSync(target);
          if (staysInside(packageRoot, actualTarget)) {
            const stat = statSync(actualTarget);
            reachable = stat.isFile() || stat.isDirectory();
          }
        } catch {
          // Lookup failures leave the destination unreachable; keep checking other links.
        }
      }
      if (!reachable) {
        failures.push(`${document} -> ${href}`);
      }
    });
  }
  return failures;
}
