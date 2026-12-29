/* 競輪AI予想サイト フロントエンドロジック
 * ビルド時に埋め込まれた window.KEIRIN_DATA (静的データ) を描画する。
 * サーバー通信は一切行わないゼロサーバーコスト構成。
 */
(function () {
  "use strict";

  var DATA = window.KEIRIN_DATA;
  if (!DATA) {
    document.getElementById("race-area").innerHTML =
      '<p class="loading">data/data.js が見つかりません。run_all.py を実行してサイトをビルドしてください。</p>';
    return;
  }

  var FEATURE_LABELS = {
    car_no: "車番", class_code: "級班", kyoso_tokuten: "競走得点",
    recent_win_rate: "直近勝率", recent_2rate: "直近2連対率", recent_3rate: "直近3連対率",
    style_code: "脚質", nige_count: "逃げ回数", makuri_count: "捲り回数",
    sashi_count: "差し回数", mark_count: "マーク回数", back_count: "バック回数(B)",
    is_line_head: "ライン先頭", is_second: "番手", is_third: "三番手", is_solo: "単騎",
    line_size: "ライン人数", line_head_b: "ライン先頭のB回数",
    venue_id: "競輪場", bank_length: "バンク周長", straight_length: "直線距離",
    grade_code: "グレード", weather_code: "天候", wind_speed: "風速", race_no: "レース番号"
  };

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  /* 予想対象日のリストへ正規化 (週間 {days:[...]} / 単日 {date,venues} 両対応) */
  var DAYS = (DATA.predictions && DATA.predictions.days)
    ? DATA.predictions.days
    : [DATA.predictions];
  var activeDay = 0;      // 表示中の日付インデックス
  var activeVenue = 0;    // 表示中の会場インデックス
  var raceSort = "no";    // レースの並び替え ("no"=レース順 / "conf"=AI信頼度順)

  var STYLE_DESC = { "逃": "先行", "両": "自在", "追": "追い込み" };

  var WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
  function fmtDate(iso) {
    var parts = String(iso).split("-");
    if (parts.length !== 3) { return iso; }
    var d = new Date(+parts[0], +parts[1] - 1, +parts[2]);
    return (+parts[1]) + "/" + (+parts[2]) + "(" + WEEKDAYS[d.getDay()] + ")";
  }

  function currentDay() { return DAYS[activeDay]; }

  /* レースの本命(予測1位)のエントリを返す */
  function axisEntry(race) {
    return race.entries.slice().sort(function (a, b) {
      return a.pred_rank - b.pred_rank;
    })[0];
  }

  /* ---- 本日のAI注目レース TOP (今見る理由・回遊導線) ---- */
  function renderFeatured() {
    var el = document.getElementById("featured-band");
    if (!el) { return; }
    var list = [];
    currentDay().venues.forEach(function (v, vi) {
      v.races.forEach(function (r, ri) {
        list.push({ vi: vi, ri: ri, venue: v.venue_name,
          race_no: r.race_no, grade: r.grade, ax: axisEntry(r) });
      });
    });
    list.sort(function (a, b) { return b.ax.win_prob - a.ax.win_prob; });
    list = list.slice(0, 5);
    if (!list.length) { el.innerHTML = ""; return; }
    el.innerHTML = '<h2 class="section-title">🔥 ' +
      window.keirinFeaturedPrefix(currentDay().date, fmtDate(currentDay().date)) +
      'AI注目レース TOP' + list.length +
      "</h2><div class=\"featured-grid\">" + list.map(function (f, i) {
        return '<button class="featured-card" data-vi="' + f.vi + '" data-ri="' + f.ri +
          '"><span class="featured-rank">' + (i + 1) + "</span>" +
          '<span class="featured-main"><b>' + esc(f.venue) + " " + f.race_no +
          'R</b> <small>' + esc(f.grade) + "</small><br>" +
          '<span class="featured-pick">◎' + f.ax.car_no + " " + esc(f.ax.racer_name) +
          "</span></span>" +
          '<span class="featured-prob">' + f.ax.win_prob.toFixed(1) + "%</span></button>";
      }).join("") + "</div>";
    el.querySelectorAll(".featured-card").forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeVenue = +btn.dataset.vi;
        raceSort = "no";
        renderVenueNav();
        renderRaces();
        var cards = document.querySelectorAll("#race-area .race-card");
        var target = cards[+btn.dataset.ri];
        if (target) {
          target.classList.add("open");
          target.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      });
    });
  }

  /* 軸選手のライン内役割ごとの解説 (render_race.py ROLE_CLAUSE と同一) */
  var ROLE_CLAUSE = {
    "先頭": "ライン先頭として主導権を握る展開が想定され、",
    "番手": "ライン番手で前を追走し差しの勝機をうかがう位置で、",
    "三番手": "ライン三番手の位置で、",
    "4番手": "ライン4番手の位置で、",
    "単騎": "単騎で戦術的な支援を受けられない一戦で、"
  };

  /* レースのAI解説テキスト (予想根拠・滞在時間向上) */
  function raceComment(race) {
    var sorted = race.entries.slice().sort(function (a, b) { return a.pred_rank - b.pred_rank; });
    var ax = sorted[0];
    var sub = sorted[1];
    var styleDesc = STYLE_DESC[ax.style] || ax.style;
    var txt = "AIは" + ax.car_no + "番 " + esc(ax.racer_name) + "(" + esc(ax.klass) +
      "・" + styleDesc + ")を本命◎に評価。AI相対スコアは" + ax.win_prob.toFixed(1) + "%。";
    var roleClause = ROLE_CLAUSE[ax.line_role];
    if (roleClause) {
      txt += roleClause + (ax.back_count
        ? "バック回数(B)" + ax.back_count + "回の近況も踏まえた軸。"
        : "近況のバック実績は乏しい軸。");
    }
    if (sub) {
      txt += "相手本線は" + sub.car_no + "番 " + esc(sub.racer_name) +
        "を中心に、ライン構成「" + esc(race.line_disp) + "」の流れに注目。";
    }
    return txt;
  }

  function raceCommentBlock(race) {
    return '<div class="race-comment"><h4>AI解説</h4><p>' + raceComment(race) + "</p></div>";
  }

  /* ---- 共有 / トースト通知 (スマホでの回遊・拡散を後押し) ---- */
  function showToast(msg) {
    var t = document.getElementById("app-toast");
    if (!t) {
      t = document.createElement("div");
      t.id = "app-toast";
      document.body.appendChild(t);
    }
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(function () { t.classList.remove("show"); }, 1800);
  }

  function shareRace(venueName, race) {
    var ax = axisEntry(race);
    var text = venueName + " " + race.race_no + "R  AI本命◎" + ax.car_no + " " +
      ax.racer_name + "(AI相対スコア" + ax.win_prob.toFixed(1) + "%)  #競輪AI予想";
    var url = location.origin + location.pathname;
    if (navigator.share) {
      navigator.share({ title: "KEIRIN AI 予想", text: text, url: url }).catch(function () {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text + " " + url).then(function () {
        showToast("コピーしました");
      }).catch(function () {});
    }
  }

  /* ---- 統計バンド ---- */
  function renderStats() {
    var bt = DATA.backtest;
    var day = currentDay();
    var nRaces = day.venues.reduce(function (a, v) { return a + v.races.length; }, 0);
    var cards = [
      { v: fmtDate(day.date), l: "予想対象日" },
      { v: nRaces + "R", l: "この日の予想レース数" },
      { v: bt.win_hit_rate + "%", l: "1着的中率 (シミュレーション検証)" },
      { v: bt.sanrentan_hit_rate + "%", l: "3連単的中率 (シミュレーション検証)" },
      { v: bt.recovery_rate + "%", l: "3連単回収率 (シミュレーション検証)" }
    ];
    document.getElementById("stats-band").innerHTML = cards.map(function (c) {
      return '<div class="stat-card"><div class="value">' + esc(c.v) +
        '</div><div class="label">' + esc(c.l) + "</div></div>";
    }).join("");
  }

  /* ---- 日付タブ (本日起点の1週間) ---- */
  function renderDateNav() {
    var nav = document.getElementById("date-nav");
    if (!nav || DAYS.length <= 1) { if (nav) { nav.style.display = "none"; } return; }
    nav.innerHTML = DAYS.map(function (d, i) {
      var label = window.keirinDayLabel(d.date, fmtDate(d.date));
      return '<button class="date-tab' + (i === activeDay ? " active" : "") +
        '" data-idx="' + i + '">' + esc(label) + "</button>";
    }).join("");
    nav.querySelectorAll(".date-tab").forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeDay = +btn.dataset.idx;
        activeVenue = 0;
        raceSort = "no";
        renderDateNav();
        renderStats();
        renderFeatured();
        renderVenueNav();
        renderRaces();
      });
    });
  }

  /* ---- 会場タブ ---- */
  function renderVenueNav() {
    var nav = document.getElementById("venue-nav");
    nav.innerHTML = currentDay().venues.map(function (v, i) {
      return '<button class="venue-tab' + (i === activeVenue ? " active" : "") +
        '" data-idx="' + i + '">' + esc(v.venue_name) +
        ' <small>' + v.bank_length + "m</small></button>";
    }).join("");
    nav.querySelectorAll(".venue-tab").forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeVenue = +btn.dataset.idx;
        renderVenueNav();
        renderRaces();
      });
    });
  }

  /* ---- 出走表 ---- */
  function entryRow(e) {
    var markCls = e.pred_rank <= 3 ? " mark-" + e.pred_rank : "";
    var rowCls = e.pred_rank <= 2 ? ' class="pred-' + e.pred_rank + '"' : "";
    return "<tr" + rowCls + ">" +
      '<td><span class="lane-badge lane-' + e.car_no + '">' + e.car_no + "</span></td>" +
      '<td><span class="mark' + markCls + '">' + esc(e.mark) + "</span></td>" +
      '<td class="racer-name"><a class="racer-link" href="racer/' + e.racer_id +
      '.html" title="' + esc(e.racer_name) + 'の選手分析">' + esc(e.racer_name) + "</a>" +
      ' <span class="klass-' + esc(e.klass) + '">' + esc(e.klass) + "</span></td>" +
      "<td>" + e.kyoso_tokuten.toFixed(2) + "</td>" +
      "<td>" + e.recent_win_rate.toFixed(1) + "</td>" +
      "<td>" + e.recent_2rate.toFixed(1) + "</td>" +
      "<td>" + esc(e.style) + "</td>" +
      "<td>" + e.back_count + "</td>" +
      "<td>" + esc(e.line_role) + "</td>" +
      '<td><div class="prob-bar-wrap"><div class="prob-bar"><i style="width:' +
      Math.min(e.win_prob, 100) + '%"></i></div>' +
      '<span class="prob-val">' + e.win_prob.toFixed(1) + "%</span></div></td>" +
      "</tr>";
  }

  function betChips(bets) {
    var html = '<div class="bets"><div class="bet-group"><h4>AI推奨 3連単</h4>';
    bets.sanrentan.forEach(function (b, i) {
      html += '<span class="bet-chip' + (i === 0 ? " main" : "") + '">' +
        esc(b.combo) + "<small>信頼度 " + b.conf + "%</small></span>";
    });
    html += '</div><div class="bet-group"><h4>2連単</h4>';
    bets.nirentan.forEach(function (b) {
      html += '<span class="bet-chip">' + esc(b.combo) + "</span>";
    });
    return html + "</div></div>";
  }

  function raceCard(race, isOpen) {
    var top = race.entries.slice().sort(function (a, b) { return a.pred_rank - b.pred_rank; });
    var pick = top.slice(0, 3).map(function (e) { return e.car_no; }).join("-");
    return '<article class="race-card' + (isOpen ? " open" : "") + '">' +
      '<div class="race-header">' +
      '<span class="race-no">' + race.race_no + "R</span>" +
      '<span class="race-grade">' + esc(race.grade) + "</span>" +
      '<span class="race-pick">AI本線: <b>' + pick + "</b></span>" +
      '<span class="race-line">ライン: ' + esc(race.line_disp) + "</span>" +
      '<span class="race-cond">' + esc(race.weather) + " / 風" + race.wind_speed + "m</span>" +
      '<button type="button" class="race-share-btn" title="この予想を共有" aria-label="共有">📤</button>' +
      "</div>" +
      '<div class="race-body"><table class="entries"><thead><tr>' +
      "<th>車番</th><th>AI印</th><th>選手</th><th>競走<br>得点</th><th>直近<br>勝率</th>" +
      "<th>2連<br>対率</th><th>脚質</th><th>B</th><th>位置</th><th>AI相対<br>スコア</th>" +
      "</tr></thead><tbody>" +
      race.entries.map(entryRow).join("") +
      "</tbody></table>" + raceCommentBlock(race) + betChips(race.bets) +
      "</div></article>";
  }

  function renderRaces() {
    var venue = currentDay().venues[activeVenue];
    var area = document.getElementById("race-area");
    var races = venue.races.slice();
    if (raceSort === "conf") {
      races.sort(function (a, b) { return axisEntry(b).win_prob - axisEntry(a).win_prob; });
    }
    var toolbar = '<div class="race-toolbar"><span class="rt-label">並び替え</span>' +
      '<button class="rt-chip' + (raceSort === "no" ? " active" : "") +
      '" data-sort="no">レース順</button>' +
      '<button class="rt-chip' + (raceSort === "conf" ? " active" : "") +
      '" data-sort="conf">AI信頼度順</button>' +
      '<button type="button" class="rt-chip" id="toggle-all-btn">▼ 全レース展開</button></div>';
    area.innerHTML = toolbar +
      races.map(function (r, i) { return raceCard(r, i === 0); }).join("");
    area.querySelectorAll(".race-header").forEach(function (h) {
      h.addEventListener("click", function () {
        h.parentElement.classList.toggle("open");
      });
    });
    area.querySelectorAll(".rt-chip[data-sort]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        raceSort = btn.dataset.sort;
        renderRaces();
      });
    });
    var toggleBtn = area.querySelector("#toggle-all-btn");
    if (toggleBtn) {
      toggleBtn.addEventListener("click", function () {
        var cards = area.querySelectorAll(".race-card");
        var anyClosed = Array.prototype.some.call(cards, function (c) {
          return !c.classList.contains("open");
        });
        cards.forEach(function (c) { c.classList.toggle("open", anyClosed); });
        toggleBtn.textContent = anyClosed ? "▲ 全レース折りたたむ" : "▼ 全レース展開";
      });
    }
    area.querySelectorAll(".race-share-btn").forEach(function (btn, idx) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        shareRace(venue.venue_name, races[idx]);
      });
    });
  }

  /* ---- サイドパネル ---- */
  function renderBacktest() {
    var bt = DATA.backtest;
    document.getElementById("backtest-panel").innerHTML =
      "<h3>バックテスト (シミュレーション検証)</h3>" +
      '<div class="kpi-row"><span>検証レース数</span><b>' + bt.n_races + "R</b></div>" +
      '<div class="kpi-row"><span>1着的中率</span><b>' + bt.win_hit_rate + "%</b></div>" +
      '<div class="kpi-row"><span>2連単的中率</span><b>' + bt.nirentan_hit_rate + "%</b></div>" +
      '<div class="kpi-row"><span>3連単的中率</span><b>' + bt.sanrentan_hit_rate + "%</b></div>" +
      '<div class="kpi-row"><span>3連単回収率</span><b>' + bt.recovery_rate + "%</b></div>" +
      '<div class="kpi-row"><span>投資/回収</span><b>' +
      bt.invested.toLocaleString() + "円 / " + bt.returned.toLocaleString() + "円</b></div>";
  }

  function renderImportance() {
    var max = Math.max.apply(null, DATA.feature_importance.map(function (f) { return f.importance; }));
    document.getElementById("importance-panel").innerHTML =
      "<h3>特徴量重要度 (Gain)</h3>" +
      DATA.feature_importance.map(function (f) {
        var label = FEATURE_LABELS[f.feature] || f.feature;
        return '<div class="imp-row"><div class="imp-label"><span>' + esc(label) +
          "</span><span>" + f.importance + '%</span></div><div class="imp-bar"><i style="width:' +
          (f.importance / max * 100) + '%"></i></div></div>';
      }).join("");
  }

  /* ---- スティッキーナビの影 (スクロール追従中であることを示す) ---- */
  var stickyNav = document.getElementById("sticky-subnav");
  if (stickyNav) {
    window.addEventListener("scroll", function () {
      stickyNav.classList.toggle("is-stuck", window.scrollY > 4);
    }, { passive: true });
  }

  /* ---- 初期化 ---- */
  renderDateNav();
  renderStats();
  renderFeatured();
  renderVenueNav();
  renderRaces();
  renderBacktest();
  renderImportance();
  document.getElementById("footer-meta").textContent =
    "データ生成日時: " + DATA.generated_at +
    " / モデル: LightGBM LambdaRank (NDCG@1-3最適化)";
})();
