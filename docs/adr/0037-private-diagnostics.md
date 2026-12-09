# ADR 0037 — Diagnóstico privado pré-visualizado

Data: 2026-12-09. Escopo: T070.

## Contexto

Suporte local precisa de informações de ambiente sem expor conteúdo de reunião, credenciais ou caminhos. Assinaturas e fuses de desenvolvimento não demonstram que um pacote está pronto para distribuição.

## Decisão

- O processo principal coleta sob demanda versões numéricas, estados de prontidão, preferências de opções fechadas, fase/modo e último código retornado por falha do IPC de sessão desde a abertura da janela, estado limitado de assinatura e fuses. Não coleta fala, áudio, contexto, imagens, chave, caminhos, identidade textual do helper nem erro bruto. `0` representa versão fora do formato permitido. O último código pode ser antigo ou corresponder a pedido inválido e não é histórico de falhas do provider.
- O contrato de diagnóstico v1 usa ações e respostas estritas; o preload e o main validam as fronteiras. O main valida o relatório antes de guardar ou retornar a prévia. A exportação exige prévia válida, gesto de salvar e escolha explícita no diálogo nativo; grava exatamente a prévia como JSON privado. Cancelamento não grava. Não há envio automático. Reload, falha do renderer e fechamento invalidam a prévia, inclusive operações de coleta ou diálogo pendentes.
- A prontidão usa o helper em modo sem captura. O estado de áudio do sistema pode ser ambíguo. A assinatura do app é apenas `codesign --verify --strict` do executável corrente, inclusive assinatura ad hoc; o campo do helper é metadado relatado por ele, não uma verificação independente. Os fuses são lidos do framework Electron no macOS ou executável em outras plataformas; wire inválido, divergente ou indisponível resulta em `unavailable`.

## Alternativas e consequências

Logs, erros brutos e exportação automática foram rejeitados por ampliarem exposição e retenção. A prévia pode ficar desatualizada após sua geração; salva-se o conteúdo revisado, não um novo snapshot. A leitura de fuses e a verificação local não substituem auditoria de assinatura do bundle, código aninhado, Developer ID, notarização, integridade ASAR ou pacote distribuível; esses gates permanecem em T034/T072. Evidências e limites em [T070](../evidence/tasks/T070.md).
