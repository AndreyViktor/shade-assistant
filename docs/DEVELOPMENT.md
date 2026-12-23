# Desenvolvimento

## Requisitos

- Node.js **26.0.0**, conforme `.nvmrc`, e npm.
- macOS e Xcode com Swift para compilar e validar código nativo. A versão mínima suportada do macOS ainda não foi definida.
- Na primeira instalação, acesso à rede para baixar dependências e o binário oficial do Electron.

## Instalar e executar

Com `nvm` instalado:

```bash
nvm use
npm ci --ignore-scripts
node node_modules/electron/install.js
npm run dev
```

O comando `npm ci --ignore-scripts` evita lifecycle scripts das dependências; o binário Electron é instalado explicitamente pelo comando seguinte. `npm run dev` inicia o servidor local em `127.0.0.1:5173`. Encerre com Ctrl+C.

No macOS, `npm run dev` primeiro compila o helper em `MeetingCopilotTranscriber.app`. O main pede acesso ao microfone quando o usuário inicia Apple Local com consentimento marcado; o helper também faz o preflight das fontes imediatamente antes da captura. **Em desenvolvimento unpackaged, o macOS pode atribuir o TCC ao Electron, Terminal/IDE responsável ou bundle auxiliar, conforme o caminho observado.** Autorize somente a entrada realmente mostrada em Ajustes do Sistema → Privacidade e Segurança e reabra o processo indicado quando o macOS exigir. Não use `tccutil`, remova Gatekeeper ou altere a assinatura para forçar um prompt. A assinatura ad hoc de desenvolvimento não comprova a identidade estável do futuro pacote; os critérios de distribuição estão no [ADR 0029](adr/0029-electron-native-security-baseline.md).

Para executar o build:

```bash
npm run build
npm start
```

Isso compila main, preload e renderer em `dist/` e abre o app compilado. Ainda não há instalador, assinatura ou pacote de distribuição.

## Qualidade

```bash
npm run lint
npm run format:check
npm run typecheck
npm test
npm run test:runner
npm run build
npm run verify
```

`npm run verify` agrega lint, formatação, TypeScript strict, testes Vitest, testes do runner Python e build. O teste gráfico do Electron é separado:

```bash
npm run test:smoke
```

Fora do macOS, `npm run verify:swift:task` confirma que não há mudança Swift desde `origin/main`; ele não testa Swift. No macOS, os gates Swift e o diagnóstico são:

```bash
npm run verify:swift
npm run test:helper
npm run probe:swift
```

`test:helper` reconstrói, assina e exercita lifecycle/protocolo sem iniciar captura. O diagnóstico consulta capacidades reais do sistema, mas não solicita TCC nem captura. Gates Swift exigem ferramentas Apple compatíveis. `npm run test:native-capture` é separado e só pode ser usado com autorização humana explícita, áudio sintético e sem registrar a transcrição. Registre resultados apenas quando executados de fato; testes sintéticos não comprovam captura ou STT real.

### Código nativo Windows

O gate Windows compila `native/windows` com o `csc.exe` do .NET Framework 4.x x64 (`/nologo /warnaserror+ /platform:x64`), num diretório temporário novo sob o `%TEMP%` do Windows, executa somente `--self-test` da sonda gerada e remove o temporário. Não abre áudio, rede nem modelo e não grava no checkout. Requer Windows com .NET Framework 4.x e, a partir do Linux, o WSL2 com interop ativo; no Windows nativo, roda no `sh` do Git for Windows.

```bash
npm run verify:windows
npm run verify:windows:task
```

`verify:windows` sempre compila e reprova sem acesso ao Windows. `verify:windows:task` roda a verificação completa quando há acesso; sem acesso, só passa se `native/windows` e `scripts/*windows*` não mudaram desde `origin/main`, e informa que nada Windows foi compilado. A sandbox dos agentes bloqueia o interop do WSL, então a execução real ocorre fora dela, pelo Runner ou por escalada. O autoteste não substitui o ensaio físico de T038/T108.

Nas etapas feature e release de entregas Windows, Vitest, build e smoke Electron rodam no próprio Windows, num checkout separado no disco do Windows, nunca no `node_modules` do WSL:

```powershell
git clone -c core.autocrlf=false <origem> C:\caminho\meeting-copilot
cd C:\caminho\meeting-copilot
npm ci
npm test
npm run build
npm run test:smoke
```

`core.autocrlf=false` mantém os finais LF exigidos pela formatação e pelos scripts `sh`. O `npm ci` no Windows instala os binários nativos do Windows, por isso o `node_modules` não é compartilhado com o WSL. As falhas conhecidas do Vitest no Windows nativo estão na [evidência da T038](evidence/tasks/T038.md#gates-gerais-no-windows) e continuam abertas.

## Segurança e estado

- Não inclua chaves, transcrições, áudio, screenshots, logs sensíveis ou `.env` no Git.
- `OPENAI_API_KEY` é aceita apenas no processo main em desenvolvimento não empacotado. Prefira o fluxo seguro de chave disponível no app; não cole segredos no renderer, em comandos registrados ou em IPC genérico.
- A demo funciona sem chave e não chama serviços pagos. Sugestões/screenshot via API e fallback remoto de STT exigem autorização e têm custos separados.
- Não habilite faturamento, faça push, conceda permissões administrativas ou altere segurança do macOS sem consentimento humano.
- Para revisar dependências, use `npm audit --json` com rede autorizada e compare a versão fixada do Electron com a stable suportada. Não coloque essa consulta de rede em `npm run verify`, que permanece offline e reproduzível.

### Chave OpenAI em desenvolvimento

Copie `.env.example` para `.env` e preencha `OPENAI_API_KEY`. Em desenvolvimento, a variável do terminal tem prioridade sobre `.env`, seguida da chave importada no cofre. O `.env` é texto simples, não deve ser compartilhado nem usar prefixos `VITE_`; a chave só é lida pelo processo main. Builds empacotados usam o cofre e ignoram `.env` e a variável do terminal.

## Documentação de trabalho

- [WORKFLOW.md](WORKFLOW.md): ciclo por papéis do Flexus, versão adotada e contingência.
- [ENGINEERING-STANDARDS.md](ENGINEERING-STANDARDS.md): fronteiras, padrões tecnológicos e gates locais.
- [TASKS.md](TASKS.md): estados, dependências e aceite; [PROGRESS.md](PROGRESS.md): snapshot atual.
- [PRD.md](PRD.md), [ARCHITECTURE.md](ARCHITECTURE.md) e [DECISIONS.md](DECISIONS.md): requisitos, desenho vigente e decisões.

Consulte evidências e ADRs apenas quando a tarefa exigir.
