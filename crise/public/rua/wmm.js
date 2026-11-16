// Declinacao magnetica pelo World Magnetic Model WMM-2025 (NOAA/BGS, epoca 2025.0, valido ate 2030).
// A bussola do celular aponta para o norte magnetico; os rumos do Modo Rua sao pelo norte verdadeiro. Sem correcao, a
// seta erra a declinacao local (Fortaleza ~ -21 graus). Algoritmo do geomag.c da NOAA; coeficientes do arquivo oficial
// WMM-2025.COF (11/13/2024), conferidos contra a biblioteca pygeomag (frontend/src/wmm.test.js).
const EPOCA = 2025.0;
// [n, m, g, h, g_ano, h_ano] em nT e nT/ano
const COEF = [[1,0,-29351.8,0.0,12.0,0.0],[1,1,-1410.8,4545.4,9.7,-21.5],[2,0,-2556.6,0.0,-11.6,0.0],[2,1,2951.1,-3133.6,-5.2,-27.7],[2,2,1649.3,-815.1,-8.0,-12.1],[3,0,1361.0,0.0,-1.3,0.0],[3,1,-2404.1,-56.6,-4.2,4.0],[3,2,1243.8,237.5,0.4,-0.3],[3,3,453.6,-549.5,-15.6,-4.1],[4,0,895.0,0.0,-1.6,0.0],[4,1,799.5,278.6,-2.4,-1.1],[4,2,55.7,-133.9,-6.0,4.1],[4,3,-281.1,212.0,5.6,1.6],[4,4,12.1,-375.6,-7.0,-4.4],[5,0,-233.2,0.0,0.6,0.0],[5,1,368.9,45.4,1.4,-0.5],[5,2,187.2,220.2,0.0,2.2],[5,3,-138.7,-122.9,0.6,0.4],[5,4,-142.0,43.0,2.2,1.7],[5,5,20.9,106.1,0.9,1.9],[6,0,64.4,0.0,-0.2,0.0],[6,1,63.8,-18.4,-0.4,0.3],[6,2,76.9,16.8,0.9,-1.6],[6,3,-115.7,48.8,1.2,-0.4],[6,4,-40.9,-59.8,-0.9,0.9],[6,5,14.9,10.9,0.3,0.7],[6,6,-60.7,72.7,0.9,0.9],[7,0,79.5,0.0,-0.0,0.0],[7,1,-77.0,-48.9,-0.1,0.6],[7,2,-8.8,-14.4,-0.1,0.5],[7,3,59.3,-1.0,0.5,-0.8],[7,4,15.8,23.4,-0.1,0.0],[7,5,2.5,-7.4,-0.8,-1.0],[7,6,-11.1,-25.1,-0.8,0.6],[7,7,14.2,-2.3,0.8,-0.2],[8,0,23.2,0.0,-0.1,0.0],[8,1,10.8,7.1,0.2,-0.2],[8,2,-17.5,-12.6,0.0,0.5],[8,3,2.0,11.4,0.5,-0.4],[8,4,-21.7,-9.7,-0.1,0.4],[8,5,16.9,12.7,0.3,-0.5],[8,6,15.0,0.7,0.2,-0.6],[8,7,-16.8,-5.2,-0.0,0.3],[8,8,0.9,3.9,0.2,0.2],[9,0,4.6,0.0,-0.0,0.0],[9,1,7.8,-24.8,-0.1,-0.3],[9,2,3.0,12.2,0.1,0.3],[9,3,-0.2,8.3,0.3,-0.3],[9,4,-2.5,-3.3,-0.3,0.3],[9,5,-13.1,-5.2,0.0,0.2],[9,6,2.4,7.2,0.3,-0.1],[9,7,8.6,-0.6,-0.1,-0.2],[9,8,-8.7,0.8,0.1,0.4],[9,9,-12.9,10.0,-0.1,0.1],[10,0,-1.3,0.0,0.1,0.0],[10,1,-6.4,3.3,0.0,0.0],[10,2,0.2,0.0,0.1,-0.0],[10,3,2.0,2.4,0.1,-0.2],[10,4,-1.0,5.3,-0.0,0.1],[10,5,-0.6,-9.1,-0.3,-0.1],[10,6,-0.9,0.4,0.0,0.1],[10,7,1.5,-4.2,-0.1,0.0],[10,8,0.9,-3.8,-0.1,-0.1],[10,9,-2.7,0.9,-0.0,0.2],[10,10,-3.9,-9.1,-0.0,-0.0],[11,0,2.9,0.0,0.0,0.0],[11,1,-1.5,0.0,-0.0,-0.0],[11,2,-2.5,2.9,0.0,0.1],[11,3,2.4,-0.6,0.0,-0.0],[11,4,-0.6,0.2,0.0,0.1],[11,5,-0.1,0.5,-0.1,-0.0],[11,6,-0.6,-0.3,0.0,-0.0],[11,7,-0.1,-1.2,-0.0,0.1],[11,8,1.1,-1.7,-0.1,-0.0],[11,9,-1.0,-2.9,-0.1,0.0],[11,10,-0.2,-1.8,-0.1,0.0],[11,11,2.6,-2.3,-0.1,0.0],[12,0,-2.0,0.0,0.0,0.0],[12,1,-0.2,-1.3,0.0,-0.0],[12,2,0.3,0.7,-0.0,0.0],[12,3,1.2,1.0,-0.0,-0.1],[12,4,-1.3,-1.4,-0.0,0.1],[12,5,0.6,-0.0,-0.0,-0.0],[12,6,0.6,0.6,0.1,-0.0],[12,7,0.5,-0.1,-0.0,-0.0],[12,8,-0.1,0.8,0.0,0.0],[12,9,-0.4,0.1,0.0,-0.0],[12,10,-0.2,-1.0,-0.1,-0.0],[12,11,-1.3,0.1,-0.0,0.0],[12,12,-0.7,0.2,-0.1,-0.1]];
const MAX = 12, DTR = Math.PI / 180;
const A = 6378.137, B = 6356.7523142, RE = 6371.2, A2 = A * A, B2 = B * B, C2 = A2 - B2, A4 = A2 * A2, B4 = B2 * B2, C4 = A4 - B4;
const matriz = () => Array.from({ length: MAX + 1 }, () => new Float64Array(MAX + 1));

