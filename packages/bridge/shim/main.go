//go:build js && wasm

// eslint-sh bridge shim: parses shell source with mvdan/sh and returns a
// typedjson-encoded AST (see design/ARCHITECTURE.md's serialization contract).
//
// The whole result envelope — including any error message — is marshaled with
// Go's encoding/json, not a hand-rolled string escaper. A hand-rolled escaper
// that only handles `"`, `\`, and `\n` corrupts any other JSON-significant
// byte (e.g. other control characters) that shows up in a parse error
// message; encoding/json.Marshal escapes the full JSON string grammar
// correctly. This is the fix for the spike's escaper bug.
package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"syscall/js"

	"mvdan.cc/sh/v3/syntax"
	"mvdan.cc/sh/v3/syntax/typedjson"
)

// parseErrorInfo carries a structured parse failure: the message mvdan
// produced plus the exact position it reported (byte offset and 1-based
// line/column), so the JS side can build ShParseError with real positions
// instead of 1:1 placeholders.
type parseErrorInfo struct {
	Message  string `json:"message"`
	Filename string `json:"filename"`
	Line     int    `json:"line"`
	Column   int    `json:"column"`
	Offset   int    `json:"offset"`
}

// errorInfo carries a non-positional failure — e.g. an unrecognized dialect
// name passed to LangVariant.Set — which has no source position to report.
type errorInfo struct {
	Message string `json:"message"`
}

// resultEnvelope is the single JSON document returned per parse call. Exactly
// one of File, ParseError, or Error is populated.
type resultEnvelope struct {
	File       json.RawMessage `json:"file,omitempty"`
	ParseError *parseErrorInfo `json:"parseError,omitempty"`
	Error      *errorInfo      `json:"error,omitempty"`
}

// toParseErrorInfo extracts filename/line/column/offset from the mvdan error
// types that carry a source position. Errors without a position (e.g. an
// invalid LangVariant name) fall through to the generic errorInfo path.
func toParseErrorInfo(err error) *parseErrorInfo {
	switch e := err.(type) {
	case syntax.ParseError:
		return &parseErrorInfo{
			Message:  e.Error(),
			Filename: e.Filename,
			Line:     int(e.Pos.Line()),
			Column:   int(e.Pos.Col()),
			Offset:   int(e.Pos.Offset()),
		}
	case syntax.LangError:
		return &parseErrorInfo{
			Message:  e.Error(),
			Filename: e.Filename,
			Line:     int(e.Pos.Line()),
			Column:   int(e.Pos.Col()),
			Offset:   int(e.Pos.Offset()),
		}
	default:
		return nil
	}
}

func marshalEnvelope(env resultEnvelope) js.Value {
	out, err := json.Marshal(env)
	if err != nil {
		// Marshaling our own struct should never fail; surface it plainly
		// rather than returning malformed JSON to the JS side.
		fallback, _ := json.Marshal(resultEnvelope{Error: &errorInfo{Message: err.Error()}})
		return js.ValueOf(string(fallback))
	}
	return js.ValueOf(string(out))
}

func parseShell(_ js.Value, args []js.Value) any {
	// A wrong-arity call would otherwise panic inside Go's WASM scheduler
	// (js.Value indexing out of range), which is not recoverable from the JS
	// side (wasm_exec.js's Go._resume() has no matching try/catch) and
	// permanently wedges the shared, lazily-instantiated WASM instance —
	// every later parseSync call would fail too. Fail with a clean error
	// envelope instead.
	if len(args) != 3 {
		return marshalEnvelope(resultEnvelope{Error: &errorInfo{
			Message: fmt.Sprintf("bridge: expected 3 arguments (text, dialect, filename), got %d", len(args)),
		}})
	}

	src := args[0].String()
	dialect := args[1].String()
	filename := args[2].String()

	var variant syntax.LangVariant
	if err := variant.Set(dialect); err != nil {
		return marshalEnvelope(resultEnvelope{Error: &errorInfo{Message: err.Error()}})
	}

	parser := syntax.NewParser(syntax.KeepComments(true), syntax.Variant(variant))
	file, err := parser.Parse(strings.NewReader(src), filename)
	if err != nil {
		if info := toParseErrorInfo(err); info != nil {
			return marshalEnvelope(resultEnvelope{ParseError: info})
		}
		return marshalEnvelope(resultEnvelope{Error: &errorInfo{Message: err.Error()}})
	}

	var buf bytes.Buffer
	if err := typedjson.Encode(&buf, file); err != nil {
		return marshalEnvelope(resultEnvelope{Error: &errorInfo{Message: err.Error()}})
	}
	return marshalEnvelope(resultEnvelope{File: json.RawMessage(buf.Bytes())})
}

func main() {
	js.Global().Set("__eslint_sh_parse", js.FuncOf(parseShell))
	select {}
}
