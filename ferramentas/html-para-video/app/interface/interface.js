// Interface do aplicativo HTML para Vídeo.

'use strict';

const $ = (id) => document.getElementById(id);

const QUALIDADES = {
  // CRF por formato: menor = melhor.
  maxima: { mp4: 12, mov: 12, webm: 20 },
  alta: { mp4: 18, mov: 18, webm: 30 },
  leve: { mp4: 26, mov: 26, webm: 40 },
};

const PADRAO = {
  largura: 1920, altura: 1080, duracao: 5, fps: 30, formato: 'mp4', qualidade: 'alta',
  escala: 1, espera: 0.5, seletor: '', transparente: false, tempoReal: false,
};

const estado = {
  arquivo: null,     // caminho do HTML escolhido
  audio: null,       // caminho do áudio
  saida: null,       // caminho do vídeo
  saidaManual: false, // o usuário escolheu o destino à mão
  resultado: null,
};

// ---------- Preferências (lembradas entre usos) ----------

function carregarPreferencias() {
  try { return { ...PADRAO, ...JSON.parse(localStorage.getItem('preferencias') || '{}') }; } catch { return { ...PADRAO }; }
}

function salvarPreferencias() {
  const p = lerOpcoesVideo();
  delete p.seletor;
  localStorage.setItem('preferencias', JSON.stringify(p));
}

function lerOpcoesVideo() {
  return {
    largura: Number($('largura').value),
    altura: Number($('altura').value),
    duracao: Number($('duracao').value),
    fps: Number($('fps').value),
    formato: $('formato').value,
    qualidade: $('qualidade').value,
    escala: Number($('escala').value),
    espera: Number($('espera').value),
    seletor: $('seletor').value.trim(),
    transparente: $('transparente').checked,
    tempoReal: $('tempo-real').checked,
  };
}

function aplicarPreferencias(p) {
  $('largura').value = p.largura;
  $('altura').value = p.altura;
  $('duracao').value = p.duracao;
  $('fps').value = String(p.fps);
  $('formato').value = p.formato;
  $('qualidade').value = p.qualidade;
  $('escala').value = String(p.escala);
  $('espera').value = p.espera;
  $('transparente').checked = p.transparente;
  $('tempo-real').checked = p.tempoReal;
  marcarTamanho();
  atualizarFormato();
}

// ---------- Tamanho ----------

function marcarTamanho(forcarLivre = false) {
  const l = $('largura').value, a = $('altura').value;
  let achou = false;
  for (const chip of document.querySelectorAll('#tamanhos .chip')) {
    const igual = !forcarLivre && chip.dataset.l === l && chip.dataset.a === a;
    chip.classList.toggle('ativo', igual);
    if (igual) achou = true;
  }
  const livre = !achou;
  document.querySelector('#tamanhos .chip[data-l="custom"]').classList.toggle('ativo', livre);
  $('tamanho-livre').hidden = !livre;
}

$('tamanhos').addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  if (chip.dataset.l === 'custom') {
    marcarTamanho(true);
    $('largura').focus();
  } else {
    $('largura').value = chip.dataset.l;
    $('altura').value = chip.dataset.a;
    marcarTamanho();
  }
  salvarPreferencias();
});

// ---------- Formato ----------

function atualizarFormato() {
  const f = $('formato').value;
  const aceitaTransparente = f === 'webm' || f === 'mov';
  $('transparente').disabled = !aceitaTransparente;
  if (!aceitaTransparente) $('transparente').checked = false;
  $('transparente').closest('.marcar').classList.toggle('desligado', !aceitaTransparente);
  $('qualidade').disabled = f === 'gif';
  $('escolher-audio').disabled = f === 'gif';
  if (f === 'gif') removerAudio();
}

$('formato').addEventListener('change', async () => {
  atualizarFormato();
  salvarPreferencias();
  if (estado.saida) {
    // Troca só a extensão do destino.
    const novo = estado.saida.replace(/\.[^./\\]+$/, '') + '.' + $('formato').value;
    if (estado.saidaManual) definirSaida(novo, true);
    else await sugerirSaida();
  }
});

