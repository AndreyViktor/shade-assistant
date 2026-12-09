# Estado atual e handoff

**2026-12-09 · T028 bloqueada para aceite, incompleta.** Não há ambiente de compartilhamento com participante de teste. A sessão agora possui autorização visual efêmera e cancelamento, o main usa o transporte nativo, atalhos legados migram e a preparação consulta permissão; o gesto visual permanece desativado. Próxima sessão: concluir consentimento/revogação na UI, liberação segura de tecla, seleção de janela, revisão com recorte/ocultação/cancelamento e IPC da prévia; ensaiar a jornada completa e obter evidência de compartilhamento com participante. Essas implementações independem do participante. Não habilitar envio nem iniciar T029. [Evidências e limites](evidence/tasks/T028.md).

**2026-12-09 · T033 concluída.** Soaks mock e Apple local preservados; recuperação de rede limitada por gesto manual na mesma sessão verificada em testes sintéticos offline. A falha/recuperação de rede real não foi ensaiada. [Evidências e limites](evidence/tasks/T033.md).

**2026-12-09 · T086 concluída.** A configuração Core ML avaliada não atingiu as metas de DER, trocas e memória; T087 segue adiada e os termos de distribuição dos pesos permanecem por esclarecer. Reprodução, gates e limites do corpus sintético estão nas [evidências](evidence/tasks/T086.md).

**2026-12-09 · T070 concluída.** Diagnóstico privado com prévia e exportação local, contrato validado e testes offline. Verify passou, e os dois testes Electron passaram no build final em ambiente autorizado. [Evidências e limites](evidence/tasks/T070.md).

**2026-12-08 · T091 concluída.** O filtro por fonte para silêncio digital inicial reduziu inserções e WER na validação sintética, preservando as 12 hipóteses com fala. Gates Swift e npm passaram. A evidência não cobre ruído ambiente nem captura física; falhas em siglas e números permanecem. [Ensaio e limites](evidence/tasks/T091.md).

T083 continua sem resultados do comparador. T096 foi adiada a pedido do usuário; sua retomada depende dos arquivos de reuniões e da revisão descritos em [TASKS.md](TASKS.md).
