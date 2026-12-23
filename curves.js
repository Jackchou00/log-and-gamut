// Encoding curves for the log / camera colour spaces in this repository.
// Each function follows the forward encoding of the matching CTL transform or camera specification.

const CURVES = [];

function addCurve(name, encode) {
  CURVES.push({ name, encode });
}

function logC3(exposure, ei) {
  const blackSignal = 16 / 4095;
  const nominalEI = 400;
  const midGraySignal = 0.01;
  const encodingGain = 500 / 1023 * 0.525;
  const encodingOffset = 400 / 1023;
  const cut = 1 / 9;
  const slope = 1 / (cut * Math.LN10);
  const offset = Math.log10(cut) - slope * cut;
  const gain = ei / nominalEI;
  const gray = midGraySignal / gain;
  const encGain = (Math.log2(gain) * (0.89 - 1) / 3 + 1) * encodingGain;
  let encOffset = encodingOffset;
  let nz;

  for (let i = 0; i < 3; i += 1) {
    nz = ((95 / 1023 - encOffset) / encGain - offset) / slope;
    encOffset = encodingOffset - Math.log10(1 + nz) * encGain;
  }

  let ns = exposure * (midGraySignal * nominalEI / ei) / 0.18 + blackSignal;
  ns = (ns - blackSignal) / gray + nz;
  const out = ns > cut ? Math.log10(ns) : slope * ns + offset;
  return out * encGain + encOffset;
}

function dLog2(lin) {
  const H = 475;
  const a = 16.285770761945304;
  const k1 = 0.059439938321493;
  const b1 = 0.304985337243402;
  const k2 = 2.96093524549225;
  const b2 = 0.148314799066323;
  const inLimit1 = 0.18;
  const inLimit2 = 0.028961695254132;
  const highScale = H / (2 ** a - 1);
  const linLimit1 = highScale * (2 ** (a * b1) - 1);

  if (lin >= linLimit1) return Math.log2(lin / highScale + 1) / a;
  if (lin >= inLimit2) return k1 * Math.log2(lin / inLimit1) + b1;
  return k2 * (lin - inLimit2) + b2;
}

function sonyArchivedSLog(exposure, version, bits) {
  const scale = 2 ** bits - 1;
  const B = bits === 10 ? 64 : 256;
  const W = bits === 10 ? 940 : 3760;
  const AB = bits === 10 ? 90 : 360;
  const code = exposure => {
    const linearCut = version === 1 ? 0.9 * ((AB - B) / (W - B) - 0.030001222851889303) / 5
      : 0.9 * ((AB - B) / (W - B) - 0.030001222851889303) / 3.53881278538813;
    if (exposure < linearCut) {
      const divisor = version === 1 ? 5 : 3.53881278538813;
      return (B + (W - B) * (exposure / 0.9 * divisor + 0.030001222851889303)) / scale;
    }
    const multiplier = version === 1 ? 0.9 : 219 / 155 * 0.9;
    const q = exposure / multiplier + 0.037584;
    return (B + (W - B) * (0.646596 + 0.432699 * Math.log10(q))) / scale;
  };
  return code(exposure);
}

function logC2(x) {
  x /= 0.9;
  return x < 0
    ? -0.24136077 * Math.log10(1 - 87.099375 * x) + 0.092864125
    : 0.24136077 * Math.log10(87.099375 * x + 1) + 0.092864125;
}

function logC3Canon(x) {
  x /= 0.9;
  if (x < -0.014) return -0.36726845 * Math.log10(1 - 14.98325 * x) + 0.12783901;
  if (x <= 0.014) return 1.9754798 * x + 0.12512219;
  return 0.36726845 * Math.log10(14.98325 * x + 1) + 0.12240537;
}

function appleLog(x) {
  const R0 = -0.05641088;
  const Rt = 0.01;
  const c = 47.28711236;
  const b = 0.00964052;
  const g = 0.08550479;
  const d = 0.69336945;
  if (x >= Rt) return g * Math.log2(x + b) + d;
  if (x >= R0) return c * (x - R0) ** 2;
  return 0;
}

function slog3(x) {
  if (x >= 0.01125) {
    return (420 + Math.log10((x + 0.01) / 0.19) * 261.5) / 1023;
  }
  return (x * (171.2102946929 - 95) / 0.01125 + 95) / 1023;
}

function miLog(x) {
  const R0 = -0.09023729;
  const Rt = 0.01974185;
  if (x >= Rt) return 0.09271529 * Math.log2(x + 0.01384578) + 0.6729185;
  if (x >= R0) return 18.10531998 * (x - R0) ** 2;
  return 0;
}

function oLog(x) {
  return 0.139 * Math.log(x + 0.019) + 0.614;
}

function oLog2(x) {
  return 0.0855 * Math.log2(x + 0.0096) + 0.693;
}

