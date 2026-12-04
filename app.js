const PARES_PADRAO = [
  'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT',
  'DOGEUSDT', 'SUIUSDT', '1000PEPEUSDT', 'WIFUSDT', 'AVAXUSDT',
  'LINKUSDT', 'NEARUSDT', 'ADAUSDT', 'TONUSDT', 'APTUSDT'
];

let pares = JSON.parse(localStorage.getItem('paresCripto')) || [...PARES_PADRAO];
let somAtivo = false;
let ultimoAlerta = {};

function ativarSom() {
  somAtivo = !somAtivo;
  const btn = document.getElementById('btnSom');
  btn.textContent = somAtivo ? '🔊 Som Ativado' : '🔇 Ativar Alerta Sonoro';
  if (somAtivo) tocarBip();
}

function restaurarPadrao() {
  pares = [...PARES_PADRAO];
  localStorage.setItem('paresCripto', JSON.stringify(pares));
  atualizarScanner();
}

function tocarBip() {
  if (!somAtivo) return;
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(880, ctx.currentTime);
  osc.connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.25);
}

function adicionarPar() {
  const input = document.getElementById('novoPar');
  const par = input.value.trim().toUpperCase();
  if (par && !pares.includes(par)) {
    pares.push(par);
    localStorage.setItem('paresCripto', JSON.stringify(pares));
    input.value = '';
    atualizarScanner();
  }
}

function removerPar(par) {
  pares = pares.filter(p => p !== par);
  localStorage.setItem('paresCripto', JSON.stringify(pares));
  atualizarScanner();
}

function calcularEMA(fechamentos, periodo) {
  const k = 2 / (periodo + 1);
  let ema = fechamentos[0];
  for (let i = 1; i < fechamentos.length; i++) {
    ema = fechamentos[i] * k + ema * (1 - k);
  }
  return ema;
}

