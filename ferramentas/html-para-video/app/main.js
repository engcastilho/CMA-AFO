// Processo principal do aplicativo HTML para Vídeo.

'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const { converter } = require('./conversor');

const FILTROS_VIDEO = {
  mp4: { name: 'Vídeo MP4', extensions: ['mp4'] },
  webm: { name: 'Vídeo WebM', extensions: ['webm'] },
  mov: { name: 'Vídeo MOV', extensions: ['mov'] },
  gif: { name: 'GIF animado', extensions: ['gif'] },
};

let janela = null;
let controleAtual = null;

// Teste automático (usado na montagem dos instaladores): com a variável
// H2V_AUTOTESTE=caminho/do/video.mp4 o app grava um vídeo curto sem abrir
// janela e sai com código 0 se deu certo.
if (process.env.H2V_AUTOTESTE) {
  app.whenReady().then(async () => {
    const pagina = '<style>body{margin:0;background:#0b1f14;display:grid;place-items:center;height:100vh}'
      + 'div{width:120px;height:120px;background:#f5c400;border-radius:20px;animation:g 1s linear infinite}'
      + '@keyframes g{to{transform:rotate(360deg)}}</style><div></div>';
    try {
      const r = await converter({
        url: 'data:text/html;charset=utf-8,' + encodeURIComponent(pagina),
        saida: path.resolve(process.env.H2V_AUTOTESTE),
        formato: path.extname(process.env.H2V_AUTOTESTE).slice(1) || 'mp4',
        largura: 640, altura: 360, duracao: 1, fps: 30, escala: 1, espera: 0,
        transparente: false, tempoReal: false,
      }, () => {}, { cancelado: false });
      console.log(`AUTOTESTE OK: ${r.saida} (${r.tamanho} bytes)`);
      app.exit(r.tamanho > 1000 ? 0 : 1);
    } catch (e) {
      console.error(`AUTOTESTE FALHOU: ${e.stack || e.message}`);
      app.exit(1);
    }
  });
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (janela) {
      if (janela.isMinimized()) janela.restore();
      janela.focus();
    }
  });
  app.whenReady().then(iniciar);
}