for (const id of ['largura', 'altura', 'duracao', 'fps', 'qualidade', 'escala', 'espera', 'transparente', 'tempo-real']) {
  $(id).addEventListener('change', salvarPreferencias);
}

// ---------- Página (arquivo ou endereço) ----------

function definirArquivo(caminho) {
  estado.arquivo = caminho;
  const zona = $('zona');
  zona.classList.toggle('cheia', !!caminho);
  zona.querySelector('.zona-vazia').hidden = !!caminho;
  zona.querySelector('.zona-cheia').hidden = !caminho;
  $('nome-arquivo').textContent = caminho ? caminho.split(/[\\/]/).pop() : '';
  $('nome-arquivo').title = caminho || '';
  if (caminho) $('endereco').value = '';
  ocultarErro();
  sugerirSaida();
}

function entradaAtual() {
  return estado.arquivo || $('endereco').value.trim();
}

async function escolherArquivo() {
  if (estado.arquivo) return;
  const caminho = await window.app.escolherHtml();
  if (caminho) definirArquivo(caminho);
}

$('zona').addEventListener('click', (e) => { if (!e.target.closest('#limpar-arquivo')) escolherArquivo(); });
$('zona').addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); escolherArquivo(); } });
$('limpar-arquivo').addEventListener('click', (e) => { e.stopPropagation(); definirArquivo(null); window.app.escolherHtml().then((c) => c && definirArquivo(c)); });

// Arrastar e soltar em qualquer lugar da janela.
let contadorArraste = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); contadorArraste++; $('zona').classList.add('arrastando'); });
window.addEventListener('dragleave', () => { if (--contadorArraste <= 0) { contadorArraste = 0; $('zona').classList.remove('arrastando'); } });
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  contadorArraste = 0;
  $('zona').classList.remove('arrastando');
  const arquivo = e.dataTransfer.files[0];
  if (arquivo) {
    definirArquivo(window.app.caminhoDoArquivo(arquivo));
    return;
  }
  const texto = e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain');
  if (texto) {
    definirArquivo(null);
    $('endereco').value = texto.trim().split('\n')[0];
    sugerirSaida();
  }
});

let temporizadorEndereco = null;
$('endereco').addEventListener('input', () => {
  if (estado.arquivo && $('endereco').value.trim()) definirArquivo(null);
  clearTimeout(temporizadorEndereco);
  temporizadorEndereco = setTimeout(sugerirSaida, 400);
});

// ---------- Destino ----------

function definirSaida(caminho, manual) {
  estado.saida = caminho;
  estado.saidaManual = manual;
  const el = $('caminho-saida');
  el.textContent = caminho ? '‎' + caminho : 'Escolha a página primeiro';
  el.title = caminho || '';
  el.classList.toggle('vazio', !caminho);
}

async function sugerirSaida() {
  if (estado.saidaManual) return;
  const entrada = entradaAtual();
  definirSaida(entrada ? await window.app.sugerirSaida(entrada, $('formato').value) : null, false);
}

$('escolher-saida').addEventListener('click', async () => {
  const caminho = await window.app.escolherSaida(estado.saida, $('formato').value);
  if (caminho) definirSaida(caminho, true);
});

// ---------- Áudio ----------

function removerAudio() {
  estado.audio = null;
  $('nome-audio').textContent = 'Sem áudio';
  $('nome-audio').classList.add('vazio');
  $('remover-audio').hidden = true;
}

$('escolher-audio').addEventListener('click', async () => {
  const caminho = await window.app.escolherAudio();
  if (!caminho) return;
  estado.audio = caminho;
  $('nome-audio').textContent = '‎' + caminho;
  $('nome-audio').title = caminho;
  $('nome-audio').classList.remove('vazio');
  $('remover-audio').hidden = false;
});
$('remover-audio').addEventListener('click', removerAudio);

// ---------- Erros ----------

