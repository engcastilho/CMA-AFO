# HTML → Vídeo

Converte uma página HTML (arquivo do computador ou endereço da internet) em vídeo **MP4**, **WebM**, **MOV** ou **GIF**.

A página é aberta num navegador sem janela. O tempo dela fica congelado e avança um quadro de cada vez, com uma foto por quadro. Assim o vídeo sai liso, sem quadros perdidos, mesmo num computador lento.

Funciona com animações e transições CSS, Web Animations API, `canvas` com `requestAnimationFrame`, `setTimeout`/`setInterval`, `Date.now()`, animações SVG e `<video>` dentro da página.

## Aplicativo (com janela)

O jeito mais fácil: baixe o instalador na página de versões do repositório (**Releases → HTML para Vídeo**) e instale como qualquer programa.

| Sistema | Arquivo |
|---|---|
| Windows 10/11 | `HTML-para-Video-Instalador-…-Windows.exe` |
| Mac (Apple M1 ou mais novo) | `HTML-para-Video-…-Mac.dmg` |
| Linux | `HTML-para-Video-…-Linux.AppImage` |

No aplicativo:

1. Arraste o arquivo `.html` para a janela (ou digite um endereço da internet).
2. Escolha o tamanho (Full HD, HD, Vertical para Stories, Quadrado ou outro), a duração e o formato.
3. Clique em **Converter em vídeo**. No fim, o vídeo aparece numa prévia, com botões para abrir ou mostrar na pasta.

Em **Opções avançadas** ficam a nitidez (2× para telas Retina), a trilha de áudio, o fundo transparente e a gravação de um elemento só.

Os avisos de segurança na primeira vez são normais, porque o app não tem assinatura digital paga:

- **Windows:** "O Windows protegeu o computador" → *Mais informações* → *Executar assim mesmo*.
- **Mac:** *Ajustes do Sistema → Privacidade e Segurança* → *Abrir Mesmo Assim*.

### Como os instaladores são feitos

O GitHub Actions (`.github/workflows/html-para-video.yml`) monta os três instaladores, cada um no próprio sistema. Depois instala o app, grava um vídeo de teste e publica os arquivos em Releases. Isso acontece a cada mudança nesta pasta. Para lançar uma versão nova, aumente `version` no `package.json`.

Para montar no seu computador:

```bash
npm install
```

```bash
npm run instalador
```

O instalador do seu sistema aparece na pasta `dist/`. Para abrir o app sem instalar, use `npm run app`.

## Linha de comando

Além do app, há o programa de terminal `html-para-video.js`, bom para automatizar.

### Instalar

Precisa do [Node.js](https://nodejs.org) 18 ou mais novo. Nesta pasta, rode:

```bash
npm install
```

```bash
npx playwright install chromium
```

O ffmpeg vem junto (pacote `ffmpeg-static`). Se preferir usar o ffmpeg do sistema, ele também serve, ou aponte para outro com a variável `FFMPEG_PATH`.

### Usar

```bash
node html-para-video.js exemplo.html
```

Isso gera `video.mp4`, com 5 segundos, 1280×720 e 30 quadros por segundo.

#### Opções

| Opção | O que faz | Padrão |
|---|---|---|
| `-o, --saida` | Arquivo de saída. A extensão define o formato: `.mp4`, `.webm`, `.mov`, `.gif` | `video.mp4` |
| `-l, --largura` | Largura da tela, em pixels | `1280` |
| `-a, --altura` | Altura da tela, em pixels | `720` |
| `-d, --duracao` | Duração em segundos | `5` |
| `-f, --fps` | Quadros por segundo | `30` |
| `-e, --escala` | Densidade de pixels. `2` gera vídeo com o dobro do tamanho, mais nítido | `1` |
| `-q, --qualidade` | CRF do codificador; menor = melhor e maior (MP4 0–51, WebM 0–63) | `18` / `30` |
| `--seletor` | Grava só um elemento da página, ex.: `"#banner"` | página toda |
| `--audio` | Põe uma trilha de áudio (o vídeo termina no que acabar primeiro) | — |
| `--transparente` | Fundo transparente (só `.webm` e `.mov`) | — |
| `--espera` | Espera antes de começar, para fontes e imagens carregarem | `0.5` |
| `--tempo-real` | Não controla o relógio: grava no ritmo real | — |

#### Exemplos

Vídeo Full HD, 60 quadros por segundo, 8 segundos:

```bash
node html-para-video.js intro.html -o intro.mp4 -l 1920 -a 1080 --fps 60 -d 8
```

Story vertical (1080×1920) a partir de um site:

```bash
node html-para-video.js https://example.com -l 1080 -a 1920 -o story.mp4
```

Só um elemento da página, em GIF:

```bash
node html-para-video.js banner.html --seletor "#banner" -o banner.gif --fps 15
```

Título com fundo transparente, para usar num editor de vídeo:

```bash
node html-para-video.js titulo.html --transparente -o titulo.mov
```

Com música:

```bash
node html-para-video.js slides.html -d 30 --audio trilha.mp3 -o slides.mp4
```

## Dicas

- A página começa no instante zero quando a gravação começa. Animações com `animation-delay` e timers acontecem na hora certa do vídeo.
- Para animações aleatórias saírem sempre iguais, use um gerador com semente (veja `exemplo.html`).
- Se uma página não animar direito (por exemplo, depende de dados que chegam pela internet em tempo real), use `--tempo-real`. Nesse modo, quadros podem se repetir se o computador não der conta.
- O `<video>` dentro da página é posicionado quadro a quadro, mas o áudio dele não vai para o arquivo final. Use `--audio` para pôr som.

## Arquivos

| Arquivo | Função |
|---|---|
| `app/` | Aplicativo com janela (Electron): `main.js`, `conversor.js`, `preload.js` e a interface |
| `html-para-video.js` | Programa de linha de comando: abre a página, tira as fotos e chama o ffmpeg |
| `relogio-virtual.js` | Script injetado na página que congela e avança o tempo (usado pelos dois) |
| `ffmpeg.js` | Monta o vídeo com o ffmpeg (usado pelos dois) |
| `recursos/` | Ícone do aplicativo |
| `exemplo.html` | Página de teste com CSS, canvas, timer e transição |
