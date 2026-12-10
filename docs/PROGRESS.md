# Estado atual e handoff

**2026-12-10 · T087 pronta para retomada pelo runner.** A primeira sessão do CLI atingiu o limite de uso. O commit intermediário preserva os contratos Swift/TS, a demonstração e os testes. O usuário pediu continuar com GPT-6.1 Sol. O gate Swift passou com 65 testes e build release. Em Electron, o botão Retomar ficou fora da área visível na janela de 640 × 480 com zoom de 200% em `demo-navigation.spec.ts`. Investigar esse caso, repetir os três smokes de DEMO (`demo`, `demo-navigation` e `demo-regression`) no build atualizado, concluir `npm run verify` com Node 26 e registrar resultados e limites no backlog, roadmap e [evidências](evidence/tasks/T087.md).

**2026-12-10 · T038 bloqueada.** Ambiente disponível é macOS e não há implementação Windows executável nem acesso informado a Windows. Disponibilizar máquina Windows com mic e saída e autorizar captura e eventual download do modelo; então implementar e medir a POC. Nenhum critério de captura ou desempenho foi demonstrado. [Verificações e retomada](evidence/tasks/T038.md).

**2026-12-10 · T037 concluída como desenho.** Contratos tipados e matriz de testes Windows definidos sem alterar o MVP Mac; `npm run verify` passou. A configuração ainda precisa de transporte seguro e implementação; T038 requer máquina Windows e autorizações aplicáveis para POC, modelo e captura. [Desenho e limites](evidence/tasks/T037.md).

**2026-12-10 · T036 concluída como pesquisa documental.** WASAPI e `whisper.cpp` são candidatos fundamentados; permissões, modelos e alternativas têm limites registrados. `verify` passou com Node 26. Nenhuma captura, download de modelo ou medição Windows ocorreu. [Fontes, gates e limites](evidence/tasks/T036.md).

**2026-12-10 · Sequência Windows liberada.** O usuário solicitou T036–T039 pelo runner, em ordem de dependências e em paralelo à distribuição macOS. A POC requer Windows; custos, permissões privilegiadas e downloads de modelos seguem sujeitos às autorizações aplicáveis. [Backlog](TASKS.md).

**2026-12-09 · T034 concluída no escopo local.** Pacote ad hoc abre e consulta prontidão com helper real neste Mac. T102 aguarda Mac limpo e identidade para distribuição e ensaios TCC; T035 e T072 dependem da continuação. [Evidências e limites](evidence/tasks/T034.md).

**2026-12-09 · T101 concluída.** Runner orienta divisão com critérios preservados e permite seguir com tarefas independentes após espera humana registrada, commit e árvore limpa; bloqueios técnicos continuam interrompendo. 26 testes do runner aprovados. A qualidade da divisão e das evidências depende de revisão. [Fluxo e limites](WORKFLOW.md#4-quando-uma-tarefa-falha).

**2026-12-09 · T084 concluída no escopo de instrumentação.** Captura simultânea experimental, alinhamento e avaliação por fonte preparados e testados offline. A nova T100 reúne calibração, métricas e ensaios físicos; T085 depende de seus resultados. Nenhuma rota foi aprovada. [Evidências e limites](evidence/tasks/T084.md).

**2026-12-09 · T028 adiada pelo usuário.** A implementação e os testes offline estão preservados; a imagem é descartada localmente e T029 não foi iniciada. Faltam ensaios de teclas físicas e perspectiva de participante, além de confirmar a janela de teclado em apps com múltiplas janelas. Retomar o aceite em sessão dedicada. [Evidências e retomada](evidence/tasks/T028.md).

**2026-12-09 · T033 concluída.** Soaks mock e Apple local preservados; recuperação de rede limitada por gesto manual na mesma sessão verificada em testes sintéticos offline. A falha/recuperação de rede real não foi ensaiada. [Evidências e limites](evidence/tasks/T033.md).

**2026-12-09 · T086 concluída.** A configuração Core ML avaliada excedeu as metas de DER, trocas e memória. Os termos de distribuição dos pesos permanecem por esclarecer. Reprodução, gates e limites do corpus sintético estão nas [evidências](evidence/tasks/T086.md).

**2026-12-09 · T070 concluída.** Diagnóstico privado com prévia e exportação local, contrato validado e testes offline. Verify passou, e os dois testes Electron passaram no build final em ambiente autorizado. [Evidências e limites](evidence/tasks/T070.md).

**2026-12-08 · T091 concluída.** O filtro por fonte para silêncio digital inicial reduziu inserções e WER na validação sintética, preservando as 12 hipóteses com fala. Gates Swift e npm passaram. A evidência não cobre ruído ambiente nem captura física; falhas em siglas e números permanecem. [Ensaio e limites](evidence/tasks/T091.md).

T083 continua sem resultados do comparador. T096 foi adiada a pedido do usuário; sua retomada depende dos arquivos de reuniões e da revisão descritos em [TASKS.md](TASKS.md).