// Busca velas na API Pública de Futuros da Bybit (sem bloqueio no navegador)
async function buscarVelas(par, intervalo, limite = 50) {
  const url = `https://bybit.com{par}&interval=${intervalo}&limit=${limite}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Erro de rede');
  const json = await res.json();
  if (!json.result || !json.result.list || json.result.list.length === 0) {
    throw new Error('Par inválido');
  }
  // A Bybit retorna da mais recente para a mais antiga, então invertemos (.reverse())
  return json.result.list.reverse().map(v => ({
    abertura: parseFloat(v[1]),
    maxima: parseFloat(v[2]),
    minima: parseFloat(v[3]),
    fechamento: parseFloat(v[4])
  }));
}

async function analisarPar(par) {
  const [v1h, v15m, v5m] = await Promise.all([
    buscarVelas(par, '60'),
    buscarVelas(par, '15'),
    buscarVelas(par, '5')
  ]);

  const precoAtual = v5m[v5m.length - 1].fechamento;

  // 1. Análise 1H (Tendência)
  const fech1h = v1h.map(v => v.fechamento);
  const ema9_1h = calcularEMA(fech1h, 9);
  const ema21_1h = calcularEMA(fech1h, 21);
  let tendencia1h = 'NEUTRO';
  if (precoAtual > ema21_1h && ema9_1h > ema21_1h) tendencia1h = 'LONG';
  else if (precoAtual < ema21_1h && ema9_1h < ema21_1h) tendencia1h = 'SHORT';

  // 2. Análise 15M (Correção nas médias)
  const fech15m = v15m.map(v => v.fechamento);
  const ema9_15m = calcularEMA(fech15m, 9);
  const ema21_15m = calcularEMA(fech15m, 21);
  const vela15mAtual = v15m[v15m.length - 1];
  
  let zona15m = false;
  if (tendencia1h === 'LONG' && vela15mAtual.minima <= ema9_15m * 1.002 && precoAtual >= ema21_15m * 0.995) {
    zona15m = true;
  } else if (tendencia1h === 'SHORT' && vela15mAtual.maxima >= ema9_15m * 0.998 && precoAtual <= ema21_15m * 1.005) {
    zona15m = true;
  }

  // 3. Análise 5M (Gatilho: Rejeição ou Engolfo)
  const vAtual = v5m[v5m.length - 1];
  const vAnt = v5m[v5m.length - 2];
  let gatilho5m = false;

  if (tendencia1h === 'LONG' && zona15m) {
    const corpo = Math.abs(vAtual.fechamento - vAtual.abertura);
    const pavioInf = Math.min(vAtual.abertura, vAtual.fechamento) - vAtual.minima;
    const engolfoAlta = vAtual.fechamento > vAtual.abertura && vAtual.fechamento > vAnt.maxima;
    if ((pavioInf > corpo * 1.2 && vAtual.fechamento >= vAtual.abertura) || engolfoAlta) {
      gatilho5m = true;
    }
  } else if (tendencia1h === 'SHORT' && zona15m) {
    const corpo = Math.abs(vAtual.fechamento - vAtual.abertura);
    const pavioSup = vAtual.maxima - Math.max(vAtual.abertura, vAtual.fechamento);
    const engolfoBaixa = vAtual.fechamento < vAtual.abertura && vAtual.fechamento < vAnt.minima;
    if ((pavioSup > corpo * 1.2 && vAtual.fechamento <= vAtual.abertura) || engolfoBaixa) {
      gatilho5m = true;
    }
  }

  return { par, precoAtual, tendencia1h, zona15m, gatilho5m };
}

async function atualizarScanner() {
  const grade = document.getElementById('gradePares');
  const status = document.getElementById('statusAtualizacao');
  
  try {
    const brutos = await Promise.all(pares.map(par => analisarPar(par).catch(() => null)));
    const resultados = brutos.filter(r => r !== null);

    if (resultados.length === 0) {
      status.textContent = '⚠️ Sem resposta da API. Verifique sua conexão ou tente recarregar.';
      return;
    }

    // Coloca os pares com sinal ativo primeiro no topo da tela
    resultados.sort((a, b) => (b.gatilho5m ? 1 : 0) - (a.gatilho5m ? 1 : 0));

    grade.innerHTML = '';

    resultados.forEach(res => {
      const card = document.createElement('div');
      card.className = 'card-par';

      let textoGatilho = 'AGUARDANDO GATILHO';
      if (res.gatilho5m && res.tendencia1h === 'LONG') {
        card.classList.add('sinal-long');
        textoGatilho = '🟢 COMPRA (LONG)';
      } else if (res.gatilho5m && res.tendencia1h === 'SHORT') {
        card.classList.add('sinal-short');
        textoGatilho = '🔴 VENDA (SHORT)';
      }

      if (res.gatilho5m && ultimoAlerta[res.par] !== Math.floor(Date.now() / 300000)) {
        tocarBip();
        ultimoAlerta[res.par] = Math.floor(Date.now() / 300000);
      }

      const texto1h = res.tendencia1h === 'LONG' ? '📈 Alta' : res.tendencia1h === 'SHORT' ? '📉 Baixa' : '➖ Lateral';
      const texto15m = res.zona15m ? '✅ Na Zona EMA' : '⏳ Aguardando';

      card.innerHTML = `
        <div class="topo-card">
          <span class="nome-par">${res.par}</span>
          <button class="btn-remover" onclick="removerPar('${res.par}')">X</button>
        </div>
        <div class="preco-par">$${res.precoAtual}</div>
        <div class="info-tempos">
          <div><strong>1H:</strong> ${texto1h}</div>
          <div><strong>15M:</strong> ${texto15m}</div>
        </div>
        <div class="status-gatilho">${textoGatilho}</div>
      `;
      grade.appendChild(card);
    });

    status.textContent = `Última atualização: ${new Date().toLocaleTimeString()} (${resultados.length} pares ativos)`;
  } catch (e) {
    status.textContent = 'Erro ao conectar na API. Tentando novamente...';
  }
}

atualizarScanner();
setInterval(atualizarScanner, 15000);
