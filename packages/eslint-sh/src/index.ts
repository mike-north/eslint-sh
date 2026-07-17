import sh from '@eslint-sh/eslint-plugin';

/**
 * `eslint-sh` — the unscoped umbrella package (design/PACKAGES.md's Naming
 * decision). Re-exports `@eslint-sh/eslint-plugin`'s plugin object
 * unchanged as this package's default export, so `import sh from
 * "eslint-sh"` and `import sh from "@eslint-sh/eslint-plugin"` are
 * equivalent.
 *
 * @public
 */
export default sh;
