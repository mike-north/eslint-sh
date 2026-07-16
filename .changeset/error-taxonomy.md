---
'@eslint-sh/bridge': minor
---

Add a typed error taxonomy for `@eslint-sh/bridge`'s non-syntax failures: `ShInvalidDialectError`
(`code: 'ESLINT_SH_INVALID_DIALECT'`, thrown for an unrecognized `ParseOptions.dialect`) and
`ShBridgeInternalError` (`code: 'ESLINT_SH_BRIDGE_INTERNAL'`, thrown for malformed WASM shim
results), both extending a new exported `ShBridgeError` base. `ShParseError` also gains a stable
`code: 'ESLINT_SH_PARSE_ERROR'` field. Consumers can now branch on failure kind (`instanceof` or
`.code`) instead of parsing `.message` strings.
