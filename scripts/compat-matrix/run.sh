#!/usr/bin/env bash
# Builds real shells from source and runs every probe in probes/ under each,
# so the version gates in
# packages/eslint-plugin/src/rules/compat/version-gates.ts, and the
# alternatives the compat rules recommend, are checked against shell behavior
# rather than against release notes.
#
# Usage: scripts/compat-matrix/run.sh [--probes DIR] [--work DIR]
#
# Everything is built under the work directory (default: scratch/compat-matrix,
# which is gitignored); nothing is installed system-wide. Every tarball is
# pinned by SHA-256, so a changed upstream file fails the run instead of
# silently changing the evidence. A failed shell's column names the download,
# checksum, or build failure; other shells still run, then the script exits 1.
#
# A probe is a shell script with header comments:
#   # feature: <the FEATURE_GATES row, or the rule whose advice it checks>
#   # checks:  <one line saying what is exercised>
#   # expect:  <the exact stdout of a shell where it works>
# A probe "works" under a shell when it exits 0 within 10 seconds and its
# stdout equals the expect line. The script prints a Markdown table, one row
# per probe and one column per shell, to stdout, and writes each probe's raw
# stdout and stderr per shell under <work>/logs/.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
PROBES_DIR="$SCRIPT_DIR/probes"
WORK_DIR="$REPO_ROOT/scratch/compat-matrix"

# Fails with a usage message when a flag that takes a value is the last
# argument, instead of letting `set -u` report an unbound `$2`.
need_value() {
  if [ "$2" -lt 2 ]; then
    echo "$1 needs a directory argument" >&2
    exit 2
  fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --probes)
      need_value "$1" $#
      if ! PROBES_DIR="$(cd "$2" 2> /dev/null && pwd)"; then
        echo "--probes: not an accessible directory: $2" >&2
        exit 2
      fi
      shift 2 ;;
    --work) need_value "$1" $#; mkdir -p "$2"; WORK_DIR="$(cd "$2" && pwd)"; shift 2 ;;
    -h | --help) sed -n '2,24p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

# Every probe is run under a time limit, so a feature that hangs an old shell
# reads "no" instead of stalling the matrix. macOS has the tool as `gtimeout`.
TIMEOUT="$(command -v timeout || command -v gtimeout || true)"
if [ -z "$TIMEOUT" ]; then
  echo "needs timeout (GNU coreutils; gtimeout on macOS)" >&2
  exit 2
fi

