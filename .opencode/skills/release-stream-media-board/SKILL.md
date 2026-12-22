---
name: release-stream-media-board
description: >-
  Publica uma nova versão do Stream Media Board com consistência: escolhe o
  bump semver, escreve o changelog/release notes em docs/release-notes-vX.Y.Z.md,
  atualiza as versões, commita, envia ao GitHub, gera o instalador Windows
  (Inno Setup + shell Go) e publica a GitHub Release com o .exe e o .sha256.
  Use quando o usuário pedir para lançar/publicar versão, subir versão, fazer
  release, gerar instalador ou changelog, ou publicar no GitHub neste repositório.
---

# Stream Media Board — fluxo de release

Repositório: `https://github.com/mmartinewski/stream-media-board`

Execute os comandos na raiz do repositório `stream-media-board`.

## Como o projeto funciona

O projeto **não usa GitHub Actions** para gerar o instalador. O release é local no
Windows e usa dois scripts:

1. `scripts/release.mjs` (`npm run release`): faz o bump de versão nos `package.json`
   e no `package-lock.json`, escreve/valida as release notes, commita, envia o
   commit ao GitHub (antes de criar a tag), gera o instalador e publica a GitHub
   Release via `gh`.
2. `scripts/publish-release.mjs`: monta o instalador (`installer:win` ou
   `dist:signed` quando `SIGN_CERT_NAME` está definido), calcula o SHA256 e cria ou
   atualiza o release `vX.Y.Z` com:
   - `StreamMediaBoard-Setup-X.Y.Z.exe`
   - `StreamMediaBoard-Setup-X.Y.Z.exe.sha256`

O changelog oficial fica em **`docs/release-notes-vX.Y.Z.md`** e também vira o
corpo da GitHub Release. Não existe `CHANGELOG.md` na raiz; não invente um.

## Regras críticas (auto-update e consistência)

O app instalado tem auto-updater próprio (`shell/updater.go`) que consulta
`GET /repos/mmartinewski/stream-media-board/releases/latest`.

- **Nunca use `--draft` (nem prerelease)** em release real: o endpoint
  `/releases/latest` ignora drafts/prereleases e a atualização não chega aos apps.
- A tag tem que ser exatamente `vMAJOR.MINOR.PATCH`.
- O asset do instalador tem que se chamar exatamente
  `StreamMediaBoard-Setup-X.Y.Z.exe`, acompanhado do `.sha256`.
- Commite as mudanças de código antes do release: o `release.mjs` exige árvore
  limpa (sem arquivos rastreados modificados) para fazer bump + commit.
- Deixe o `release.mjs` fazer o push **antes** do publish para a tag apontar para
  o commit do release (não para o commit anterior do `main`).
- Não edite à mão só um dos arquivos de versão; o script atualiza todos juntos:
  `package.json`, `frontend/package.json`, `backend/package.json` e as 4 entradas
  de versão do `package-lock.json`.
- Não commite logs/artefatos locais (`build*.txt`, `stage*.txt`, `installer/Output/`,
  `dist-shell/`, `runtime/`, `bin/*.exe` etc. — já estão no `.gitignore`).

## Pré-requisitos

- Windows com **Inno Setup 6** (`ISCC.exe`) e **Go** instalados
- Node.js >= 20 e dependências instaladas (`npm install`)
- GitHub CLI autenticado (`gh auth status`)
- Branch `main` com acesso de push em `origin`
- Binários/runtime disponíveis (o staging baixa `ffmpeg`/`yt-dlp`/`node.exe` se faltarem)
- Opcional para build assinado: certificado configurado e `SIGN_CERT_NAME` definido
  (ex.: `$env:SIGN_CERT_NAME = "Stream Media Board"`)

## Passo a passo

### 1. Pré-flight

```powershell
git status --short
git branch --show-current
gh auth status
```

Se houver arquivos rastreados modificados, resolva/commite antes de continuar.
Confirme que está na `main` e que o remoto está acessível.

### 2. Decidir a nova versão

