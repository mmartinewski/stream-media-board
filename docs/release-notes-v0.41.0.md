## Stream Media Board v0.41.0

### Destaques

- **Edição de vídeo instantânea:** ao editar um clipe de vídeo já salvo, o editor carrega imediatamente o MP4 local. O vídeo original não é mais baixado do YouTube toda vez que a edição é aberta.
- **Timeline limitada ao trecho salvo no modo rápido:** a edição rápida permite ajustar o início e o fim dentro do clipe já salvo, sem depender da internet.
- **Baixar original sob demanda:** quando o clipe tem um link do YouTube, aparece o botão **Load original from YouTube** na tela de edição. Ao clicar, o aplicativo baixa o vídeo completo, restaura a seleção para o intervalo originalmente salvo e permite ampliar o corte além do trecho salvo.
- **Tempos preservados:** ao salvar uma edição rápida, o corte é feito no MP4 local, mas `start_time` e `end_time` continuam nas coordenadas da fonte original. Isso mantém corretos os metadados e o intervalo ao recarregar o original do YouTube.
- **Crop e orientação preservados:** o corte de exibição e a orientação do clipe são mantidos ao carregar o original para edição.

### Observações

- Clipes sem link do YouTube continuam sendo editados localmente, limitados ao vídeo salvo.
- A edição de áudio não foi alterada nesta versão.

### Upgrade from v0.40.0

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). Não há migração de banco de dados.
