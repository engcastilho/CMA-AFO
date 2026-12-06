#!/usr/bin/env node
// Conversor de HTML em vídeo.
//
// Abre a página num navegador sem janela (Chromium, via Playwright), controla o
// relógio dela e tira uma foto por quadro. As fotos vão direto para o ffmpeg,
// que monta o vídeo em MP4, WebM, MOV ou GIF.
//
// Uso: node html-para-video.js <arquivo.html | endereço> [opções]
// Veja --ajuda para a lista de opções.

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');
const { pathToFileURL } = require('node:url');
const { validarFormato, iniciarFfmpeg } = require('./ffmpeg');

const AJUDA = `
Conversor de HTML em vídeo

Uso:
  node html-para-video.js <arquivo.html | https://endereço> [opções]

Opções:
  -o, --saida <arquivo>     Arquivo de saída. A extensão define o formato:
                            .mp4 (padrão), .webm, .mov ou .gif   [video.mp4]
  -l, --largura <px>        Largura da tela                       [1280]
  -a, --altura <px>         Altura da tela                        [720]
  -d, --duracao <seg>       Duração do vídeo em segundos          [5]
  -f, --fps <n>             Quadros por segundo                   [30]
  -e, --escala <n>          Densidade de pixels (2 = vídeo com o dobro
                            de largura e altura, mais nítido)     [1]
  -q, --qualidade <n>       CRF do codificador: menor = melhor e maior
                            (MP4: 0–51, WebM: 0–63)               [18 / 30]
      --seletor <css>       Grava só um elemento da página (ex.: "#banner")
      --audio <arquivo>     Coloca uma trilha de áudio no vídeo
      --transparente        Fundo transparente (só .webm e .mov)
      --espera <seg>        Espera real antes de começar, para fontes e
                            imagens carregarem                    [0.5]
      --tempo-real          Não controla o relógio da página: grava no
                            ritmo real (use se a página não animar direito)
  -h, --ajuda               Mostra esta ajuda

Exemplos:
  node html-para-video.js exemplo.html
  node html-para-video.js exemplo.html -o intro.mp4 -d 8 --fps 60 -e 2
  node html-para-video.js https://example.com -l 1080 -a 1920 -o story.mp4
  node html-para-video.js banner.html --seletor "#banner" -o banner.gif
  node html-para-video.js titulo.html --transparente -o titulo.webm
`;

function erro(msg) {
  console.error(`Erro: ${msg}`);
  process.exit(1);
}

function lerOpcoes() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        saida: { type: 'string', short: 'o', default: 'video.mp4' },
        largura: { type: 'string', short: 'l', default: '1280' },
        altura: { type: 'string', short: 'a', default: '720' },
        duracao: { type: 'string', short: 'd', default: '5' },
        fps: { type: 'string', short: 'f', default: '30' },
        escala: { type: 'string', short: 'e', default: '1' },
        qualidade: { type: 'string', short: 'q' },
        seletor: { type: 'string' },
        audio: { type: 'string' },
        transparente: { type: 'boolean', default: false },
        espera: { type: 'string', default: '0.5' },
        'tempo-real': { type: 'boolean', default: false },
        ajuda: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (e) {
    erro(`${e.message}\nUse --ajuda para ver as opções.`);
  }

  const { values: v, positionals } = parsed;
  if (v.ajuda || positionals.length === 0) {
    console.log(AJUDA);
    process.exit(v.ajuda ? 0 : 1);
  }

  const numero = (nome, min) => {
    const n = Number(v[nome]);
    if (!Number.isFinite(n) || n < min) erro(`--${nome} precisa ser um número maior ou igual a ${min}.`);
    return n;
  };

  const saida = path.resolve(v.saida);
  const formato = path.extname(saida).slice(1).toLowerCase();
  const problema = validarFormato({ formato, transparente: v.transparente, audio: v.audio });
  if (problema) erro(problema);
  if (v.audio && !fs.existsSync(v.audio)) erro(`arquivo de áudio não encontrado: ${v.audio}`);

  const entrada = positionals[0];
  let url;
  if (/^(https?|file|data):/i.test(entrada)) {
    url = entrada;
  } else {
    const arquivo = path.resolve(entrada);
    if (!fs.existsSync(arquivo)) erro(`arquivo não encontrado: ${entrada}`);
    url = pathToFileURL(arquivo).href;
  }

  return {
    url,
    saida,
    formato,
    largura: Math.round(numero('largura', 16)),
    altura: Math.round(numero('altura', 16)),
    duracao: numero('duracao', 0.05),
    fps: numero('fps', 1),
    escala: numero('escala', 0.25),
    qualidade: v.qualidade === undefined ? null : numero('qualidade', 0),
    seletor: v.seletor || null,
    audio: v.audio ? path.resolve(v.audio) : null,
    transparente: v.transparente,
    espera: numero('espera', 0),
    tempoReal: v['tempo-real'],
  };
}

