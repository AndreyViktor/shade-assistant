#!/bin/sh
# Gate Swift da etapa task. No macOS roda a verificação completa. Fora dele só passa
# quando nada em Swift mudou desde origin/main; feature e release exigem verify-swift.sh.
set -eu

cd "$(dirname "$0")/.."
if [ "$(uname -s)" = "Darwin" ]; then
  exec sh scripts/verify-swift.sh
fi

if ! base=$(git merge-base HEAD refs/remotes/origin/main); then
  echo 'Verificação Swift recusada: origin/main ausente, sem base para comparar.' >&2
  exit 1
fi
tracked=$(git diff --name-only --no-renames "$base" -- native/macos 'scripts/*swift*')
untracked=$(git ls-files --others --exclude-standard -- native/macos 'scripts/*swift*')
if [ -n "$tracked$untracked" ]; then
  echo 'Verificação Swift exige macOS: há alterações Swift ainda não publicadas em origin/main.' >&2
  printf '%s\n' "$tracked" "$untracked" >&2
  exit 1
fi
echo "DISPENSADO fora do macOS: Swift sem alterações desde $base. Nenhum teste Swift foi executado."
