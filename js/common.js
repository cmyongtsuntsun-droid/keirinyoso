/* 全ページ共通スクリプト (静的な選手個別ページも含めて読み込まれる)
 * 「上部へ戻る」フローティングボタンをスマホでの長いページ閲覧向けに提供する。
 */
(function () {
  "use strict";

  /* 日本時間の今日 (YYYY-MM-DD)。更新が止まっていても「本日」と表示しないために使う */
  function todayJst() {
    return new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }
  /* 対象日の表記。text は "12/30(水)" のような表示用の日付 */
  window.keirinDayLabel = function (date, text) {
    return date === todayJst() ? "本日 " + text : text;
  };
  window.keirinFeaturedPrefix = function (date, text) {
    return date === todayJst() ? "本日の" : text + " の";
  };

  function raceDate(link) {
    var m = /race\/(\d{4}-\d{2}-\d{2})\//.exec(link ? link.getAttribute("href") || "" : "");
    return m ? m[1] : null;
  }

  function fixTodayLabels() {
    var today = todayJst();
    document.querySelectorAll("a.date-tab").forEach(function (a) {
      var date = raceDate(a);
      if (date && date !== today) { a.textContent = a.textContent.replace(/^本日 /, ""); }
    });
    var first = raceDate(document.querySelector("a.featured-card"));
    if (first) {
      var label = window.keirinFeaturedPrefix(
        first, Number(first.slice(5, 7)) + "/" + Number(first.slice(8, 10)));
      document.querySelectorAll(".featured-band .section-title").forEach(function (h) {
        h.textContent = h.textContent.replace("本日の", label);
      });
    }
  }

  function init() {
    fixTodayLabels();
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "to-top-btn";
    btn.setAttribute("aria-label", "ページ上部へ戻る");
    btn.textContent = "↑";
    document.body.appendChild(btn);

    window.addEventListener("scroll", function () {
      btn.classList.toggle("show", window.scrollY > 480);
    }, { passive: true });

    btn.addEventListener("click", function () {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
