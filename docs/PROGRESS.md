# Estado atual e handoff

**2026-12-09 · T033 bloqueada.** Sessão Apple real local de 1.812 s passou com microfone e sistema, fala sintética, três pausas e cleanup; mock de 1.820 s e gates também passaram. Falta comprovar a reconexão limitada de RF13: T079 suspende novas tentativas até nova sessão. [Evidências e limites](evidence/tasks/T033.md).

**2026-12-09 · T086 concluída.** A configuração Core ML avaliada não atingiu as metas de DER, trocas e memória; T087 segue adiada e os termos de distribuição dos pesos permanecem por esclarecer. Reprodução, gates e limites do corpus sintético estão nas [evidências](evidence/tasks/T086.md).

**2026-12-09 · T070 concluída.** Diagnóstico privado com prévia e exportação local, contrato validado e testes offline. Verify passou, e os dois testes Electron passaram no build final em ambiente autorizado. [Evidências e limites](evidence/tasks/T070.md).

**2026-12-08 · T091 concluída.** O filtro por fonte para silêncio digital inicial reduziu inserções e WER na validação sintética, preservando as 12 hipóteses com fala. Gates Swift e npm passaram. A evidência não cobre ruído ambiente nem captura física; falhas em siglas e números permanecem. [Ensaio e limites](evidence/tasks/T091.md).

T083 continua sem resultados do comparador. T096 foi adiada a pedido do usuário; sua retomada depende dos arquivos de reuniões e da revisão descritos em [TASKS.md](TASKS.md).
