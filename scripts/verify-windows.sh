#!/bin/sh
# Gate Windows completo. Copia os .cs de native/windows para um diretório temporário
# novo no %TEMP% do Windows, compila com o csc.exe do .NET Framework x64, com avisos
# tratados como erros, e executa somente o autoteste da sonda gerada. Não abre áudio,
# rede nem modelo e não grava no checkout. Roda no WSL2 com interop ou no sh do Git
# for Windows; sem acesso ao Windows, reprova.
set -eu

cd "$(dirname "$0")/.."

# Executa um comando do cmd.exe a partir do disco do Windows, para evitar o aviso de
# caminho UNC, e remove o \r da saída.
win_cmd() {
  (cd /mnt/c 2>/dev/null || cd /; cmd.exe /d /c "$1") | tr -d '\r'
}

case $(uname -s) in
  MINGW* | MSYS* | CYGWIN*)
    to_unix() { cygpath -u "$1"; }
    to_windows() { cygpath -w "$1"; }
    windir=${WINDIR:-}
    wintemp=${TEMP:-}
    # Os argumentos do csc já são caminhos Windows; o MSYS não pode convertê-los,
    # senão /nologo e as demais opções viram caminhos.
    MSYS2_ARG_CONV_EXCL='*'
    MSYS_NO_PATHCONV=1
    export MSYS2_ARG_CONV_EXCL MSYS_NO_PATHCONV
    ;;
  Linux)
    if ! windir=$(win_cmd 'echo %WINDIR%' 2>/dev/null) || [ -z "$windir" ]; then
      echo 'Verificação Windows recusada: sem acesso ao Windows (cmd.exe do interop do WSL não respondeu).' >&2
      exit 1
    fi
    to_unix() { wslpath -u "$1"; }
    to_windows() { wslpath -w "$1"; }
    wintemp=$(win_cmd 'echo %TEMP%')
    ;;
  *)
    echo 'Verificação Windows recusada: sem acesso ao Windows neste sistema.' >&2
    exit 1
    ;;
esac

if [ -z "$windir" ] || [ -z "$wintemp" ]; then
  echo 'Verificação Windows recusada: WINDIR ou TEMP do Windows indisponível.' >&2
  exit 1
fi

work=$(mktemp -d "$(to_unix "$wintemp")/meeting-copilot-verify-windows.XXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM

csc="$(to_unix "$windir")/Microsoft.NET/Framework64/v4.0.30319/csc.exe"
if [ ! -f "$csc" ]; then
  echo "Verificação Windows recusada: compilador csc.exe do .NET Framework x64 ausente em $csc." >&2
  exit 1
fi

set --
for source in native/windows/*.cs; do
  cp "$source" "$work/"
  set -- "$@" "$(to_windows "$work/${source##*/}")"
done
probe="$work/WindowsAudioProbe.exe"

# O cwd fica no disco do Windows, em subshell, para que o temporário possa ser removido.
if ! (cd "$work" && "$csc" /nologo /warnaserror+ /platform:x64 "/out:$(to_windows "$probe")" "$@"); then
  echo 'Verificação Windows recusada: a compilação de native/windows falhou.' >&2
  exit 1
fi
if ! (cd "$work" && "$probe" --self-test); then
  echo 'Verificação Windows recusada: o autoteste (--self-test) da sonda falhou.' >&2
  exit 1
fi
echo 'Verificação Windows aprovada: native/windows compilado com avisos como erros e autoteste aprovado.'
