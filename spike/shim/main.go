//go:build js && wasm

// eslint-sh bridge shim (spike): parse shell source, emit typedjson AST.
package main

import (
	"bytes"
	"strings"
	"syscall/js"

	"mvdan.cc/sh/v3/syntax"
	"mvdan.cc/sh/v3/syntax/typedjson"
)

func parseShell(this js.Value, args []js.Value) any {
	src := args[0].String()
	variantStr := args[1].String()
	filename := args[2].String()

	var lang syntax.LangVariant
	if err := lang.Set(variantStr); err != nil {
		return js.ValueOf(`{"parseError":{"message":` + jsonStr(err.Error()) + `}}`)
	}
	parser := syntax.NewParser(syntax.KeepComments(true), syntax.Variant(lang))
	file, err := parser.Parse(strings.NewReader(src), filename)
	if err != nil {
		return js.ValueOf(`{"parseError":{"message":` + jsonStr(err.Error()) + `}}`)
	}
	var buf bytes.Buffer
	buf.WriteString(`{"file":`)
	if err := typedjson.Encode(&buf, file); err != nil {
		return js.ValueOf(`{"parseError":{"message":` + jsonStr(err.Error()) + `}}`)
	}
	buf.WriteString(`}`)
	return js.ValueOf(buf.String())
}

func jsonStr(s string) string {
	var b bytes.Buffer
	b.WriteByte('"')
	for _, r := range s {
		switch r {
		case '"':
			b.WriteString(`\"`)
		case '\\':
			b.WriteString(`\\`)
		case '\n':
			b.WriteString(`\n`)
		default:
			b.WriteRune(r)
		}
	}
	b.WriteByte('"')
	return b.String()
}

func main() {
	js.Global().Set("__eslint_sh_parse", js.FuncOf(parseShell))
	select {}
}