function mostrarErro(msg) {
  $('erro').textContent = String(msg).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  $('erro').hidden = false;
  $('erro').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function ocultarErro() { $('erro').hidden = true; }

// ---------- Conversão ----------

function formatarTempo(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`;
}

function formatarTamanho(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}

function mostrarPainel(qual) {
  $('formulario').hidden = qual !== 'formulario';
  $('painel-progresso').hidden = qual !== 'progresso';
  $('painel-resultado').hidden = qual !== 'resultado';
  window.scrollTo({ top: 0 });
}

window.app.aoProgredir((p) => {
  $('fase').textContent = p.fase;
  const frac = p.total ? p.quadro / p.total : 0;
  $('barra').style.width = `${(frac * 100).toFixed(1)}%`;
  $('porcentagem').textContent = `${Math.floor(frac * 100)}%`;
  if (p.quadro > 0 && p.quadro < p.total) {
    const restante = (p.decorrido / p.quadro) * (p.total - p.quadro);
    $('detalhe').textContent = `quadro ${p.quadro} de ${p.total} · faltam ~${formatarTempo(restante)}`;
  } else {
    $('detalhe').textContent = p.total ? `${p.total} quadros` : '';
  }
});

$('formulario').addEventListener('submit', async (e) => {
  e.preventDefault();
  ocultarErro();

  const entrada = entradaAtual();
  if (!entrada) return mostrarErro('Escolha um arquivo HTML ou digite um endereço da internet.');
  if (!estado.saida) await sugerirSaida();

  const v = lerOpcoesVideo();
  const opcoes = {
    entrada,
    saida: estado.saida,
    formato: v.formato,
    largura: v.largura,
    altura: v.altura,
    duracao: v.duracao,
    fps: v.fps,
    escala: v.escala,
    qualidade: v.formato === 'gif' ? null : QUALIDADES[v.qualidade][v.formato],
    seletor: v.seletor || null,
    audio: estado.audio,
    transparente: v.transparente,
    espera: v.espera,
    tempoReal: v.tempoReal,
  };

  $('fase').textContent = 'Abrindo a página…';
  $('barra').style.width = '0';
  $('porcentagem').textContent = '0%';
  $('detalhe').textContent = '';
  $('cancelar').disabled = false;
  mostrarPainel('progresso');

  try {
    const r = await window.app.converter(opcoes);
    if (r.cancelado) {
      mostrarPainel('formulario');
      return;
    }
    estado.resultado = r;
    mostrarResultado(r, opcoes);
  } catch (erro) {
    mostrarPainel('formulario');
    mostrarErro(erro.message || erro);
  }
});

$('cancelar').addEventListener('click', () => {
  $('cancelar').disabled = true;
  $('fase').textContent = 'Cancelando…';
  window.app.cancelar();
});

function mostrarResultado(r, opcoes) {
  const ehGif = opcoes.formato === 'gif';
  const video = $('previa');
  const gif = $('previa-gif');
  video.hidden = ehGif;
  gif.hidden = !ehGif;
  const endereco = `${r.endereco}?v=${Date.now()}`;
  if (ehGif) {
    gif.src = endereco;
    video.removeAttribute('src');
  } else {
    video.src = endereco;
    video.play().catch(() => {});
  }
  // MOV com transparência (ProRes) não toca dentro do app; o botão "Abrir vídeo" resolve.
  video.onerror = () => { video.hidden = true; };

  $('resumo').textContent = `${r.saida} · ${formatarTamanho(r.tamanho)} · gerado em ${formatarTempo(r.duracaoConversao)}`;
  const avisos = $('avisos');
  avisos.innerHTML = '';
  for (const aviso of r.avisos || []) {
    const li = document.createElement('li');
    li.textContent = `A página avisou um erro: ${aviso}`;
    avisos.appendChild(li);
  }
  avisos.hidden = !(r.avisos && r.avisos.length);
  mostrarPainel('resultado');
}

$('abrir').addEventListener('click', () => estado.resultado && window.app.abrirArquivo(estado.resultado.saida));
$('mostrar').addEventListener('click', () => estado.resultado && window.app.mostrarNaPasta(estado.resultado.saida));
$('outro').addEventListener('click', () => {
  $('previa').pause();
  $('previa').removeAttribute('src');
  estado.resultado = null;
  estado.saidaManual = false;
  sugerirSaida();
  mostrarPainel('formulario');
});

// ---------- Início ----------

aplicarPreferencias(carregarPreferencias());
window.app.versao().then((v) => { $('versao').textContent = 'v' + v; });
