# Sourced by the test hooks. report_failures <output> <fail-line regex>
# prints, to stderr, in this order and within ~60 lines:
#   1. every failure line: test names or type errors (the first 20, then a
#      count of the rest)
#   2. the first 30 lines of output, with pass lines, npm notices and blank
#      lines dropped, so the first failure's details are always shown.
#      Skipped when it would only repeat part 1.
#   3. the last 3 lines (the runner's pass/fail summary, if it prints one)
report_failures() {
  local out=$1 failpat=$2 fails n detail
  fails=$(printf '%s\n' "$out" | grep -E "$failpat")
  n=$(printf '%s' "$fails" | grep -c . || true)
  detail=$(printf '%s\n' "$out" | grep -vE '^\(pass\)|^PASS |^npm notice|^[[:space:]]*$')
  {
    if [ "$n" -gt 0 ]; then
      echo "Failures ($n):"
      printf '%s\n' "$fails" | head -n 20
      [ "$n" -gt 20 ] && echo "... and $((n - 20)) more"
      echo
    fi
    if [ "$detail" != "$fails" ]; then
      echo "First lines of output:"
      printf '%s\n' "$detail" | head -n 30
      if [ "$(printf '%s\n' "$detail" | wc -l)" -gt 30 ]; then
        echo "..."
        echo "Last lines:"
        printf '%s\n' "$detail" | tail -n 3
      fi
    fi
  } >&2
}