shopt -s nullglob
PROBES=("$PROBES_DIR"/*.sh)
if [ ${#PROBES[@]} -eq 0 ]; then
  echo "no probes (*.sh) in $PROBES_DIR" >&2
  exit 2
fi

# The shells in the matrix, oldest first: a column label, a source URL, and
# the tarball's SHA-256. The Bash columns are the GNU release tarballs with no
# upstream patches applied, so each column is the feature set of that x.y
# release. 4.1 is included because it is the release just before the 4.2
# boundary two gates claim.
# The newest pinned release also supplies config.guess/config.sub for Bash
# 3.2–4.2, whose platform detection predates aarch64. Only these build helpers
# are replaced; the shell sources and their version-gate behavior stay intact.
SUPPORT_URL="https://ftp.gnu.org/gnu/bash/bash-5.3.tar.gz"
SUPPORT_SHA="0d5cd86965f869a26cf64f4b71be7b96f90a3ba8b3d74e27e8e9d9d5550f31ba"
SHELLS=(
  "bash-3.2|https://ftp.gnu.org/gnu/bash/bash-3.2.tar.gz|26c99025b59e30779300b68adb764f824974d267a4d7cc1b347d14a2393f9fb4"
  "bash-4.0|https://ftp.gnu.org/gnu/bash/bash-4.0.tar.gz|9793d394f640a95030c77d5ac989724afe196921956db741bcaf141801c50518"
  "bash-4.1|https://ftp.gnu.org/gnu/bash/bash-4.1.tar.gz|3f627124a83c6d34db503a923e20710d370573a29dd5d11d6f116d1aee7be1da"
  "bash-4.2|https://ftp.gnu.org/gnu/bash/bash-4.2.tar.gz|a27a1179ec9c0830c65c6aa5d7dab60f7ce1a2a608618570f96bfa72e95ab3d8"
  "bash-4.3|https://ftp.gnu.org/gnu/bash/bash-4.3.tar.gz|afc687a28e0e24dc21b988fa159ff9dbcf6b7caa92ade8645cc6d5605cd024d4"
  "bash-4.4|https://ftp.gnu.org/gnu/bash/bash-4.4.tar.gz|d86b3392c1202e8ff5a423b302e6284db7f8f435ea9f39b5b1b20fd3ac36dfcb"
  "bash-5.0|https://ftp.gnu.org/gnu/bash/bash-5.0.tar.gz|b4a80f2ac66170b2913efbfb9f2594f1f76c7b1afd11f799e22035d63077fb4d"
  "bash-5.1|https://ftp.gnu.org/gnu/bash/bash-5.1.tar.gz|cc012bc860406dcf42f64431bcd3d2fa7560c02915a601aba9cd597a39329baa"
  "bash-5.2|https://ftp.gnu.org/gnu/bash/bash-5.2.tar.gz|a139c166df7ff4471c5e0733051642ee5556c1cc8a4a78f145583c5c81ab32fb"
  "bash-5.3|$SUPPORT_URL|$SUPPORT_SHA"
  "dash-0.5.12|http://gondor.apana.org.au/~herbert/dash/files/dash-0.5.12.tar.gz|6a474ac46e8b0b32916c4c60df694c82058d3297d8b385b74508030ca4a8f28a"
)

# Old Bash releases predate C99-by-default compilers; these flags let modern
# GCC and Clang build them without changing what the shell does.
LEGACY_CFLAGS="-O2 -g0 -std=gnu89 -fcommon -Wno-error -Wno-implicit-function-declaration -Wno-implicit-int -Wno-int-conversion -Wno-incompatible-pointer-types -Wno-return-type"

log() { echo "[compat-matrix] $*" >&2; }

sha256_of() {
  if command -v sha256sum > /dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi
}

# Materializes a checksum-pinned archive, including one already cached. Return
# codes distinguish download (3) from integrity (4) failures for the table.
download_archive() {
  local label="$1" url="$2" sha="$3"
  local tarball="$WORK_DIR/downloads/${url##*/}"
  if [ ! -f "$tarball" ]; then
    log "downloading $url"
    curl -fsSL --retry 6 --retry-all-errors --retry-delay 2 -o "$tarball.part" "$url" && mv "$tarball.part" "$tarball" || { log "$label: download failed"; return 3; }
  fi
  local actual
  actual="$(sha256_of "$tarball")"
  if [ "$actual" != "$sha" ]; then
    log "$label: checksum mismatch (SHA-256 expected $sha, got $actual)"
    return 4
  fi
}

