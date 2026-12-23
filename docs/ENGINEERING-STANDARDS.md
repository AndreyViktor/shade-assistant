# Padrões e gates — Meeting Copilot

A [metodologia do Flexus](../../../flexus-runtime/methodology/ENGINEERING-STANDARDS.md) cobre composição, dependências, validação de fronteiras, testes ligados a riscos, evidência e ADRs. O Runner executa os gates do [catálogo do projeto](../quality-gates/project.json). Este arquivo guarda o que é local: fronteiras, padrões tecnológicos, escolha dos gates e autorizações. Os comandos reproduzíveis estão em [DEVELOPMENT.md](DEVELOPMENT.md).

## 1. Fronteiras do produto

O desktop é um monólito modular. `core` não conhece Electron, React, Swift ou OpenAI; `infrastructure` implementa contratos; `main` compõe os módulos, controla sessão, cofre, permissões e chamadas externas; `preload` expõe apenas a API limitada; `renderer` contém apresentação e não lê arquivos, Node ou segredos. O helper Swift próprio conversa com Electron somente por JSONL versionado e validado. Consulte [ARCHITECTURE.md](ARCHITECTURE.md) para o desenho vigente e [ADRs](adr/) para mudanças de fronteira.

Mantenha um contrato para estados, eventos e configuração; estado derivado é calculado. A interface de STT permite Apple Local, mock e fallback remoto autorizado sem condicionais espalhadas. Não crie providers, camadas ou bibliotecas sem caso de uso. Não adote microserviços, filas, CQRS, ORM, Redux/Zustand ou UI kit grande sem evidência de necessidade. Medir CPU, memória e latência antes de otimizar.

## 2. Perfis tecnológicos locais

- **TypeScript:** `strict`, `noUncheckedIndexedAccess` e `useUnknownInCatchVariables` conforme os tsconfigs. Não introduzir `any`, `@ts-ignore`, `eslint-disable` ou non-null assertion sem justificativa local. Validar `unknown` nas fronteiras. Usar nomes `PascalCase` para tipos/componentes, `camelCase` para funções/valores, `useX` para hooks e nomes de arquivo coerentes com o export principal.
- **React:** organizar por feature; manter lógica de negócio fora dos componentes, efeitos canceláveis e estado mínimo. Testar controles, foco, erros e acessibilidade com React Testing Library. O renderer não chama OpenAI nem acessa Node/arquivos diretamente.
- **Electron:** manter `contextIsolation`, `webSecurity` e IPC restrito/validado; desativar `nodeIntegration`. Main e preload devem rejeitar dados inválidos, eventos atrasados e versões incompatíveis. Segredos ficam no main/cofre do SO; logs e erros visíveis não contêm chave, stack sensível ou fala. Testes de bridge usam helper falso, mas não substituem ensaio Apple real.
- **Swift:** tipos `UpperCamelCase`, membros `lowerCamelCase`, concorrência com `async/await`, isolamento e cancelamento explícitos. Pausa/stop/quit liberam streams e processos. Testar serialização, estados e cancelamento com Swift Package Manager; captura, reconhecimento e TCC requerem Mac compatível e evidência separada. SwiftLint/SwiftFormat só se forem instalados e versionados com autorização; não alegar execução onde não há ferramenta.
- **Ferramentas:** npm com um `package-lock.json`; ESLint/React Hooks, Prettier, `tsc --noEmit`, Vitest/RTL e smoke Electron. CI não substitui gates locais. Dependências devem ter finalidade e versão reprodutível; não ativar scripts de instalação inseguros. Não suavizar regras para fazer um gate passar.

## 3. Testes e contratos específicos

- **Core:** cobrir transições de sessão, cooldown/trigger, dedupe, ordenação, orçamento, cancelamento e falhas. Alvo de cobertura inicial **≥ 80% em `core`** quando houver relatório representativo; a métrica não substitui testes de fluxos críticos.
- **IPC/JSONL:** validar versão, schema, tamanho, mensagens inválidas, duplicadas/reordenadas, saída incompleta, timeout e erros. Mudança de contrato exige schema, teste de compatibilidade e consumidor adaptado na mesma tarefa.
- **Electron e React:** testar helper falso, limpeza sem processo órfão, ausência de credencial no renderer, eventos tardios, controles acessíveis e jornada DEMO offline com rede bloqueada.
- **Swift:** testar protocolo/cancelamento offline; distinguir isso dos ensaios reais de mic, áudio do sistema, Speech e permissões no Mac.
- **OpenAI:** mock determinístico no gate local; chamada real só com consentimento, chave segura, rede e custo autorizados. `verify` não faz chamadas pagas.
- **Privacidade:** testar revogação de consentimento, pausa/stop, limpeza, logs sem conteúdo sensível e ausência de rede na DEMO. Resultados simulados devem ser rotulados.

