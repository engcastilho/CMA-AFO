// Motor de conversão do aplicativo.
//
// Usa o próprio Chromium do Electron: abre a página numa janela invisível,
// injeta o relógio virtual e captura cada quadro pelo protocolo de
// depuração do Chrome (o mesmo que o Playwright usa por baixo).

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');
const { validarFormato, iniciarFfmpeg } = require('../ffmpeg');

const RELOGIO = fs.readFileSync(path.join(__dirname, '..', 'relogio-virtual.js'), 'utf8');

// Caixas de diálogo travariam a gravação numa janela invisível.
const SEM_DIALOGOS = 'window.alert = () => {}; window.confirm = () => true; window.prompt = () => null;';

// Defina H2V_DEBUG=1 para ver cada etapa no terminal.
const log = process.env.H2V_DEBUG ? (...a) => console.error('[h2v]', ...a) : () => {};

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

class Cancelado extends Error {
  constructor() { super('Conversão cancelada.'); this.cancelado = true; }
}

function validar(o) {
  const problema = validarFormato(o);
  if (problema) throw new Error(problema.charAt(0).toUpperCase() + problema.slice(1));
  if (!o.url) throw new Error('Escolha um arquivo HTML ou digite um endereço.');
  if (!o.saida) throw new Error('Escolha onde salvar o vídeo.');
  if (o.audio && !fs.existsSync(o.audio)) throw new Error('O arquivo de áudio não foi encontrado.');
  for (const [nome, valor, min] of [['Largura', o.largura, 16], ['Altura', o.altura, 16],
    ['Duração', o.duracao, 0.05], ['Quadros por segundo', o.fps, 1], ['Escala', o.escala, 0.25]]) {
    if (!Number.isFinite(valor) || valor < min) throw new Error(`${nome} precisa ser um número maior ou igual a ${min}.`);
  }
  if (o.largura * o.escala > 7680 || o.altura * o.escala > 7680) {
    throw new Error('O vídeo ficaria grande demais (máximo de 7680 pixels de lado, já contando a escala).');
  }
}

/**
 * Converte uma página em vídeo.
 * @param {object} o opções (url, saida, formato, largura, altura, duracao, fps, escala,
 *                   qualidade, seletor, audio, transparente, espera, tempoReal)
 * @param {(p: {quadro:number,total:number,fase:string}) => void} aoProgredir
 * @param {{cancelado:boolean}} controle marque cancelado = true para parar
 */
async function converter(o, aoProgredir, controle) {
  validar(o);

  const largura = Math.round(o.largura);
  const altura = Math.round(o.altura);
  const total = Math.max(1, Math.round(o.duracao * o.fps));
  const dt = 1000 / o.fps;
  const conferir = () => { if (controle.cancelado) throw new Cancelado(); };

  const janela = new BrowserWindow({
    show: false,
    width: largura,
    height: altura,
    useContentSize: true,
    paintWhenInitiallyHidden: true,
    webPreferences: {
      // Renderização fora da tela: a janela nunca aparece, mas desenha cada quadro.
      offscreen: true,
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  janela.webContents.setFrameRate(60);
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.setAudioMuted(true);

  const erros = [];
  janela.webContents.on('console-message', (e) => {
    const msg = e.message ?? '';
    if ((e.level === 'error' || e.level === 3) && erros.length < 5) erros.push(msg);
  });

  const dbg = janela.webContents.debugger;
  let ffmpeg = null;

  try {
    aoProgredir({ quadro: 0, total, fase: 'Abrindo a página…' });
    // Sem uma página carregada a janela ainda não tem processo de renderização,
    // e os comandos de depuração ficariam sem resposta.
    await janela.loadURL('about:blank');
    log('anexando depurador');
    dbg.attach('1.3');
    const cdp = (metodo, params) => dbg.sendCommand(metodo, params);

    await cdp('Page.enable');
    log('Page.enable ok');
    await cdp('Emulation.setDeviceMetricsOverride', {
      width: largura, height: altura, deviceScaleFactor: o.escala, mobile: false,
    });
    if (o.transparente) {
      await cdp('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    }
    await cdp('Page.addScriptToEvaluateOnNewDocument', {
      source: SEM_DIALOGOS + (o.tempoReal ? '' : '\n' + RELOGIO),
    });

    log('carregando', o.url);
    try {
      await janela.loadURL(o.url);
    } catch (e) {
      // Redirecionamentos às vezes interrompem a primeira navegação (ERR_ABORTED) sem problema.
      if (!/ERR_ABORTED/.test(String(e.message))) {
        throw new Error(`Não foi possível abrir a página: ${e.message}`);
      }
    }
    conferir();

    log('página carregada');
    const executar = (codigo) => janela.webContents.executeJavaScript(codigo, true);
    await executar('document.fonts ? document.fonts.ready.then(() => true) : true');
    log('fontes prontas');
    if (o.espera > 0) await espera(o.espera * 1000);
    conferir();

    if (o.transparente) {
      await janela.webContents.insertCSS('html, body { background: transparent !important; }');
    }

    // Recorte de um elemento só, em coordenadas da página.
    let recorte = null;
    if (o.seletor) {
      const caixa = await executar(`(() => {
        const el = document.querySelector(${JSON.stringify(o.seletor)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + scrollX, y: r.top + scrollY, width: r.width, height: r.height };
      })()`);
      if (!caixa) throw new Error(`Nenhum elemento da página corresponde ao seletor "${o.seletor}".`);
      if (caixa.width < 1 || caixa.height < 1) throw new Error(`O elemento "${o.seletor}" não aparece na tela (tamanho zero).`);
      recorte = { ...caixa, scale: 1 };
    }

    const opcoesFoto = { format: 'png', fromSurface: true };
    if (recorte) {
      opcoesFoto.clip = recorte;
      opcoesFoto.captureBeyondViewport = true;
    }

    ffmpeg = iniciarFfmpeg({ ...o, largura, altura });
    const inicio = Date.now();

    for (let i = 0; i < total; i++) {
      conferir();
      if (o.tempoReal) {
        const atraso = inicio + i * dt - Date.now();
        if (atraso > 0) await espera(atraso);
      } else {
        await executar(`window.__h2v ? window.__h2v.avancar(${i === 0 ? 0 : dt}) : null`);
      }
      log('quadro', i, 'relógio ok');
      const { data } = await cdp('Page.captureScreenshot', opcoesFoto);
      log('quadro', i, 'foto ok');
      await ffmpeg.escrever(Buffer.from(data, 'base64'));
      aoProgredir({ quadro: i + 1, total, fase: 'Gravando quadros…' });
    }

    aoProgredir({ quadro: total, total, fase: 'Finalizando o vídeo…' });
    await ffmpeg.fechar();
    ffmpeg = null;
    return { saida: o.saida, tamanho: fs.statSync(o.saida).size, avisos: erros };
  } catch (e) {
    if (ffmpeg) {
      await ffmpeg.cancelar().catch(() => {});
      fs.rm(o.saida, { force: true }, () => {});
    }
    throw e;
  } finally {
    try { dbg.detach(); } catch { /* já desconectado */ }
    if (!janela.isDestroyed()) janela.destroy();
  }
}

module.exports = { converter };
