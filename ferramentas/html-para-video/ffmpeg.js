// Parte comum ao programa de linha de comando e ao aplicativo:
// monta os argumentos do ffmpeg e recebe os quadros (PNG) pela entrada padrão.

'use strict';

const { spawn } = require('node:child_process');

const FORMATOS = ['mp4', 'webm', 'mov', 'gif'];

function caminhoFfmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    // Dentro do aplicativo empacotado o binário fica fora do arquivo .asar.
    return require('ffmpeg-static').replace('app.asar', 'app.asar.unpacked');
  } catch {
    return 'ffmpeg';
  }
}

// Confere combinações que o ffmpeg não aceita. Devolve a mensagem de erro ou null.
function validarFormato(o) {
  if (!FORMATOS.includes(o.formato)) return 'o vídeo precisa ser .mp4, .webm, .mov ou .gif.';
  if (o.transparente && !['webm', 'mov'].includes(o.formato)) {
    return 'fundo transparente só funciona com .webm ou .mov (MP4 e GIF não guardam transparência).';
  }
  if (o.audio && o.formato === 'gif') return 'GIF não tem áudio.';
  return null;
}

function argumentosFfmpeg(o) {
  const args = ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'image2pipe', '-framerate', String(o.fps), '-i', '-'];
  if (o.audio) args.push('-i', o.audio);

  // Codificadores de vídeo exigem largura e altura pares.
  const pares = 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
  const q = o.qualidade ?? null;

  switch (o.formato) {
    case 'mp4':
      args.push('-vf', pares, '-c:v', 'libx264', '-preset', 'medium',
        '-crf', String(q ?? 18), '-pix_fmt', 'yuv420p', '-movflags', '+faststart');
      if (o.audio) args.push('-c:a', 'aac', '-b:a', '192k');
      break;
    case 'webm':
      args.push('-vf', pares, '-c:v', 'libvpx-vp9', '-b:v', '0',
        '-crf', String(q ?? 30), '-row-mt', '1',
        '-pix_fmt', o.transparente ? 'yuva420p' : 'yuv420p');
      if (o.transparente) args.push('-auto-alt-ref', '0');
      if (o.audio) args.push('-c:a', 'libopus', '-b:a', '160k');
      break;
    case 'mov':
      if (o.transparente) {
        args.push('-c:v', 'prores_ks', '-profile:v', '4444', '-pix_fmt', 'yuva444p10le');
      } else {
        args.push('-vf', pares, '-c:v', 'libx264', '-crf', String(q ?? 18), '-pix_fmt', 'yuv420p');
      }
      if (o.audio) args.push('-c:a', 'aac', '-b:a', '192k');
      break;
    case 'gif':
      args.push('-filter_complex',
        'split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=sierra2_4a');
      break;
  }
  if (o.audio) args.push('-map', '0:v', '-map', '1:a', '-shortest');
  args.push(o.saida);
  return args;
}

// Inicia o ffmpeg. Devolve { escrever(buffer), fechar(), cancelar() }.
function iniciarFfmpeg(o) {
  const ff = spawn(caminhoFfmpeg(), argumentosFfmpeg(o), { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });
  let stderr = '';
  let cancelado = false;
  ff.stderr.on('data', (d) => { stderr += d; });
  const fim = new Promise((resolve, reject) => {
    ff.on('error', (e) => {
      if (e.code === 'ENOENT') {
        reject(new Error('ffmpeg não encontrado. Instale o ffmpeg ou rode "npm install ffmpeg-static".'));
      } else reject(e);
    });
    ff.on('close', (code) => {
      if (code === 0 || cancelado) resolve();
      else reject(new Error(`ffmpeg terminou com erro (código ${code}):\n${stderr}`));
    });
  });
  fim.catch(() => {}); // o erro é tratado em escrever() ou fechar()
  // Evita que um EPIPE derrube o processo antes de mostrar o erro do ffmpeg.
  ff.stdin.on('error', () => {});

  const escrever = (buffer) => new Promise((resolve, reject) => {
    if (ff.exitCode !== null) {
      return fim.then(() => reject(new Error(`ffmpeg parou antes da hora:\n${stderr}`)), reject);
    }
    if (ff.stdin.write(buffer)) resolve();
    else ff.stdin.once('drain', resolve);
  });
  const fechar = async () => { ff.stdin.end(); await fim; };
  const cancelar = () => { cancelado = true; ff.stdin.destroy(); ff.kill(); return fim; };
  return { escrever, fechar, cancelar };
}

module.exports = { FORMATOS, caminhoFfmpeg, validarFormato, argumentosFfmpeg, iniciarFfmpeg };
