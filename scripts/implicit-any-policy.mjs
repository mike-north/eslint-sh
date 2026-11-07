/**
 * Compiler-version-specific meaning of the focused implicit-any policy. These are
 * actual diagnostic identities, not all any-typed expressions or every strict error.
 * Audit definitions, emission sites and behavioral controls when TypeScript changes;
 * an unknown compiler must not silently inherit this classification.
 */
import ts from 'typescript';

/** Exact compiler whose definitions and emission sites establish this policy's scope. */
const supportedCompilerVersion = '6.0.3';

/**
 * TS 6.0.3 errors that directly report implicit-any inference or missing annotations.
 * JSDoc/legacy branches remain in the audited family even when our TS-only sources
 * do not exercise them. Suggestion codes, related information and noImplicitThis
 * belong to different contracts; a numeric range would include unrelated errors.
 */
const implicitAnyCodes = new Set([
  // Variables, parameters, members and binding elements lack a determinable type.
  7005, 7006, 7008, 7018, 7019, 7031, 7034, 7051,
  // Return, call/construct signature and accessor annotations are insufficient.
  7010, 7011, 7012, 7013, 7014, 7020, 7032, 7033,
  // Recursive initializers or returns cannot supply their own inferred type.
  7022, 7023, 7024,
  // Generator yield/result inference has no sufficient declared type.
  7025, 7055, 7057,
  // Construction, indexing and mapped types would introduce an implicit any.
  7009, 7015, 7017, 7039, 7052, 7053,
  // An ordinary dependency module has no usable type declaration or inferred source.
  7016,
  // JSX lacks the declared element or intrinsic-element type needed for inference.
  2602, 7026,
]);

/** Refuse unaudited compiler changes before certifying an authored inventory. */
export function assertSupportedCompilerVersion(version) {
  if (version !== supportedCompilerVersion) {
    throw new Error(
      `Unsupported TypeScript ${version}; implicit-any classification supports ${supportedCompilerVersion}. ` +
        'Before updating support, audit diagnostic definitions and emission sites, then run the behavioral controls.',
    );
  }
}

/** Only the compiler's top-level Error identity determines this focused semantic failure. */
export function isImplicitAnyDiagnostic(diagnostic) {
  return (
    diagnostic.category === ts.DiagnosticCategory.Error && implicitAnyCodes.has(diagnostic.code)
  );
}