// coeficientes de Schmidt normalizados (c[m][n] = g; c[n][m-1] = h), calculados uma vez
const c = matriz(), cd = matriz(), k = matriz(), snorm = matriz(), fn = new Float64Array(MAX + 1), fm = new Float64Array(MAX + 1);
for (const [n, m, g, h, gd, hd] of COEF) {
  c[m][n] = g; cd[m][n] = gd;
  if (m !== 0) { c[n][m - 1] = h; cd[n][m - 1] = hd; }
}
snorm[0][0] = 1;
for (let n = 1; n <= MAX; n++) {
  snorm[0][n] = (snorm[0][n - 1] * (2 * n - 1)) / n;
  let j = 2;
  for (let m = 0; m <= n; m++) {
    k[m][n] = ((n - 1) * (n - 1) - m * m) / ((2 * n - 1) * (2 * n - 3));
    if (m > 0) {
      const flnmj = ((n - m + 1) * j) / (n + m);
      snorm[m][n] = snorm[m - 1][n] * Math.sqrt(flnmj);
      j = 1;
      c[n][m - 1] *= snorm[m][n];
      cd[n][m - 1] *= snorm[m][n];
    }
    c[m][n] *= snorm[m][n];
    cd[m][n] *= snorm[m][n];
  }
  fn[n] = n + 1; fm[n] = n;
}
k[1][1] = 0;

/** Ano decimal (2026,87...) de um instante em ms. */
export function anoDecimal(ms) {
  const d = new Date(ms), ano = d.getUTCFullYear();
  const ini = Date.UTC(ano, 0, 1), fim = Date.UTC(ano + 1, 0, 1);
  return ano + (ms - ini) / (fim - ini);
}

/** Declinacao magnetica em graus (positiva = norte magnetico a leste do verdadeiro) no ponto, altitude em km. */
export function declinacao(lat, lon, ano, altKm = 0) {
  const dt = ano - EPOCA;
  const la = Math.max(-89.999, Math.min(89.999, lat)) * DTR, lo = lon * DTR;
  const srlon = Math.sin(lo), crlon = Math.cos(lo), srlat = Math.sin(la), crlat = Math.cos(la);
  const srlat2 = srlat * srlat, crlat2 = crlat * crlat;
  // geodetico (WGS84) -> esferico
  const q = Math.sqrt(A2 - C2 * srlat2), q1 = altKm * q, q2 = ((q1 + A2) / (q1 + B2)) ** 2;
  const ct = srlat / Math.sqrt(q2 * crlat2 + srlat2), st = Math.sqrt(1 - ct * ct);
  const r = Math.sqrt(altKm * altKm + 2 * q1 + (A4 - C4 * srlat2) / (q * q));
  const d = Math.sqrt(A2 * crlat2 + B2 * srlat2);
  const ca = (altKm + d) / r, sa = (C2 * crlat * srlat) / (r * d);
  const sp = new Float64Array(MAX + 1), cp = new Float64Array(MAX + 1);
  sp[0] = 0; cp[0] = 1; sp[1] = srlon; cp[1] = crlon;
  for (let m = 2; m <= MAX; m++) { sp[m] = sp[1] * cp[m - 1] + cp[1] * sp[m - 1]; cp[m] = cp[1] * cp[m - 1] - sp[1] * sp[m - 1]; }
  const p = matriz(), dp = matriz();
  p[0][0] = 1;
  const aor = RE / r;
  let ar = aor * aor, br = 0, bt = 0, bp = 0;
  for (let n = 1; n <= MAX; n++) {
    ar *= aor;
    for (let m = 0; m <= n; m++) {
      if (n === m) { p[m][n] = st * p[m - 1][n - 1]; dp[m][n] = st * dp[m - 1][n - 1] + ct * p[m - 1][n - 1]; }
      else if (n === 1 && m === 0) { p[m][n] = ct * p[m][n - 1]; dp[m][n] = ct * dp[m][n - 1] - st * p[m][n - 1]; }
      else {
        if (m > n - 2) { p[m][n - 2] = 0; dp[m][n - 2] = 0; }
        p[m][n] = ct * p[m][n - 1] - k[m][n] * p[m][n - 2];
        dp[m][n] = ct * dp[m][n - 1] - st * p[m][n - 1] - k[m][n] * dp[m][n - 2];
      }
      const g = c[m][n] + dt * cd[m][n], h = m !== 0 ? c[n][m - 1] + dt * cd[n][m - 1] : 0;
      const par = ar * p[m][n];
      const t1 = m === 0 ? g * cp[m] : g * cp[m] + h * sp[m];
      const t2 = m === 0 ? g * sp[m] : g * sp[m] - h * cp[m];
      bt -= ar * t1 * dp[m][n];
      bp += fm[m] * t2 * par;
      br += fn[n] * t1 * par;
    }
  }
  bp /= st;
  const bx = -bt * ca - br * sa, by = bp;
  return Math.atan2(by, bx) / DTR;
}
