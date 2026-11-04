---
'@eslint-sh/eslint-plugin': minor
'eslint-sh': minor
---

`sh/require-tty-guard`'s suggestion no longer breaks a script when the statement shares its line with an earlier command that opened a here-document. For a statement spanning several lines, the suggestion used to put a line break after `then`. A here-document's body begins at the next line break, so the rest of the wrapper became part of that body. Such a statement is now wrapped in place: `cat <<EOF; if [ -t 0 ]; then select …; done; fi`. A line break before `fi` is kept only when the statement ends with a here-document of its own. A multi-line statement that starts its own line is wrapped on lines of its own, as before.
