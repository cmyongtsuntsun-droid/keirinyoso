/* 自転車工学・ランキング評価の無料ツール (計算ロジック + 画面連携)。
 * 計算は純関数にして node でもテストできるようにしている (tests/test_tools_js.py)。
 * 理論値の計算であり、実際の走行・競走結果を予測するものではない。 */
(function (root) {
  "use strict";

  function isPos(n) { return typeof n === "number" && isFinite(n) && n > 0; }

  /* ギア比・1回転の進距離・理論速度。tireMm はタイヤ外周長(mm) */
  function gearCalc(o) {
    if (!isPos(o.front) || !isPos(o.rear) || !isPos(o.cadence) || !isPos(o.tireMm)) {
      return { error: "歯数・ケイデンス・タイヤ外周長は正の数で入力してください" };
    }
    var ratio = o.front / o.rear;
    var developmentM = ratio * o.tireMm / 1000;
    return {
      ratio: ratio,
      developmentM: developmentM,
      speedKmh: developmentM * o.cadence * 60 / 1000,
      distance100M: developmentM * 100
    };
  }

  /* ギアインチ = ギア比 x ホイール直径(inch) */
  function gearInches(front, rear, wheelInch) {
    if (!isPos(front) || !isPos(rear) || !isPos(wheelInch)) { return { error: "正の数で入力してください" }; }
    return front / rear * wheelInch;
  }

  function lapsFor(distanceM, bankM) {
    if (!isPos(distanceM) || !isPos(bankM)) { return { error: "距離と周長は正の数で入力してください" }; }
    return distanceM / bankM;
  }

  function lapDistance(bankM, laps) {
    if (!isPos(bankM) || !isPos(laps)) { return { error: "周長と周回数は正の数で入力してください" }; }
    return bankM * laps;
  }

  function avgSpeedKmh(distanceM, seconds) {
    if (!isPos(distanceM) || !isPos(seconds)) { return { error: "距離と時間は正の数で入力してください" }; }
    return distanceM / seconds * 3.6;
  }

  /* NDCG@k。rels は「予測順に並べた」実際の関連度。ゲインは 2^rel - 1 (LightGBM 既定) */
  function ndcgAtK(rels, k) {
    if (!Array.isArray(rels) || rels.length === 0) { return { error: "関連度を入力してください" }; }
    var n = Math.min(k, rels.length);
    function dcg(list) {
      var s = 0;
      for (var i = 0; i < n; i++) { s += (Math.pow(2, list[i]) - 1) / (Math.log(i + 2) / Math.LN2); }
      return s;
    }
    var ideal = rels.slice().sort(function (a, b) { return b - a; });
    var idcg = dcg(ideal);
    return idcg === 0 ? 0 : dcg(rels) / idcg;
  }

  /* ライン構成 (各ラインの人数) から車番・役割を割り当てる。架空の選手を想定した学習用 */
  function buildLines(sizes) {
    if (!Array.isArray(sizes) || sizes.length === 0) { return { error: "ラインの人数を入力してください" }; }
    var total = 0;
    for (var i = 0; i < sizes.length; i++) {
      if (!Number.isInteger(sizes[i]) || sizes[i] < 1) { return { error: "各ラインは1人以上の整数で入力してください" }; }
      total += sizes[i];
    }
    if (total > 9) { return { error: "合計は9人以内にしてください (競輪は最大9車立て)" }; }
    var car = 1, solo = 0, maxSize = 0, lines = [];
    sizes.forEach(function (size) {
      var line = [];
      for (var p = 0; p < size; p++) {
        var role = size === 1 ? "単騎" : ["先頭", "番手", "三番手", "4番手"][Math.min(p, 3)];
        line.push({ car: car++, role: role });
      }
      if (size === 1) { solo++; }
      maxSize = Math.max(maxSize, size);
      lines.push(line);
    });
    return { lines: lines, groups: lines.length, solo: solo, maxSize: maxSize };
  }

  var api = { gearCalc: gearCalc, gearInches: gearInches, lapsFor: lapsFor,
              lapDistance: lapDistance, avgSpeedKmh: avgSpeedKmh, ndcgAtK: ndcgAtK,
              buildLines: buildLines };

  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.KeirinTools = api;

  /* ---- 画面連携 (data-tool 属性を持つフォームを初期化) ---- */
  function num(form, name) { return parseFloat(form.elements[name].value); }
  function show(form, html) { form.querySelector(".tool-result").textContent = html; }
  function fmt(v, d) { return v.toFixed(d); }

  function bind(form) {
    var kind = form.getAttribute("data-tool");
    function run() {
      var r, text;
      if (kind === "gear") {
        r = gearCalc({ front: num(form, "front"), rear: num(form, "rear"),
                       cadence: num(form, "cadence"), tireMm: num(form, "tire") });
        text = r.error || ("ギア比 " + fmt(r.ratio, 2) + " / 1回転 " + fmt(r.developmentM, 2) +
          " m / 理論速度 " + fmt(r.speedKmh, 2) + " km/h / 100回転 " + fmt(r.distance100M, 1) + " m");
        var gi = gearInches(num(form, "front"), num(form, "rear"), 27);
        if (typeof gi === "number") { text += " / ギアインチ " + fmt(gi, 1) + " (27インチ換算)"; }
      } else if (kind === "bank") {
        var laps = lapsFor(num(form, "distance"), num(form, "bank"));
        text = laps.error || (num(form, "distance") + " m は 周長 " + num(form, "bank") +
          " m のバンクで " + fmt(laps, 2) + " 周");
      } else if (kind === "speed") {
        r = avgSpeedKmh(num(form, "distance"), num(form, "seconds"));
        text = r.error || ("平均速度 " + fmt(r, 2) + " km/h");
      } else if (kind === "ndcg") {
        var rels = form.elements.rels.value.split(/[ ,、]+/).filter(Boolean).map(Number);
        if (rels.some(function (x) { return !isFinite(x) || x < 0; })) {
          text = "関連度は0以上の数をカンマ区切りで入力してください";
        } else {
          r = ndcgAtK(rels, num(form, "k"));
          text = r.error || ("NDCG@" + num(form, "k") + " = " + fmt(r, 4));
        }
      } else if (kind === "lines") {
        var sizes = form.elements.sizes.value.split(/[ ,、-]+/).filter(Boolean).map(Number);
        r = buildLines(sizes);
        text = r.error || (r.lines.map(function (l) {
          return l.map(function (m) { return m.car + "番(" + m.role + ")"; }).join("→");
        }).join("　｜　") + "　／ ライン数 " + r.groups + "・単騎 " + r.solo + "人・最大 " + r.maxSize + "人");
      }
      show(form, text);
    }
    form.addEventListener("input", run);
    form.addEventListener("submit", function (e) { e.preventDefault(); run(); });
    run();
  }

  if (typeof document !== "undefined") {
    document.addEventListener("DOMContentLoaded", function () {
      Array.prototype.forEach.call(document.querySelectorAll("form[data-tool]"), bind);
    });
  }
})(typeof window !== "undefined" ? window : this);
