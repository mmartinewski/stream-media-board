## Stream Media Board v0.39.0

### Destaques

- **Novo editor de vídeo instantâneo:** reproduzir, pausar, fazer loop, arrastar o playhead e ajustar o início e o fim do clipe usam o mesmo vídeo já carregado. O preview não recarrega o arquivo nem executa FFmpeg a cada interação.
- **Controles de reprodução:** o editor ganhou botões de play/pause, frame anterior/próximo, ir para o início/fim da seleção e loop.
- **Atalhos de teclado:** com o editor em foco, use `Espaço` para play/pause, `←/→` para avançar ou voltar 1 segundo, `Shift+←/→` para um frame, `Home/End` para os limites da seleção e `L` para o loop. Os atalhos não interferem nos campos de texto do formulário.
- **Cortes mais previsíveis:** o fim do clipe continua exclusivo, e o player mostra apenas frames incluídos na seleção. O loop e a parada no final respeitam esse limite.
- **Passo de frame baseado no arquivo real:** o backend passa a informar o fps e a contagem real de frames do vídeo. Isso mantém o contador e o avanço de um frame corretos mesmo quando o áudio dura mais que a faixa de vídeo.
- **Thumbnail pelo frame atual:** o botão **Use current video frame** continua capturando o frame visível para definir o thumbnail, agora aguardando o frame realmente ser apresentado após uma busca. O preview, o recorte e o salvamento do thumbnail seguem o fluxo existente.

### Observações

- O preview de áudio e a exportação final do clipe com FFmpeg não foram alterados. O arquivo salvo continua sendo gerado pelo backend com o intervalo selecionado.

### Upgrade from v0.38.0

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). Não há migração de banco de dados.
