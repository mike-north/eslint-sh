import sh from '@eslint-sh/eslint-plugin';

/**
 * `eslint-sh` — the unscoped umbrella package. Re-exports
 * `@eslint-sh/eslint-plugin`'s plugin object
 * unchanged as this package's default export, so `import sh from
 * "eslint-sh"` and `import sh from "@eslint-sh/eslint-plugin"` are
 * equivalent.
 *
 * @public
 */
export default sh;

// Every named export of the plugin root (`resolveWord`, `ShellSourceCode`, the view types, …)
// is re-exported unchanged, so a project that installs only `eslint-sh` can write custom rules
// without depending on `@eslint-sh/eslint-plugin` being hoisted where it can import it.
export * from '@eslint-sh/eslint-plugin';
