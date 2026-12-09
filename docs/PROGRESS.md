# Estado atual e handoff

**2026-12-09 · T028 em andamento, incompleta.** Consentimento visual opcional por sessão e revogação estão na UI, com smoke Electron sintético offline; o atalho segue desativado. Ainda implementar seleção de janela externa, IPC da prévia, revisão acessível com recorte/ocultação/cancelamento e limpeza no ciclo completo, testando pelos pontos reais. Investigar e comprovar o candidato de evento de liberação de atalho registrado sem monitoramento privilegiado. A ausência de participante limita apenas o aceite de compartilhamento, não essas implementações; não iniciar T029 nem enviar imagens. [Evidências e limites](evidence/tasks/T028.md).

**2026-12-09 · T033 concluída.** Soaks mock e Apple local preservados; recuperação de rede limitada por gesto manual na mesma sessão verificada em testes sintéticos offline. A falha/recuperação de rede real não foi ensaiada. [Evidências e limites](evidence/tasks/T033.md).

**2026-12-09 · T086 concluída.** A configuração Core ML avaliada não atingiu as metas de DER, trocas e memória; T087 segue adiada e os termos de distribuição dos pesos permanecem por esclarecer. Reprodução, gates e limites do corpus sintético estão nas [evidências](evidence/tasks/T086.md).

**2026-12-09 · T070 concluída.** Diagnóstico privado com prévia e exportação local, contrato validado e testes offline. Verify passou, e os dois testes Electron passaram no build final em ambiente autorizado. [Evidências e limites](evidence/tasks/T070.md).

**2026-12-08 · T091 concluída.** O filtro por fonte para silêncio digital inicial reduziu inserções e WER na validação sintética, preservando as 12 hipóteses com fala. Gates Swift e npm passaram. A evidência não cobre ruído ambiente nem captura física; falhas em siglas e números permanecem. [Ensaio e limites](evidence/tasks/T091.md).

T083 continua sem resultados do comparador. T096 foi adiada a pedido do usuário; sua retomada depende dos arquivos de reuniões e da revisão descritos em [TASKS.md](TASKS.md).
