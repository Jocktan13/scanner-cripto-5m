let pares = JSON.parse(localStorage.getItem('paresCripto')) || [
  'BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'AVAXUSDT', 'LINKUSDT'
];
let somAtivo = false;
let ultimoAlerta = {};

function ativarSom() {
  somAtivo = !somAtivo;
  const btn = document.getElementById('btnSom');
  btn.textContent = somAtivo ? '🔊 Som Ativado' : '🔇 Ativar Alerta Sonoro';
  if (somAtivo) tocarBip();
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

async function buscarVelas(par, intervalo, limite = 50) {
  const url = `https://binance.com{par}&interval=${intervalo}&limit=${limite}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Par inválido');
  const dados = await res.json();
  return dados.map(v => ({
    abertura: parseFloat(v[1]),
    maxima: parseFloat(v[2]),
    minima: parseFloat(v[3]),
    fechamento: parseFloat(v[4])
  }));
}

async function analisarPar(par) {
  const [v1h, v15m, v5m] = await Promise.all([
    buscarVelas(par, '1h'),
    buscarVelas(par, '15m'),
    buscarVelas(par, '5m')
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
  const tbody = document.getElementById('tabelaPares');
  const status = document.getElementById('statusAtualizacao');
  
  try {
    const resultados = await Promise.all(pares.map(par => analisarPar(par).catch(() => null)));
    tbody.innerHTML = '';

    resultados.forEach(res => {
      if (!res) return;
      const tr = document.createElement('tr');

      const badge1h = res.tendencia1h === 'LONG' ? '<span class="badge long">ALTA (LONG)</span>' :
                      res.tendencia1h === 'SHORT' ? '<span class="badge short">BAIXA (SHORT)</span>' :
                      '<span class="badge neutro">LATERAL</span>';

      const badge15m = res.zona15m ? '<span class="badge long">NA ZONA EMA</span>' : '<span class="badge neutro">AGUARDANDO</span>';
      
      const badge5m = res.gatilho5m ? `<span class="badge gatilho">⚡ GATILHO ${res.tendencia1h}!</span>` : '<span class="badge neutro">-</span>';

      if (res.gatilho5m && ultimoAlerta[res.par] !== Math.floor(Date.now() / 300000)) {
        tocarBip();
        ultimoAlerta[res.par] = Math.floor(Date.now() / 300000);
      }

      tr.innerHTML = `
        <td><strong>${res.par}</strong></td>
        <td>$${res.precoAtual}</td>
        <td>${badge1h}</td>
        <td>${badge15m}</td>
        <td>${badge5m}</td>
        <td><button class="btn-remover" onclick="removerPar('${res.par}')">X</button></td>
      `;
      tbody.appendChild(tr);
    });

    status.textContent = `Última atualização: ${new Date().toLocaleTimeString()} (ciclo de 15s)`;
  } catch (e) {
    status.textContent = 'Erro ao conectar na Binance API. Tentando novamente...';
  }
}

atualizarScanner();
setInterval(atualizarScanner, 15000);
