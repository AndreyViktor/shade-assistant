# ADR 0040 — Rótulos de orador na demonstração offline

10 de dezembro de 2026 · T087

## Contexto

O áudio do sistema pode conter várias pessoas. A configuração avaliada na T086 excedeu os limites de erro, trocas de identidade e memória. A redistribuição dos pesos ainda exige esclarecimento. O usuário autorizou experimentar os rótulos e a associação de nomes com falas simuladas. [Resultados da avaliação](../evidence/tasks/T086.md)

## Decisão

O roteiro determinístico atribui a cada trecho da fonte `system` um valor opcional de `speaker`. Os valores `person-1` e `person-2` permitem que uma pessoa complete a frase da outra em trechos consecutivos. O valor `overlap` indica vozes simultâneas sem autoria individual. A ausência do campo mantém a indicação de origem do áudio.

O decoder de JSONL v1 aceita a extensão apenas quando o teste seleciona explicitamente o modo `speaker-demo`. Fixtures compartilhadas entre Swift e TypeScript exercitam a atribuição em falas parciais e finais do sistema. O helper Apple em uso emite eventos sem atribuição, e seu decoder padrão rejeita eventos enriquecidos. Ativar o campo em um helper distribuído exigirá tratar a compatibilidade com leitores anteriores, que rejeitam campos extras. [Contrato JSONL de base](0012-native-jsonl-protocol.md)

No IPC interno de sessão v15, o main, o preload e o renderer são distribuídos juntos. O campo é opcional nos trechos da DEMO. Somente uma demonstração em andamento ou pausada pode entregar um trecho com atribuição. Os nomes que a pessoa digita ficam em memória na interface durante essa sessão. [Roteiro da demonstração](../DEMO.md)

## Alternativas e consequências

Ativar o modelo em reuniões reais exigiria comprovar qualidade e desempenho no uso previsto e esclarecer a distribuição dos pesos. A simulação exercita a apresentação de uma troca de orador, uma sobreposição e um trecho sem atribuição. Os testes podem verificar a correção manual e a limpeza dos nomes, enquanto a identificação de pessoas a partir de áudio real continua pendente.
