## Stream Media Board v0.44.0

### Destaques

- **Editor de áudio instantâneo:** o preview dos clipes de áudio agora roda direto no áudio carregado, sem recodificar nem chamar o FFmpeg a cada play ou ajuste de corte. Play/pause, loop, avanço de 1 s, início/fim da seleção e movimentação do playhead ficam imediatos.
- **Cortes mais fáceis no waveform:** os handles de início e fim podem ser arrastados diretamente na forma de onda, o playhead pode ser clicado/arrastado dentro da seleção e o editor ganhou controles de reprodução e atalhos de teclado (`Espaço`, `←/→`, `Shift+←/→`, `Home/End`, `L`).
- **Carregamento mais rápido:** o waveform é decodificado uma única vez em taxa reduzida e fica em cache. Abrir a edição de um clipe de áudio salvo usa imediatamente o MP3 local; para clipes do YouTube, o original só é baixado ao clicar em **Load original from YouTube**.
- **Correção ao editar áudio salvo:** o corte local agora envia `cut_start_time`/`cut_end_time`, mantendo os tempos originais corretamente no banco e evitando erros/deslocamentos ao editar um trecho já cortado.

### Cue sound para OBS

- **Novo som de notificação:** uma página invisível em `/overlay/cue` toca um “ding” quando um clipe de **vídeo, imagem ou GIF** é acionado (áudio não dispara), incluindo clipes do dashboard/painel, buscas de mídia/GIFs e alertas.
- **Som padrão ou personalizado:** ding embutido no app e opção de importar um som próprio (MP3, WAV, OGG, M4A, AAC, OPUS ou WebM, até 5 MB), com volume ajustável de 0 a 100 aplicado ao vivo na página do OBS.
- **Tela de configuração:** novo item **Cue sound** no menu com URL pronta para copiar no OBS, botões de teste local e de envio ao OBS, indicador de sources conectados e instruções de monitoramento.
- **Sem vazar para a audiência:** a página foi feita para um Browser Source separado com **Control audio via OBS** e **Audio Monitoring = Monitor Only (mute output)**, fora das tracks da live/gravação.

### Melhorias

- O corte de MP3 no FFmpeg usa busca rápida (`-ss` antes de `-i`), acelerando também a exportação final do clipe.
- Respostas de áudio/vídeo do staging recebem cache HTTP para reutilização entre waveform e player.

### Upgrade from v0.43.0

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). Não há migração de banco de dados. Para usar o cue sound, adicione um novo Browser Source no OBS apontando para `http://localhost:3847/overlay/cue` e configure o monitoramento apenas no seu fone.