function iniciar() {
  if (process.platform !== 'darwin') Menu.setApplicationMenu(null);

  janela = new BrowserWindow({
    width: 900,
    height: 860,
    minWidth: 640,
    minHeight: 600,
    title: 'HTML para Vídeo',
    backgroundColor: '#0f1512',
    icon: path.join(__dirname, 'interface', 'icone.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  janela.loadFile(path.join(__dirname, 'interface', 'index.html'));

  // Links externos abrem no navegador do sistema; a janela nunca sai da interface.
  janela.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  janela.webContents.on('will-navigate', (e) => e.preventDefault());

  janela.on('close', (e) => {
    if (!controleAtual) return;
    const escolha = dialog.showMessageBoxSync(janela, {
      type: 'question',
      buttons: ['Continuar gravando', 'Cancelar e sair'],
      defaultId: 0,
      cancelId: 0,
      message: 'Um vídeo ainda está sendo gravado.',
      detail: 'Se sair agora, a conversão é cancelada.',
    });
    if (escolha === 0) e.preventDefault();
    else controleAtual.cancelado = true;
  });
}

app.on('window-all-closed', () => app.quit());

// ---------- Utilidades ----------

function normalizarEntrada(entrada) {
  const texto = String(entrada || '').trim();
  if (!texto) return null;
  if (/^(https?|file|data):/i.test(texto)) return texto;
  if (fs.existsSync(texto)) return pathToFileURL(path.resolve(texto)).href;
  if (/^[\w-]+(\.[\w-]+)+(\/|$)/.test(texto)) return 'https://' + texto; // "site.com.br/pagina"
  return null;
}

function caminhoLivre(caminho) {
  if (!fs.existsSync(caminho)) return caminho;
  const ext = path.extname(caminho);
  const base = caminho.slice(0, -ext.length);
  for (let n = 2; ; n++) {
    const tentativa = `${base} (${n})${ext}`;
    if (!fs.existsSync(tentativa)) return tentativa;
  }
}

function sugerirSaida(entrada, formato) {
  const texto = String(entrada || '').trim();
  let pasta = app.getPath('videos');
  let nome = 'video';
  try {
    if (texto && fs.existsSync(texto)) {
      pasta = path.dirname(path.resolve(texto));
      nome = path.basename(texto, path.extname(texto));
    } else if (texto) {
      const url = new URL(/^[a-z]+:/i.test(texto) ? texto : 'https://' + texto);
      nome = (url.hostname || 'video').replace(/^www\./, '').replace(/[^\w.-]+/g, '-');
    }
  } catch { /* fica com o padrão */ }
  if (!fs.existsSync(pasta)) pasta = app.getPath('home');
  return caminhoLivre(path.join(pasta, `${nome}.${formato}`));
}

// ---------- Comunicação com a interface ----------

ipcMain.handle('escolher-html', async () => {
  const r = await dialog.showOpenDialog(janela, {
    title: 'Escolher página HTML',
    properties: ['openFile'],
    filters: [{ name: 'Páginas HTML', extensions: ['html', 'htm', 'svg', 'xhtml'] }, { name: 'Todos os arquivos', extensions: ['*'] }],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('escolher-audio', async () => {
  const r = await dialog.showOpenDialog(janela, {
    title: 'Escolher trilha de áudio',
    properties: ['openFile'],
    filters: [{ name: 'Áudio', extensions: ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac'] }, { name: 'Todos os arquivos', extensions: ['*'] }],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('sugerir-saida', (_e, entrada, formato) => sugerirSaida(entrada, formato));

ipcMain.handle('escolher-saida', async (_e, atual, formato) => {
  const r = await dialog.showSaveDialog(janela, {
    title: 'Salvar vídeo como',
    defaultPath: atual || sugerirSaida('', formato),
    filters: [FILTROS_VIDEO[formato] || FILTROS_VIDEO.mp4],
  });
  if (r.canceled || !r.filePath) return null;
  const ext = '.' + formato;
  return r.filePath.toLowerCase().endsWith(ext) ? r.filePath : r.filePath + ext;
});

ipcMain.handle('converter', async (evento, opcoes) => {
  if (controleAtual) throw new Error('Já existe uma conversão em andamento.');
  const url = normalizarEntrada(opcoes.entrada);
  if (!url) {
    throw new Error('Não encontrei essa página. Escolha um arquivo .html ou digite um endereço como https://exemplo.com.');
  }

  const controle = { cancelado: false };
  controleAtual = controle;
  const inicio = Date.now();
  const enviar = (p) => {
    if (!evento.sender.isDestroyed()) evento.sender.send('progresso', { ...p, decorrido: Date.now() - inicio });
    if (janela && !janela.isDestroyed() && p.total) janela.setProgressBar(p.quadro / p.total);
  };

  try {
    const saida = path.resolve(opcoes.saida);
    fs.mkdirSync(path.dirname(saida), { recursive: true });
    const r = await converter({ ...opcoes, url, saida }, enviar, controle);
    return { ...r, endereco: pathToFileURL(r.saida).href, duracaoConversao: Date.now() - inicio };
  } catch (e) {
    if (e.cancelado) return { cancelado: true };
    throw new Error(e.message);
  } finally {
    controleAtual = null;
    if (janela && !janela.isDestroyed()) janela.setProgressBar(-1);
  }
});

ipcMain.handle('cancelar', () => {
  if (controleAtual) controleAtual.cancelado = true;
});

ipcMain.handle('abrir-arquivo', (_e, caminho) => shell.openPath(caminho));
ipcMain.handle('mostrar-na-pasta', (_e, caminho) => shell.showItemInFolder(caminho));
ipcMain.handle('versao', () => app.getVersion());
