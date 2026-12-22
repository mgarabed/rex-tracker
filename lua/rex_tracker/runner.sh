#!/bin/sh
# Runs the board's commands one at a time, so the board never waits for them. runner.lua starts it and speaks to it.
# A request is lines on stdin: a number, a folder, how many words the command has, then a word per line. The words are
# passed on as they are; the shell never reads them as code. The answer is "<number> <exit code> <bytes> <bytes>", then
# that many bytes of output and of errors. It ends when stdin closes.
dir=$(mktemp -d "${TMPDIR:-/tmp}/rex-tracker.XXXXXX") || exit 1
trap 'rm -rf "$dir"' EXIT
trap 'exit 0' HUP INT TERM
while IFS= read -r number && IFS= read -r folder && IFS= read -r count; do
  set --
  while [ "$count" -gt 0 ]; do
    IFS= read -r word || exit 0
    set -- "$@" "$word"
    count=$((count - 1))
  done
  (cd -- "$folder" && exec "$@") >"$dir/out" 2>"$dir/err" </dev/null
  code=$?
  echo "$number $code $(($(wc -c <"$dir/out"))) $(($(wc -c <"$dir/err")))"
  cat "$dir/out" "$dir/err"
done
