// Relógio virtual injetado na página antes de qualquer script dela.
//
// Em vez de gravar a tela em tempo real (o que perde quadros quando o
// computador é lento), o conversor congela o tempo da página e o avança
// quadro a quadro. Assim cada quadro sai no instante exato, e o vídeo fica
// liso mesmo que a captura de cada quadro demore.
//
// O que é controlado:
// - Date, Date.now() e performance.now()
// - setTimeout, setInterval e requestAnimationFrame
// - Animações e transições CSS e a Web Animations API
// - Animações SVG (SMIL)
// - Elementos <video> (posicionados no instante do quadro)

(() => {
  if (window.__h2v) return;

  const RealDate = Date;
  const realSetTimeout = window.setTimeout.bind(window);
  const inicioEpoch = RealDate.now();

  let agora = 0; // milissegundos virtuais desde o início da gravação

  // ---------- Date e performance.now ----------
  function FakeDate(...args) {
    if (!new.target) return new RealDate(inicioEpoch + agora).toString();
    if (args.length === 0) return new RealDate(inicioEpoch + agora);
    return new RealDate(...args);
  }
  FakeDate.prototype = RealDate.prototype;
  FakeDate.now = () => inicioEpoch + Math.floor(agora);
  FakeDate.parse = RealDate.parse;
  FakeDate.UTC = RealDate.UTC;
  Object.setPrototypeOf(FakeDate, RealDate);
  window.Date = FakeDate;

  try {
    Object.defineProperty(performance, 'now', { value: () => agora, configurable: true });
  } catch (e) {
    performance.now = () => agora;
  }

  // ---------- Timers ----------
  let proximoId = 1;
  const timers = new Map();

  function agendar(fn, atraso, args, repetir) {
    const id = proximoId++;
    const ms = Math.max(0, Number(atraso) || 0);
    const callback = typeof fn === 'function' ? fn : new Function(String(fn));
    timers.set(id, { callback, args, em: agora + ms, intervalo: repetir ? Math.max(1, ms) : null, ordem: id });
    return id;
  }

  window.setTimeout = (fn, atraso, ...args) => agendar(fn, atraso, args, false);
  window.setInterval = (fn, atraso, ...args) => agendar(fn, atraso, args, true);
  window.clearTimeout = (id) => { timers.delete(id); };
  window.clearInterval = (id) => { timers.delete(id); };

  // ---------- requestAnimationFrame ----------
  let rafs = new Map();
  window.requestAnimationFrame = (cb) => { const id = proximoId++; rafs.set(id, cb); return id; };
  window.cancelAnimationFrame = (id) => { rafs.delete(id); };

  function relatar(erro) {
    console.error('[html-para-video] erro em script da página:', erro);
  }

  function executarTimersAte(alvo) {
    // Executa, em ordem, os timers que vencem até o instante alvo.
    // Limite de segurança contra setInterval/setTimeout(0) em laço infinito.
    for (let guarda = 0; guarda < 100000; guarda++) {
      let escolhido = null;
      for (const [id, t] of timers) {
        if (t.em <= alvo && (!escolhido || t.em < escolhido[1].em || (t.em === escolhido[1].em && t.ordem < escolhido[1].ordem))) {
          escolhido = [id, t];
        }
      }
      if (!escolhido) return;
      const [id, t] = escolhido;
      agora = Math.max(agora, t.em);
      if (t.intervalo) {
        t.em += t.intervalo;
        t.ordem = proximoId++;
      } else {
        timers.delete(id);
      }
      try { t.callback.apply(window, t.args); } catch (e) { relatar(e); }
    }
  }

  // ---------- Animações CSS / Web Animations ----------
  const vistas = new WeakSet();

  function sincronizarAnimacoes(dt) {
    if (!document.getAnimations) return;
    for (const anim of document.getAnimations()) {
      if (!vistas.has(anim)) {
        // Animação nova: congela no começo e passa a seguir o relógio virtual.
        vistas.add(anim);
        anim.pause();
        anim.currentTime = 0;
        continue;
      }
      if (anim.playState !== 'paused') anim.pause();
      anim.currentTime = (anim.currentTime || 0) + dt * (anim.playbackRate || 1);
    }
  }

  // ---------- SVG (SMIL) ----------
  function sincronizarSvg() {
    for (const svg of document.querySelectorAll('svg')) {
      if (svg.ownerSVGElement) continue; // só os <svg> de fora
      try {
        svg.pauseAnimations();
        svg.setCurrentTime(agora / 1000);
      } catch (e) { /* SVG sem suporte a SMIL */ }
    }
  }

  // ---------- <video> ----------
  async function sincronizarVideos() {
    const esperas = [];
    for (const video of document.querySelectorAll('video')) {
      if (!video.duration || Number.isNaN(video.duration)) continue;
      if (!video.paused) video.pause();
      let alvo = agora / 1000;
      if (video.loop) alvo = alvo % video.duration;
      else alvo = Math.min(alvo, video.duration);
      if (Math.abs(video.currentTime - alvo) < 0.0005) continue;
      esperas.push(new Promise((resolve) => {
        const fim = () => { video.removeEventListener('seeked', fim); resolve(); };
        video.addEventListener('seeked', fim);
        realSetTimeout(fim, 2000);
        video.currentTime = alvo;
      }));
    }
    await Promise.all(esperas);
  }

  const esperarTarefas = () => new Promise((r) => realSetTimeout(r, 0));

  window.__h2v = {
    // Avança o relógio da página em dt milissegundos e prepara o próximo quadro.
    async avancar(dt) {
      const alvo = agora + dt;
      executarTimersAte(alvo);
      agora = alvo;
      await esperarTarefas(); // deixa promessas e eventos pendentes rodarem
      sincronizarAnimacoes(dt);
      sincronizarSvg();
      const lista = rafs;
      rafs = new Map();
      for (const cb of lista.values()) {
        try { cb(agora); } catch (e) { relatar(e); }
      }
      await esperarTarefas();
      sincronizarAnimacoes(0); // pega animações criadas pelos callbacks acima
      await sincronizarVideos();
    },
    get agora() { return agora; },
  };
})();
