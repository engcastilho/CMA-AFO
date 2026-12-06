// Ponte segura entre a interface (janela) e o processo principal.

'use strict';

const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('app', {
  escolherHtml: () => ipcRenderer.invoke('escolher-html'),
  escolherAudio: () => ipcRenderer.invoke('escolher-audio'),
  sugerirSaida: (entrada, formato) => ipcRenderer.invoke('sugerir-saida', entrada, formato),
  escolherSaida: (atual, formato) => ipcRenderer.invoke('escolher-saida', atual, formato),
  converter: (opcoes) => ipcRenderer.invoke('converter', opcoes),
  cancelar: () => ipcRenderer.invoke('cancelar'),
  abrirArquivo: (caminho) => ipcRenderer.invoke('abrir-arquivo', caminho),
  mostrarNaPasta: (caminho) => ipcRenderer.invoke('mostrar-na-pasta', caminho),
  versao: () => ipcRenderer.invoke('versao'),
  caminhoDoArquivo: (arquivo) => webUtils.getPathForFile(arquivo),
  aoProgredir: (fn) => {
    const ouvinte = (_e, p) => fn(p);
    ipcRenderer.on('progresso', ouvinte);
    return () => ipcRenderer.removeListener('progresso', ouvinte);
  },
});