function barra(atual, total, inicio) {
  const largura = 30;
  const frac = atual / total;
  if (!process.stdout.isTTY) {
    // Fora de um terminal (log, CI): uma linha a cada 10%.
    const passo = Math.max(1, Math.round(total / 10));
    if (atual % passo === 0 || atual === total) console.log(`  ${Math.round(frac * 100)}% (quadro ${atual}/${total})`);
    return;
  }
  const cheio = Math.round(frac * largura);
  const decorrido = (Date.now() - inicio) / 1000;
  const restante = frac > 0 ? decorrido / frac - decorrido : 0;
  process.stdout.write(
    `\r  [${'█'.repeat(cheio)}${'░'.repeat(largura - cheio)}] ${String(Math.round(frac * 100)).padStart(3)}%` +
    `  quadro ${atual}/${total}  faltam ~${Math.ceil(restante)}s   `
  );
}

async function main() {
  const o = lerOpcoes();

  let playwright;
  try {
    playwright = require('playwright');
  } catch {
    erro('Playwright não encontrado. Rode "npm install" nesta pasta e depois "npx playwright install chromium".');
  }

  const totalQuadros = Math.max(1, Math.round(o.duracao * o.fps));
  const dt = 1000 / o.fps;

  console.log(`Convertendo ${o.url}`);
  console.log(`  ${o.largura}×${o.altura} (escala ${o.escala}) · ${o.fps} fps · ${o.duracao}s · ${totalQuadros} quadros → ${o.saida}`);

  const browser = await playwright.chromium.launch();
  let ffmpeg;
  try {
    const context = await browser.newContext({
      viewport: { width: o.largura, height: o.altura },
      deviceScaleFactor: o.escala,
    });
    if (!o.tempoReal) {
      await context.addInitScript({ path: path.join(__dirname, 'relogio-virtual.js') });
    }
    const page = await context.newPage();
    page.on('pageerror', (e) => console.error(`\n  [página] ${e.message}`));

    await page.goto(o.url, { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(() => document.fonts && document.fonts.ready);
    if (o.espera > 0) await page.waitForTimeout(o.espera * 1000);

    if (o.transparente) {
      // Tira o fundo branco padrão para o canal alfa funcionar.
      await page.addStyleTag({ content: 'html, body { background: transparent !important; }' });
    }

    let alvo = page;
    if (o.seletor) {
      alvo = page.locator(o.seletor).first();
      if ((await alvo.count()) === 0) throw new Error(`nenhum elemento encontrado para o seletor "${o.seletor}".`);
    }

    const opcoesFoto = { type: 'png', omitBackground: o.transparente, animations: 'allow', caret: 'initial' };

    ffmpeg = iniciarFfmpeg(o);
    const inicio = Date.now();
    const quadroInicio = Date.now();

    for (let i = 0; i < totalQuadros; i++) {
      if (o.tempoReal) {
        // Espera o instante real do quadro (pode perder suavidade em máquinas lentas).
        const atraso = quadroInicio + i * dt - Date.now();
        if (atraso > 0) await page.waitForTimeout(atraso);
      } else {
        await page.evaluate((ms) => window.__h2v.avancar(ms), i === 0 ? 0 : dt);
      }
      const foto = await alvo.screenshot(opcoesFoto);
      await ffmpeg.escrever(foto);
      barra(i + 1, totalQuadros, inicio);
    }
    if (process.stdout.isTTY) process.stdout.write('\n');
    await ffmpeg.fechar();
  } catch (e) {
    if (ffmpeg) { try { await ffmpeg.fechar(); } catch { /* o erro original importa mais */ } }
    throw e;
  } finally {
    await browser.close();
  }

  const tamanho = fs.statSync(o.saida).size;
  console.log(`Pronto: ${o.saida} (${(tamanho / 1024 / 1024).toFixed(2)} MB)`);
}

main().catch((e) => {
  console.error(`\nErro: ${e.message}`);
  process.exit(1);
});