function nikonNLog(x) {
  if (x < 0.328) {
    const shifted = x + 0.0075;
    const code = shifted < 0
      ? -650 * Math.pow(-shifted, 1 / 3)
      : 650 * Math.pow(shifted, 1 / 3);
    return code / 1023;
  }
  return (150 * Math.log(x) + 619) / 1023;
}

function vivoLog(x) {
  return x <= 0.006132
    ? 5.775961 * x + 0.092813
    : 0.265817 * Math.log10(5.558556 * x + 0.076581) + 0.382516;
}

// These entries follow the forward encoding functions in the repository's CTL transforms.
addCurve('ACEScc', x => {
  if (x <= 0) return -0.3584474886;
  if (x < 2 ** -15) return (Math.log2(2 ** -16 + x * 0.5) + 9.72) / 17.52;
  return (Math.log2(x) + 9.72) / 17.52;
});
addCurve('ACEScct', x => x <= 0.0078125
  ? 10.5402377416545 * x + 0.0729055341958355
  : (Math.log2(x) + 9.72) / 17.52);
addCurve('ACESproxy 10i', x => {
  const cv = x <= 2 ** -9.72 ? 64 : Math.max(64, Math.min(940, Math.round((Math.log2(x) + 2.5) * 50 + 425)));
  return cv / 1023;
});
addCurve('ACESproxy 12i', x => {
  const cv = x <= 2 ** -9.72 ? 256 : Math.max(256, Math.min(3760, Math.round((Math.log2(x) + 2.5) * 200 + 1700)));
  return cv / 4095;
});

[160, 200, 250, 320, 400, 500, 640, 800, 1000, 1280].forEach(ei => {
  addCurve(`ARRI LogC3 EI ${ei}`, x => logC3(x, ei));
});
addCurve('ARRI LogC4', x => {
  const a = (2 ** 18 - 16) / 117.45;
  const b = (1023 - 95) / 1023;
  const c = 95 / 1023;
  const s = (7 * Math.LN2 * 2 ** (7 - 14 * c / b)) / (a * b);
  const t = (2 ** (14 * (-c / b) + 6) - 64) / a;
  return x < t ? (x - t) / s : (Math.log2(a * x + 64) - 6) / 14 * b + c;
});
addCurve('Apple Log', appleLog);
addCurve('Blackmagic Film Gen 5', x => x < 0.005
  ? 8.283605932402494 * x + 0.09246575342465753
  : 0.08692876065491224 * Math.log(x + 0.005494072432257808) + 0.5300133392291939);
addCurve('Canon Log 2', logC2);
addCurve('Canon Log 3', logC3Canon);
addCurve('DJI D-Log', x => x <= 0.0078
  ? 6.025 * x + 0.0929
  : Math.log10(x * 0.9892 + 0.0108) * 0.256663 + 0.584555);
addCurve('DJI D-Log 2', dLog2);
addCurve('Fujifilm F-Log', x => x < 0.00089
  ? 8.735631 * x + 0.092864
  : 0.344676 * Math.log10(0.555556 * x + 0.009468) + 0.790453);
addCurve('Fujifilm F-Log2', x => x < 0.000889
  ? 8.799461 * x + 0.092864
  : 0.245281 * Math.log10(5.555556 * x + 0.064829) + 0.384316);
addCurve('Huawei H-Log', x => x >= 0.01
  ? 0.2902 * Math.log10(5.555556 * x + 0.035852) + 0.470634
  : x >= -0.012179 ? 7.624634 * x + 0.092864 : 0);
addCurve('Insta360 iLog', x => x < 0.01104854
  ? 5.77837328 * x + 0.09055934
  : 0.280055 * Math.log10(x + 0.01) + 0.623992);
addCurve('Leica L-Log', x => x > 0.006
  ? 0.27 * Math.log10(1.3 * x + 0.0115) + 0.6
  : 8 * x + 0.09);
addCurve('Nikon N-Log', nikonNLog);
addCurve('Oppo O-Log', oLog);
addCurve('Oppo O-Log2', oLog2);
addCurve('Panasonic V-Log', x => x < 0.01
  ? 5.6 * x + 0.125
  : 0.241514 * Math.log10(x + 0.00873) + 0.598206);
addCurve('RED Log3G10', x => {
  const v = x + 0.01;
  return v < 0 ? v * 15.1927 : 0.224282 * Math.log10(v * 155.975327 + 1);
});
addCurve('Sony S-Log1 (10-bit)', x => sonyArchivedSLog(x, 1, 10));
addCurve('Sony S-Log1 (12-bit)', x => sonyArchivedSLog(x, 1, 12));
addCurve('Sony S-Log2 (10-bit)', x => sonyArchivedSLog(x, 2, 10));
addCurve('Sony S-Log2 (12-bit)', x => sonyArchivedSLog(x, 2, 12));
// The S-Gamut3 / S-Gamut3.Cine and VENICE S-Log3 transforms share the same
// transfer function, so they are represented by a single entry.
addCurve('Sony S-Log3', slog3);
addCurve('Xiaomi Mi-Log', miLog);
addCurve('Vivo Log', vivoLog);
