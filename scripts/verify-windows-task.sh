#!/bin/sh
# Gate Windows da etapa task. Com acesso ao Windows (sh do Git for Windows ou WSL2 com
# interop), roda a verificação completa. Sem acesso, só passa quando native/windows e
# os scripts do gate não mudaram desde origin/main; feature e release exigem
# verify-windows.sh. A detecção repete a de verify-windows.sh.
set -eu

cd "$(dirname "$0")/.."

windows_access() {
  case $(uname -s) in
    MINGW* | MSYS* | CYGWIN*) return 0 ;;
    Linux) [ -n "$( (cd /mnt/c 2>/dev/null || cd /; cmd.exe /d /c 'echo %WINDIR%') 2>/dev/null | tr -d '\r')" ] ;;
    *) return 1 ;;
  esac
}

if windows_access; then
  exec sh scripts/verify-windows.sh
fi

if ! base=$(git merge-base HEAD refs/remotes/origin/main); then
  echo 'Verificação Windows recusada: origin/main ausente, sem base para comparar.' >&2
  exit 1
fi
tracked=$(git diff --name-only --no-renames "$base" -- native/windows 'scripts/*windows*')
untracked=$(git ls-files --others --exclude-standard -- native/windows 'scripts/*windows*')
if [ -n "$tracked$untracked" ]; then
  echo 'Verificação Windows exige acesso ao Windows: há alterações ainda não publicadas em origin/main.' >&2
  printf '%s\n' "$tracked" "$untracked" >&2
  exit 1
fi
echo "DISPENSADO sem acesso ao Windows: native/windows sem alterações desde $base. Nada Windows foi compilado."
