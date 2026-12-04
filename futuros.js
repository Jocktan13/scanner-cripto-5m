
const TOPICO_NTFY = 'radar_cripto_jocktan_2026';
const BANCA_USDT = 100;
const RISCO_PCT = 1.5;

const PARES = [
  'BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','DOGEUSDT','ADAUSDT','AVAXUSDT','LINKUSDT','DOTUSDT',
  'LTCUSDT','BCHUSDT','NEARUSDT','APTUSDT','OPUSDT','ARBUSDT','INJUSDT','SUIUSDT','TIAUSDT','PEPEUSDT'
];

function usd(v) {
  const d = v < 0.001 ? 8 : (v < 1 ? 5 : (v < 10 ? 4 : 2));
  return v.toFixed(d);
}

function calcEMA(velas, per) {
  const k = 2 / (per + 1);
  let ema = velas[0].c;
  for (let i = 1; i < velas.length; i++) {
    ema = velas[i].c * k + ema * (1 - k);
  }
  return ema;
}

function calcVWAP(velas) {
  let pv = 0, vol = 0;
  for (const v of velas) {
    const tp = (v.h + v.l + v.c) / 3;
    pv += tp * v.vol;
    vol += v.vol;
  }
  return vol > 0 ? pv / vol : velas[velas.length - 1].c;
}
async function fetchKlines(simb, intv, lim, startMs) {
  try {
    var base = ['https:/', 'data-api.binance.vision', 'api', 'v3', 'klines'].join('/');
    var u = new URL(base);
    u.searchParams.set('symbol', simb);
    u.searchParams.set('interval', intv);
    u.searchParams.set('limit', String(lim));
    if (startMs) u.searchParams.set('startTime', String(startMs));
    var r = await fetch(u.toString());
    if (!r.ok) return null;
    var j = await r.json();
    return Array.isArray(j) ? j.map(function(v) {
      return { o: parseFloat(v[1]), h: parseFloat(v[2]), l: parseFloat(v[3]), c: parseFloat(v[4]), vol: parseFloat(v[5]) };
    }) : null;
  } catch (e) {
    return null;
  }
}



function avaliarConfluencia(v5, v15, v1h) {
  if (!v5 || v5.length < 25 || !v15 || v15.length < 25 || !v1h || v1h.length < 25) return null;
  // Usa a última vela fechada do 5M (penúltima da lista) para evitar sinais falsos antes do fechamento
  const ult = v5[v5.length - 2];
  const ema9 = calcEMA(v5.slice(-21, -1), 9);
  const ema21 = calcEMA(v5.slice(-31, -1), 21);
  const vwap = calcVWAP(v5.slice(0, -1));
  const ema15 = calcEMA(v15.slice(-30), 21);
  const ema1h = calcEMA(v1h.slice(-30), 21);
  const t15 = v15[v15.length - 1].c >= ema15 ? 'ALTA' : 'BAIXA';
  const t1h = v1h[v1h.length - 1].c >= ema1h ? 'ALTA' : 'BAIXA';

  const s12 = v5.slice(-14, -2);
  let sRng = 0, sVol = 0, min12 = Infinity, max12 = -Infinity;
  for (const item of s12) {
    sRng += (item.h - item.l);
    sVol += item.vol;
    if (item.l < min12) min12 = item.l;
    if (item.h > max12) max12 = item.h;
  }
  const medRng = sRng / 12, medVol = sVol / 12;
  const rng = Math.max(ult.h - ult.l, 0.00000001);
  const pctCorpo = Math.abs(ult.c - ult.o) / rng;
  const pavInf = (Math.min(ult.o, ult.c) - ult.l) / rng;
  const pavSup = (ult.h - Math.max(ult.o, ult.c)) / rng;

  let sinal = null;
  if (t1h === 'ALTA' && t15 === 'ALTA' && ult.c >= vwap) {
    if (ult.c > ult.o && rng >= medRng * 1.15 && pctCorpo >= 0.65 && ult.vol >= medVol * 1.25 && ult.c > max12) {
      sinal = { lado: 'LONG', setup: 'Rompimento c/ Volume', stop: ult.l - medRng * 0.25 };
    } else if (ult.l <= ema21 + medRng * 0.25 && ult.c > ema9 && pavInf >= 0.45 && ult.c > ult.o) {
      sinal = { lado: 'LONG', setup: 'Pullback EMA21/VWAP', stop: ult.l - medRng * 0.3 };
    } else if (ult.l < min12 && ult.c > min12 && pavInf >= 0.50) {
      sinal = { lado: 'LONG', setup: 'Sweep de Liquidez', stop: ult.l - medRng * 0.25 };
    }
  }
  if (!sinal && t1h === 'BAIXA' && t15 === 'BAIXA' && ult.c <= vwap) {
    if (ult.c < ult.o && rng >= medRng * 1.15 && pctCorpo >= 0.65 && ult.vol >= medVol * 1.25 && ult.c < min12) {
      sinal = { lado: 'SHORT', setup: 'Rompimento Baixa c/ Vol', stop: ult.h + medRng * 0.25 };
    } else if (ult.h >= ema21 - medRng * 0.25 && ult.c < ema9 && pavSup >= 0.45 && ult.c < ult.o) {
      sinal = { lado: 'SHORT', setup: 'Pullback EMA21/VWAP', stop: ult.h + medRng * 0.3 };
    } else if (ult.h > max12 && ult.c < max12 && pavSup >= 0.50) {
      sinal = { lado: 'SHORT', setup: 'Sweep de Topo', stop: ult.h + medRng * 0.25 };
    }
  }

  if (sinal) {
    const riscoUSD = BANCA_USDT * (RISCO_PCT / 100);
    const distPreco = Math.max(Math.abs(ult.c - sinal.stop), medRng * 0.5);
    const distPct = distPreco / ult.c;
    sinal.entrada = ult.c;
    sinal.stop = sinal.lado === 'LONG' ? ult.c - distPreco : ult.c + distPreco;
    sinal.alvo = sinal.lado === 'LONG' ? ult.c + distPreco * 2 : ult.c - distPreco * 2;
    sinal.posTotal = riscoUSD / distPct;
    sinal.alavMax = Math.max(1, Math.min(10, Math.floor(0.5 / distPct)));
  }
  return sinal;
}

async function rodar() {
  const d = new Date();
  const iniDia = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0);
  const alertas = [];

  for (const simb of PARES) {
    const v5 = await fetchKlines(simb, '5m', 300, iniDia);
    const v15 = await fetchKlines(simb, '15m', 35);
    const v1h = await fetchKlines(simb, '1h', 35);
    const sig = avaliarConfluencia(v5, v15, v1h);

    if (sig) {
      const nome = simb.replace('USDT', '/USDT');
      alertas.push(
        `${sig.lado === 'LONG' ? '🟢' : '🔴'} ${nome} (${sig.lado} - ${sig.setup})\n` +
        `Ent: $${usd(sig.entrada)} | Stop: $${usd(sig.stop)} | Alvo: $${usd(sig.alvo)}\n` +
        `Mão Total: $${sig.posTotal.toFixed(1)} | Alav. Máx: ${sig.alavMax}x`
      );
    }
  }

  if (alertas.length > 0) {
    await fetch(`https://ntfy.sh{radar_cripto_jocktan_2026}`, {
      method: 'POST',
      headers: {
        'Title': `Futuros 5M (${alertas.length} sinal)`,
        'Priority': 'high',
        'Tags': 'dart'
      },
      body: alertas.join('\n\n')
    });
  }
}

rodar();
