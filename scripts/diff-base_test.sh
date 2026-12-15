#!/usr/bin/env bash
# Tests for diff-base.sh, with a stub gh and a local origin. Run: scripts/diff-base_test.sh
set -euo pipefail
script="$(cd "$(dirname "$0")" && pwd)/diff-base.sh"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
git() { command git -c user.name=t -c user.email=t@t "$@"; }

git init -q "$tmp/origin"; cd "$tmp/origin"
for i in 1 2 3; do echo "$i" > f; git add f; git commit -qm "c$i"; done
good=$(git rev-parse HEAD~2)
git clone -q "file://$tmp/origin" "$tmp/work" --depth 1; cd "$tmp/work"

mkdir "$tmp/bin"
cat > "$tmp/bin/gh" <<'STUB'
#!/usr/bin/env bash
[ "${STUB_FAIL:-}" = 1 ] && exit 1
printf '%s\n' "${STUB_SHA:-}"
STUB
chmod +x "$tmp/bin/gh"
export PATH="$tmp/bin:$PATH" GITHUB_REPOSITORY=o/r GITHUB_REF_NAME=develop \
  GITHUB_WORKFLOW_REF=o/r/.github/workflows/build.yaml@refs/heads/develop

fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: want $2, got $3"; fail=1; fi
}
check "push diffs its own commit" "HEAD^" "$(GITHUB_EVENT_NAME=push "$script")"
check "dispatch diffs the last successful run" "$good" "$(GITHUB_EVENT_NAME=workflow_dispatch STUB_SHA=$good "$script")"
if command git cat-file -e "$good"; then echo "ok   last successful commit fetched into the shallow clone"; else echo "FAIL not fetched"; fail=1; fi
check "dispatch with no successful run" "HEAD^" "$(GITHUB_EVENT_NAME=workflow_dispatch STUB_SHA='' "$script")"
check "dispatch when the API fails" "HEAD^" "$(GITHUB_EVENT_NAME=workflow_dispatch STUB_FAIL=1 "$script")"
check "dispatch with an unknown commit" "HEAD^" "$(GITHUB_EVENT_NAME=workflow_dispatch STUB_SHA=0123456789012345678901234567890123456789 "$script")"
exit $fail