## 4. Gates por tipo de mudança

`npm run verify` agrega lint, formatação, typecheck, Vitest, testes Python do Runner e build. É o gate geral para mudanças no repositório, inclusive documentação quando o verificador de formato a inclui. Para alteração apenas documental, `npm run format:check`, `npm run test:runner`, links locais e `git diff --check` bastam se nenhum contrato executável mudar. Registre explicitamente o escopo dos gates executados.

Mudanças no helper/macOS exigem `npm run verify:swift` e, quando tocar seu lifecycle/protocolo, `npm run test:helper`. Mudanças visuais ou de jornada exigem smoke Electron e inspeção adequada. Captura real, permissões, modelos e API paga exigem autorização e ambiente; não trate mocks como aceite físico. Consulte os comandos e requisitos em [DEVELOPMENT.md](DEVELOPMENT.md).

No ciclo por papéis, o Runner executa os gates sobre o commit, inclusive os de Swift, fora da sandbox do agente. A etapa task roda os componentes do `verify` e o `verify:swift:task`. No macOS, ele equivale ao `verify:swift`. Fora do macOS, só passa se `native/macos` e os scripts Swift não mudaram desde `origin/main`, e informa que nenhum teste Swift foi executado; essa dispensa não comprova o Swift. Mudanças em `native/windows` exigem `npm run verify:windows`, que compila com avisos como erros e executa o autoteste no Windows. A etapa task roda também o `verify:windows:task`: com acesso ao Windows (WSL2 com interop ou Git for Windows), equivale ao `verify:windows`; sem acesso, só passa se `native/windows` e os scripts do gate não mudaram desde `origin/main`, e informa que nada Windows foi compilado. As demais etapas não têm dispensa: as etapas feature e release rodam `verify`, `verify:swift`, `verify:windows`, `test:helper` e `test:smoke`, e nenhum host único cobre hoje Swift e Windows juntos ([D028](DECISIONS.md)). Em entregas Windows, Vitest, build e smoke também rodam no Windows, em checkout e `node_modules` próprios, conforme [DEVELOPMENT.md](DEVELOPMENT.md#código-nativo-windows). O ciclo de tarefa não executa essas duas últimas etapas: quando a mudança exigir `test:helper` ou smoke, rode-os e registre o resultado na evidência. A sessão roda só os testes afetados. Fora do ciclo, a sessão executa os gates aplicáveis. Uma mudança no catálogo precisa manter esta seção correta.

## 5. Critério de conclusão

Uma tarefa só é `DONE` quando seu aceite em [TASKS.md](TASKS.md) e os gates aplicáveis forem comprovados. A implementação deve respeitar as fronteiras, ter testes da lógica/contrato alterado e não suprimir erros relevantes. Registre resultados e limites em `docs/evidence/Txxx.md`, ligado na linha do backlog por um link com o texto `Evidências`, que o Runner confere. [PROGRESS.md](PROGRESS.md) contém apenas o estado vigente e as tarefas em andamento; a seção de uma tarefa concluída vai para `docs/history/progress/Txxx.md`. Mudança arquitetural relevante usa ADR. Não apague testes nem desabilite regras para contornar falha; bloqueios de hardware/serviço não viram aprovação por simulação.

## 6. Commits assinados

A pessoa responsável autorizou as sessões a preparar com `git add` os arquivos da tarefa e a criar commits locais assinados com `git commit`. A autorização cobre o uso, pelo próprio Git, da chave SSH configurada. Não leia nem copie a chave e não desative a assinatura. Se a sandbox impedir o acesso, peça a escalada pelo mecanismo normal; uma recusa encerra a sessão. Push continua exigindo autorização específica.
