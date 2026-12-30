## Stream Media Board v0.46.0

### Destaques

- **Content panels:** nova área no menu **Overlays** para cadastrar telas persistentes de OBS — fundo personalizado + textos animados — e trocar o conteúdo exibido em cada uma sem alterar o Browser Source.
- **Content library:** conteúdos reutilizáveis cadastrados separadamente, com duplicação, imagem de fundo e camadas de texto independentes.
- **Integração com Twitch presets:** cada preset pode escolher qual conteúdo cada Content panel deve exibir ao ser aplicado. Painéis sem escolha usam o conteúdo padrão; se a atualização da Twitch falhar, nenhum painel é alterado.
- **Editor visual completo:** animações, fontes do Google Fonts, sombra configurável, posicionamento por arraste ou teclado, guias e snapping.

### Content panels e Content library

- Novo overlay dedicado por painel em `/overlay/panel/<chave>`, com URL fixa, copiável e estável mesmo ao renomear o painel. Um painel equivale a um Browser Source em OBS, em 1920×1080.
- Cada painel tem conteúdo padrão, conteúdo atual, origem da última alteração, indicador de sources conectados, ação **Show now**, **Restore default content** e **Open**.
- Atualizações chegam em tempo real via SSE; quem abrir o overlay depois recebe o estado persistido no servidor. Sem conteúdo, o overlay fica transparente.
- A lista de conteúdos mostra prévia, quantidade de camadas, duplicação no servidor (incluindo o arquivo de fundo) e exclusão com confirmação.
- O editor trabalha em canvas 16:9 de referência 1920×1080, com upload de JPEG/PNG/WebP até 10 MB.

### Editor de conteúdo

- Camadas de texto independentes com efeitos **Static**, **Drop**, **Typewriter** e **Slam**, além de duração do ciclo e intervalo entre letras.
- Fonte, tamanho, cor, negrito, itálico, sublinhado, riscado e sombra configurável por camada: cor, opacidade, deslocamento X/Y e desfoque, reproduzindo efeitos como `3px 3px 3px #ffffff` sem CSS extra no OBS.
- Qualquer família do **Google Fonts** pode ser carregada pelo nome; os arquivos ficam em cache local e continuam funcionando offline nas próximas exibições.
- Posição X/Y em pixels do canvas; campos de posição e âncora, além de arraste direto no preview.
- Setas do teclado movem a camada selecionada em 1 px; `Shift` + seta move 10 px.
- Guias de centro, terços e margem segura de 96 px em todos os lados, com controles **Guides** e **Snap**.
- Guias inteligentes entre camadas com encaixe em bordas e centros durante o arraste; `Alt` desliga o snap temporariamente. Guias e snapping aparecem somente no editor.

### Twitch presets

- Nova seção **Content panels** no editor do preset, com seleção de conteúdo por painel.
- Aplicar o preset atualiza primeiro a Twitch; só depois os painéis são resolvidos e os overlays são notificados.
- Todo painel é resolvido na aplicação: mapeamento explícito do preset ou conteúdo padrão do painel.
- Duplicar um preset copia os vínculos de Content panels.
- Seletores de conteúdo pesquisáveis por nome, sem diferenciar acentos, com busca focada ao abrir, navegação por teclado e menu em portal.

### Correções e melhorias

- **Cópia para o clipboard:** URLs de overlay agora usam fallback compatível com acesso HTTP fora de localhost, funcionando também por IP da rede. Correção aplicada em Content panels, formulário de clipes, Layout areas e Cue sound.
- O item **Panels** da navegação passou a se chamar **Control panels**, diferenciando-o dos novos **Content panels**.
- Novo componente compartilhado `ShortFormDialog` para formulários curtos e `SearchableSelect` para seletores pesquisáveis.

### Upgrade from v0.45.1

Instale o setup desta versão (ou use **Check for Updates** na bandeja do aplicativo). A migração de banco é aditiva: cria as tabelas de conteúdos, painéis, fontes e vínculos com presets, sem alterar os dados existentes.
