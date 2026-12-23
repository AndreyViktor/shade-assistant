# Estado atual e handoff

Este arquivo guarda somente o estado vigente e uma seção por tarefa em andamento. Estados, dependências e aceite ficam em [TASKS.md](TASKS.md).

O backlog usa o [ciclo por papéis do Flexus](WORKFLOW.md) desde a [T107](evidence/T107.md). T110 está em andamento.

**Aguardando pessoa:** T102 requer Mac limpo e identidade Developer ID; T072 e T035 dependem dela. T100 requer autorização de captura e equipamento de áudio.

**Adiada por enquanto:** T038, por decisão do usuário. T039 depende dela. A implementação offline está concluída; a retomada requer T108, com duas fontes físicas independentes, e T110, o gate `verify-windows`. [Evidências](evidence/tasks/T038.md).

**Próximo passo:** concluir a T110 pelo ciclo por papéis. Depois, a seleção automática aponta T083, que precisa das saídas autorizadas do Perssua para concluir o aceite.

## T110 — Gate `verify-windows`

**Estado:** `IN_PROGRESS`, plano do technical planner registrado em [docs/handoffs/T110/2-technical_planner.json](handoffs/T110/2-technical_planner.json).

**Objetivo:** compilar `native/windows` com o `csc.exe` do Windows, com avisos como erros, e executar `--self-test` em diretório temporário no disco do Windows, a partir do WSL2 e do Windows nativo, sem abrir áudio, rede ou modelo.

**Plano:**

1. `scripts/verify-windows.sh`: detecta WSL2 com interop ou Windows nativo com o `sh` do Git for Windows, copia os `.cs` para um diretório temporário no disco do Windows, compila conforme a receita da [T038](evidence/tasks/T038.md#reprodução-offline), executa somente `--self-test` e remove o diretório. Sem acesso ao Windows, reprova.
2. `scripts/verify-windows-task.sh`: com acesso ao Windows, executa a verificação completa. Sem acesso, dispensa só quando `native/windows` e `scripts/*windows*` não mudaram desde o ancestral comum de `origin/main`, informando a dispensa; nos demais casos, reprova. Segue o padrão de `scripts/verify-swift-task.sh`.
3. Catálogo: `verify-windows-task` na etapa task e `verify-windows` em feature e release, sem perfil; scripts npm `verify:windows` e `verify:windows:task`.
4. Testes Vitest com executáveis falsos no `PATH`, no padrão de `tests/tooling/verifySwiftTask.test.ts`.
5. Documentar em `DEVELOPMENT.md` e `ENGINEERING-STANDARDS.md` o gate e como Vitest, build e smoke rodam no Windows em checkout e `node_modules` próprios. Registrar D028.
6. Evidência em `docs/evidence/T110.md`: execuções reais no WSL2 e no Windows nativo, uma reprovação por erro de compilação, outra por falha do autoteste, a execução pelo Runner e o comportamento da sandbox.

**Gates:** os da etapa task do runtime, mais o novo `verify-windows-task`.

**Bloqueios possíveis:** na sandbox do planner, o interop do WSL falhou (`UtilBindVsockAnyPort ... socket failed 1`), então as execuções reais exigem escalada ou o Runner. Com o gate no catálogo, as etapas feature e release passam a exigir Mac e Windows, e nenhum host único aprova as duas; a decisão sobre como executá-las cabe à pessoa responsável.

**Teste RED (tester):** [tests/tooling/verifyWindows.test.ts](../tests/tooling/verifyWindows.test.ts) cobre C1 a C6 com executáveis falsos. O gate `test` reprova só esse arquivo, com 18 falhas `AssertionError` (script ausente e catálogo sem as entradas). Handoff em [docs/handoffs/T110/3-tester.json](handoffs/T110/3-tester.json). Validação fora do repositório: uma implementação de referência descartável passa as 18; reprovam as mutações sem `/warnaserror+`, sem remoção do temporário, sem delegação com acesso, sem arquivos não rastreados, compilando do projeto em vez de cópias e seguindo após falha do csc. Copiar outros arquivos além de `.cs` para o temporário não é reprovado, e isso fica registrado como limite.

**Próximo passo:** o developer implementa `scripts/verify-windows.sh`, `scripts/verify-windows-task.sh`, as entradas do catálogo e os scripts npm. Mudanças nestes testes exigem justificativa em `test_changes` do handoff do developer.