Leia a versão atual em `package.json` e o diff desde a última tag (`git log`).
Use semver:

- `patch`: correções de bug e ajustes pequenos
- `minor`: novas funcionalidades compatíveis
- `major`: mudanças incompatíveis

Em dúvida, confirme o tipo de bump com o usuário antes de publicar.

### 3. Escrever o changelog/release notes

Crie `docs/release-notes-vX.Y.Z.md` antes do release (ou passe `--notes`).
Use o padrão dos arquivos recentes em `docs/release-notes-v*.md`:

```markdown
## Stream Media Board vX.Y.Z

### Destaques

- Resumo voltado ao usuário do que mudou (em português, como nos releases recentes).

### Correções

- Correções relevantes.

### Upgrade from vX.Y.(Z-1)

Instale o setup desta versão (ou use **Check for Updates**). Descreva migrações
de banco/configuração apenas se existirem.
```

Resuma mudanças reais do diff desde o último release; não copie mensagens de
commit cruas nem invente funcionalidades.

### 4. Executar o release completo

```powershell
npm run release -- --bump patch --message "Release vX.Y.Z: resumo curto."
```

Ou com versão explícita:

```powershell
npm run release -- --version X.Y.Z --message "Release vX.Y.Z: resumo curto."
```

O script irá:

1. validar árvore limpa;
2. atualizar versões nos 4 locais;
3. commitar arquivos de versão + `docs/release-notes-vX.Y.Z.md`;
4. fazer `git push origin main`;
5. gerar o instalador e o `.sha256`;
6. criar/atualizar a GitHub Release `vX.Y.Z` com as notas do arquivo;
7. imprimir a URL do release.

Flags disponíveis: `--bump patch|minor|major`, `--version X.Y.Z`, `--message`,
`--notes-file`, `--notes`, `--skip-build`, `--publish-only`, `--no-push`.
Evite `--no-push` e `--draft` em release real.

### 5. Reaproveitar versão já commitada (recuperação / publish-only)

Se a versão e as release notes já estão commitadas e enviadas, e você só precisa
gerar o instalador e publicar/reenviar o release da versão atual:

```powershell
npm run release -- --publish-only
```

Se o instalador da versão já existe em `installer/Output/`, pode usar
`--skip-build` para evitar rebuild. Isso é útil para recuperar uma falha de upload
sem fazer um novo bump.

### 6. Validar o resultado

```powershell
gh release view vX.Y.Z --repo mmartinewski/stream-media-board --json tagName,isDraft,isPrerelease,assets,url,publishedAt
git fetch --tags
git show vX.Y.Z:package.json
git status --short
```

Confirme:

- release **não** é draft nem prerelease;
- assets `StreamMediaBoard-Setup-X.Y.Z.exe` e `StreamMediaBoard-Setup-X.Y.Z.exe.sha256`
  presentes;
- tag `vX.Y.Z` aponta para o commit do release (que contém `"version": "X.Y.Z"`);
- `git status --short` limpo.

## Recuperação de falhas

- **Falha no build depois do commit/push:** corrija o código, commite a correção e
  rode `npm run release -- --publish-only` (mantém a versão já commitada) ou
  `--skip-build` se o instalador já estiver gerado.
- **Falha no upload depois do instalador gerado:** rode novamente
  `npm run release -- --publish-only --skip-build`; o `publish-release.mjs` usa
  `--clobber` para substituir assets do release existente.
- **Nunca** publique manualmente com `gh release create/upload` sem antes garantir
  que o commit do bump já está no `origin` e que o `.sha256` foi enviado.

## Referências no repositório

- `scripts/release.mjs` — fluxo completo
- `scripts/publish-release.mjs` — build/upload do instalador e release
- `scripts/build-installer-inno.mjs` — staging + Inno Setup
- `scripts/stage-windows-dist.mjs` — build frontend/backend/shell e versão embutida
- `docs/auto-update.md` — requisitos do auto-updater
- `docs/next-release.md` — checklist legado
- `.cursor/skills/release-stream-media-board/SKILL.md` — espelho para Cursor