# Builds one shell and prints only its usable binary path. Propagate archive
# failures unchanged; all configure/compiler failures return 1. Failed builds
# are removed so a partially linked binary cannot become cached evidence.
build_shell() {
  local label="$1" url="$2" sha="$3"
  local tarball="$WORK_DIR/downloads/${url##*/}"
  local src="$WORK_DIR/build/$label"
  local binary="$src/${label%%-*}"
  local buildlog="$WORK_DIR/logs/build-$label.log"
  if [ -x "$binary" ]; then echo "$binary"; return; fi
  mkdir -p "$WORK_DIR/downloads" "$WORK_DIR/build" "$WORK_DIR/logs"
  download_archive "$label" "$url" "$sha" || return $?
  case "$label" in
    bash-3.2 | bash-4.0 | bash-4.1 | bash-4.2)
      download_archive "$label (platform helpers)" "$SUPPORT_URL" "$SUPPORT_SHA" || return $? ;;
  esac
  log "building $label (log: $buildlog)"
  rm -rf "$src"
  mkdir -p "$src"
  # This function is called in a conditional: Bash disables implicit errexit
  # there, including in subshells. Check each prerequisite explicitly so a
  # later successful command cannot hide failed extraction or configuration.
  if (
    tar -xzf "$tarball" -C "$src" --strip-components=1 || exit 1
    cd "$src" || exit 1
    case "$label" in
      bash-3.2 | bash-4.0 | bash-4.1 | bash-4.2)
        tar -xzf "$WORK_DIR/downloads/${SUPPORT_URL##*/}" --strip-components=1 bash-5.3/support/config.guess bash-5.3/support/config.sub || exit 1 ;;
    esac
    if [ "${label%%-*}" = bash ]; then
      CFLAGS="$LEGACY_CFLAGS" ./configure --without-bash-malloc --disable-nls || exit 1
    else
      CFLAGS="$LEGACY_CFLAGS" ./configure || exit 1
    fi
    # Bound compiler pressure on shared machines, and tolerate old makefiles
    # whose generated-header dependencies are unsafe even at two jobs.
    if ! make -j2; then
      log "$label: parallel make failed; retrying serially"
      make -j1 || exit 1
    fi
    # dash builds into src/; give every shell the same binary location.
    if [ ! -x "$binary" ] && [ -x src/dash ]; then cp src/dash "$binary"; fi
  ) > "$buildlog" 2>&1 && [ -x "$binary" ]; then
    echo "$binary"
  else
    log "$label: build failed (see $buildlog)"
    rm -rf "$src"
    return 1
  fi
}

header() { sed -n "s/^# $2: *//p" "$1" | head -n 1; }

# A probe's checks line as a Markdown table cell: a literal `|` would end the
# cell, so it is escaped.
cell() { header "$1" checks | sed 's/|/\\|/g'; }

# Runs one probe under one shell and prints the table cell: "yes" when the
# feature works, "no" when it does not.
run_probe() {
  local binary="$1" probe="$2" label="$3"
  local name expect out status rundir
  name="$(basename "$probe" .sh)"
  expect="$(header "$probe" expect)"
  rundir="$(mktemp -d "$WORK_DIR/run.XXXXXX")"
  set +e
  out="$(cd "$rundir" && env -i PATH="$PATH" HOME="$rundir" "$TIMEOUT" 10 "$binary" "$probe" 2> "$WORK_DIR/logs/$label/$name.stderr" < /dev/null)"
  status=$?
  set -e
  rm -rf "$rundir"
  printf '%s\n' "$out" > "$WORK_DIR/logs/$label/$name.stdout"
  if [ "$status" -eq 0 ] && [ "$out" = "$expect" ]; then echo yes; else echo no; fi
}

mkdir -p "$WORK_DIR/logs"
labels=()
binaries=()
failures=()
failed=0
for entry in "${SHELLS[@]}"; do
  IFS='|' read -r label url sha <<< "$entry"
  labels+=("$label")
  if binary="$(build_shell "$label" "$url" "$sha")"; then
    binaries+=("$binary")
    failures+=("")
  else
    status=$?
    binaries+=("")
    case "$status" in
      3) failures+=("download failed") ;;
      4) failures+=("checksum mismatch") ;;
      *) failures+=("build failed") ;;
    esac
    failed=1
  fi
done

printf '| Probe | Checks |'
for label in "${labels[@]}"; do printf ' %s |' "$label"; done
printf '\n| --- | --- |'
for label in "${labels[@]}"; do printf ' --- |'; done
printf '\n'
for probe in "${PROBES[@]}"; do
  printf '| `%s` | %s |' "$(basename "$probe" .sh)" "$(cell "$probe")"
  for i in "${!labels[@]}"; do
    if [ -z "${binaries[$i]}" ]; then
      printf ' %s |' "${failures[$i]}"
    else
      mkdir -p "$WORK_DIR/logs/${labels[$i]}"
      printf ' %s |' "$(run_probe "${binaries[$i]}" "$probe" "${labels[$i]}")"
    fi
  done
  printf '\n'
done
exit "$failed"
