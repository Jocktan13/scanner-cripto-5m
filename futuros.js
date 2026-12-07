const TOPICO_NTFY = 'radar_cripto_jocktan_2026';
const BANCA_USDT = 100;
const RISCO_PCT = 1.5;

const PARES = [
  'PAXGUSDT','BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','DOGEUSDT','ADAUSDT','AVAXUSDT','LINKUSDT',
  'DOTUSDT','LTCUSDT','BCHUSDT','NEARUSDT','APTUSDT','OPUSDT','ARBUSDT','INJUSDT','SUIUSDT','TIAUSDT','PEPEUSDT'
];

function usd(v) {
  var d = v < 0.001 ? 8 : (v < 1 ? 5 : (v < 10 ? 4 : 2));
  return v.toFixed(d);
}

function calcEMA(velas, per) {
  var k = 2 / (per + 1), ema = velas[0].c;
  for (var i = 1; i < velas.length; i++) ema = velas[i].c * k + ema * (1 - k);
  return ema;
}

function calcVWAP(velas) {
  var pv = 0, vol = 0;
  for (var i = 0; i < velas.length; i++) {
    var tp = (velas[i].h + velas[i].l + velas[i].c) / 3;
    pv += tp * velas[i].vol; vol += velas[i].vol;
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
  } catch (e) { return null; }
}

function avaliarConfluencia(v5, v15, v1h) {
  if (!v5 || v5.length < 25 || !v15 || v15.length < 25 || !v1h || v1h.length < 25) return null;
  var ult = v5[v5.length - 2];
  var ema9 = calcEMA(v5.slice(-21, -1), 9), ema21 = calcEMA(v5.slice(-31, -1), 21);
  var vwap = calcVWAP(v5.slice(0, -1));
  var ema15 = calcEMA(v15.slice(-30), 21), ema1h = calcEMA(v1h.slice(-30), 21);
  var t15 = v15[v15.length - 1].c >= ema15 ? 'ALTA' : 'BAIXA';
  var t1h = v1h[v1h.length - 1].c >= ema1h ? 'ALTA' : 'BAIXA';

  var s12 = v5.slice(-14, -2), sRng = 0, sVol = 0, min12 = Infinity, max12 = -Infinity;
  for (var i = 0; i < s12.length; i++) {
    sRng += (s12[i].h - s12[i].l); sVol += s12[i].vol;
    if (s12[i].l < min12) min12 = s12[i].l;
    if (s12[i].h > max12) max12 = s12[i].h;
  }
  var medRng = sRng / 12, medVol = sVol / 12;
  var rng = Math.max(ult.h - ult.l, 0.00000001), pctCorpo = Math.abs(ult.c - ult.o) / rng;
  var pavInf = (Math.min(ult.o, ult.c) - ult.l) / rng, pavSup = (ult.h - Math.max(ult.o, ult.c)) / rng;

  var sinal = null;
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
    var riscoUSD = BANCA_USDT * (RISCO_PCT / 100);
    var distPreco = Math.max(Math.abs(ult.c - sinal.stop), medRng * 0.5);
    var distPct = distPreco / ult.c;
    sinal.entrada = ult.c;
    sinal.stop = sinal.lado === 'LONG' ? ult.c - distPreco : ult.c + distPreco;
    sinal.alvo = sinal.lado === 'LONG' ? ult.c + distPreco * 2 : ult.c - distPreco * 2;
    sinal.posTotal = riscoUSD / distPct;
    sinal.alavMax = Math.max(1, Math.min(10, Math.floor(0.5 / distPct)));
  }
  return sinal;
}

async function rodar() {
  var d = new Date(), iniDia = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0);
  var alertas = [];

  for (var i = 0; i < PARES.length; i++) {
    var simb = PARES[i];
    var v5 = await fetchKlines(simb, '5m', 300, iniDia);
    var v15 = await fetchKlines(simb, '15m', 35);
    var v1h = await fetchKlines(simb, '1h', 35);
    var sig = avaliarConfluencia(v5, v15, v1h);

    if (sig) {
      var nome = simb.replace('USDT', '/USDT');
      alertas.push(
        (sig.lado === 'LONG' ? 'LONG ' : 'SHORT ') + nome + ' (' + sig.setup + ')\n' +
        'Ent: $' + usd(sig.entrada) + ' | Stop: $' + usd(sig.stop) + ' | Alvo: $' + usd(sig.alvo) + '\n' +
        'Mao: $' + sig.posTotal.toFixed(1) + ' | Alav Max: ' + sig.alavMax + 'x'
      );
    }
  }

    var msgFinal = alertas.length > 0
    ? alertas.join('\n\n')
    : 'Teste Nuvem OK! O GitHub Actions varreu as 21 moedas (incluindo PAXG) e esta conectado ao seu ntfy.';

  var urlNtfy = ['https:/', 'ntfy.sh', TOPICO_NTFY].join('/');
  await fetch(urlNtfy, {
    method: 'POST',
    headers: {
      'Title': 'Futuros 5M (' + alertas.length + ' sinal)',
      'Priority': 'high',
      'Tags': 'dart'
    },
    body: msgFinal
  });
}

rodar();

