## Stream Media Board v0.40.0

### Destaques

- **Corte de exibição para vídeos:** o editor de vídeo ganhou o modo **Crop display**, para remover barras laterais, superior ou inferior sem alterar o arquivo MP4. O corte é salvo como metadado do clipe e aplicado apenas no preview e no overlay.
- **Edição visual estilo OBS:** ao ativar o modo de corte, o frame completo continua visível e as áreas fora do retângulo ficam cobertas por uma máscara com faixa diagonal. É possível arrastar as oito alças (cantos e laterais), mover o retângulo e usar **Reset** e **Done**.
- **Preview fiel ao overlay:** depois de **Done**, o player mostra somente a área que será exibida, com a indicação das dimensões visíveis resultantes.
- **Layout adaptado à área visível:** no modo **Stage**, o slot passa a usar a proporção do vídeo já cortado, sem reservar espaço para as barras removidas. Tela cheia e modos legados usam o mesmo corte com preenchimento `cover`.
- **Orientação automática:** quando o corte muda a proporção de paisagem para retrato ou vice-versa, a orientação do clipe é atualizada para acompanhar a área visível.
- **Thumbnail independente:** a captura do frame atual continua usando o frame original; o recorte do thumbnail segue sendo configurado separadamente.

### Compatibilidade

- O corte é opcional e não destrutivo: o vídeo salvo, o trim e a exportação com FFmpeg permanecem iguais.
- A nova coluna `video_crop_meta` é anulável e não faz backfill. Clipes já cadastrados continuam sem corte e são exibidos exatamente como antes.
- Em edições feitas por versões antigas do cliente, a ausência do campo preserva o corte existente. O novo editor envia o campo vazio apenas quando o corte é removido explicitamente.
- O overlay novo ignora o corte quando o backend ainda não envia o metadado, e overlays antigos ignoram o campo adicional.

### Observação

- Depois de atualizar, atualize/recarregue as fontes de browser já abertas no OBS ou Streamlabs para carregar o novo código do overlay.

### Upgrade from v0.39.0

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). A migração adiciona apenas a coluna opcional de corte; nenhum clipe existente é alterado.
