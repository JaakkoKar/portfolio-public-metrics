(function (root) {
  "use strict";
  var TOP_KEYS = ["schema_version", "currency", "publication_date", "coverage_through", "daily", "portfolio"];
  var DAY_KEYS = ["date", "status", "net_r", "net_usd", "equity_r", "equity_usd"];
  var PORTFOLIO_KEYS = ["certified_days", "trades", "wins", "win_rate", "net_r", "net_usd", "profit_factor_r", "average_trade_r", "max_drawdown_r", "max_drawdown_usd"];
  var PERFORMANCE_KEYS = ["win_rate", "net_r", "net_usd", "profit_factor_r", "average_trade_r", "max_drawdown_r", "max_drawdown_usd"];
  var STATUSES = ["certified", "incomplete", "missing"];
  var REFRESH_MS = 300000;
  var STATUS_LABELS = { certified: "Vahvistettu", incomplete: "Tarkistettava", missing: "Puuttuva aineisto" };
  var STATUS_ICONS = { certified: "✓", incomplete: "!", missing: "–" };
  var SVG_NS = "http://www.w3.org/2000/svg";

  function invariant(ok) { if (!ok) throw new Error("Invalid public daily projection"); }
  function exactKeys(object, expected) {
    invariant(object && typeof object === "object" && !Array.isArray(object));
    var keys = Object.keys(object).sort();
    invariant(keys.length === expected.length && keys.every(function (key, i) { return key === expected.slice().sort()[i]; }));
  }
  function isDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    var instant = Date.parse(value + "T00:00:00Z");
    return Number.isFinite(instant) && new Date(instant).toISOString().slice(0, 10) === value;
  }
  function number(value) { return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER; }
  function count(value) { return Number.isSafeInteger(value) && value >= 0; }
  function near(a, b) { return Math.abs(a - b) <= 0.000001 * Math.max(1, Math.abs(a), Math.abs(b)); }
  function withinRounding(a, b, observations, quantum) {
    return Math.abs(a - b) <= (observations + 1) * quantum + 0.0000000001 * Math.max(1, Math.abs(a), Math.abs(b));
  }
  function validateProjection(input) {
    exactKeys(input, TOP_KEYS);
    invariant(input.schema_version === 1);
    invariant(input.currency === "USD");
    invariant(input.publication_date === null || isDate(input.publication_date));
    invariant(input.coverage_through === null || isDate(input.coverage_through));
    invariant(Array.isArray(input.daily) && input.daily.length <= 10000);
    exactKeys(input.portfolio, PORTFOLIO_KEYS);
    var p = input.portfolio, certified = 0, sumR = 0, sumUSD = 0, peakR = 0, peakUSD = 0, ddR = 0, ddUSD = 0, previous = "";
    input.daily.forEach(function (day) {
      exactKeys(day, DAY_KEYS);
      invariant(isDate(day.date) && day.date > previous && STATUSES.indexOf(day.status) !== -1);
      previous = day.date;
      invariant(input.coverage_through !== null && day.date <= input.coverage_through);
      if (day.status !== "certified") {
        invariant(day.net_r === null && day.net_usd === null && day.equity_r === null && day.equity_usd === null);
      } else {
        invariant([day.net_r, day.net_usd, day.equity_r, day.equity_usd].every(number));
        certified += 1;
        sumR += day.net_r; sumUSD += day.net_usd;
        invariant(withinRounding(day.equity_r, sumR, certified, 0.000001) && withinRounding(day.equity_usd, sumUSD, certified, 0.01));
        peakR = Math.max(peakR, sumR); peakUSD = Math.max(peakUSD, sumUSD);
        ddR = Math.max(ddR, peakR - sumR); ddUSD = Math.max(ddUSD, peakUSD - sumUSD);
      }
    });
    invariant(count(p.certified_days) && count(p.trades) && count(p.wins) && p.wins <= p.trades && p.certified_days === certified);
    PERFORMANCE_KEYS.forEach(function (key) { invariant(p[key] === null || number(p[key])); });
    invariant(p.win_rate === null || (p.win_rate >= 0 && p.win_rate <= 1));
    invariant(p.profit_factor_r === null || p.profit_factor_r >= 0);
    invariant(p.max_drawdown_r === null || p.max_drawdown_r >= 0);
    invariant(p.max_drawdown_usd === null || p.max_drawdown_usd >= 0);
    if (input.daily.length) {
      invariant(input.publication_date !== null && input.coverage_through === input.daily[input.daily.length - 1].date);
      invariant(input.coverage_through <= input.publication_date);
    } else invariant(input.coverage_through === null);
    if (!certified) {
      invariant(p.trades === 0 && p.wins === 0 && PERFORMANCE_KEYS.every(function (key) { return p[key] === null; }));
    } else {
      invariant(number(p.net_r) && number(p.net_usd) && number(p.max_drawdown_r) && number(p.max_drawdown_usd));
      invariant(withinRounding(p.net_r, sumR, certified, 0.000001) && withinRounding(p.net_usd, sumUSD, certified, 0.01));
      invariant(withinRounding(p.max_drawdown_r, ddR, certified, 0.000001) && withinRounding(p.max_drawdown_usd, ddUSD, certified, 0.01));
      if (!p.trades) invariant(p.wins === 0 && p.win_rate === null && p.profit_factor_r === null && p.average_trade_r === null && near(sumR, 0) && near(sumUSD, 0));
      else invariant(number(p.win_rate) && near(p.win_rate, p.wins / p.trades) && number(p.average_trade_r));
    }
    return input;
  }

  function buildChartModel(data, basis) {
    var equityKey = basis === "usd" ? "equity_usd" : "equity_r";
    var points = [], segments = [], segment = [];
    data.daily.forEach(function (day, index) {
      if (day.status === "certified") {
        var point = { date: day.date, value: day[equityKey], day: day, index: index };
        points.push(point); segment.push(point);
      } else if (segment.length) { segments.push(segment); segment = []; }
    });
    if (segment.length) segments.push(segment);
    if (!points.length) return { points: [], segments: [], minimum: null, maximum: null };
    var minimum = 0, maximum = 0;
    points.forEach(function (point) { minimum = Math.min(minimum, point.value); maximum = Math.max(maximum, point.value); });
    if (minimum === maximum) { minimum -= basis === "usd" ? 1 : 0.1; maximum += basis === "usd" ? 1 : 0.1; }
    var padding = (maximum - minimum) * 0.14;
    return { points: points, segments: segments, minimum: minimum - padding, maximum: maximum + padding };
  }

  function publicEndpoint(value) {
    if (!value) return null;
    invariant(typeof value === "string");
    var url = new URL(value);
    invariant(url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash);
    invariant(/\/functions\/v1\/portfolio-public\/?$/.test(url.pathname) || /\.json$/.test(url.pathname));
    return url.href;
  }

  function formatDate(value, short) {
    return value ? new Date(value + "T00:00:00Z").toLocaleDateString("fi-FI", { timeZone: "UTC", day: "numeric", month: "numeric", year: short ? undefined : "numeric" }) : "—";
  }
  function formatNumber(value, digits, sign) {
    if (!number(value)) return "—";
    var result = value.toLocaleString("fi-FI", { minimumFractionDigits: digits === undefined ? 2 : digits, maximumFractionDigits: digits === undefined ? 2 : digits });
    return sign && value > 0 ? "+" + result : result;
  }

  function mount(document, config) {
    var state = { data: null, basis: "r", expanded: false, busy: false, lastGood: false };
    var el = function (id) { return document.getElementById(id); };
    var text = function (id, value) { el(id).textContent = value; };
    var notice = function (message) { text("feed-notice", message || ""); el("feed-notice").hidden = !message; };
    var endpoint = null;
    try { endpoint = publicEndpoint(config.endpoint); } catch (_) { notice("Julkinen päiväsyöte ei ole vielä käytettävissä. Tuloksia ei ole julkaistu."); }
    if (config.repositoryUrl) {
      try {
        var repository = new URL(config.repositoryUrl);
        if (repository.protocol === "https:" && repository.hostname === "github.com" && !repository.username && !repository.password && !repository.search && !repository.hash) {
          el("repository-link").href = repository.href; el("repository-link").hidden = false;
        }
      } catch (_) { /* A missing public source link does not affect the data. */ }
    }

    function status(message, type) {
      text("feed-status", message);
      el("status-dot").className = "status-dot" + (type ? " " + type : "");
    }
    function metric(id, value, suffix, sign, digits) {
      var element = el(id);
      element.textContent = number(value) ? formatNumber(value, digits, sign) + (suffix || "") : "—";
      element.classList.remove("positive", "negative");
      if (sign && number(value) && value !== 0) element.classList.add(value > 0 ? "positive" : "negative");
    }
    function svg(tag, attributes, content) {
      var node = document.createElementNS(SVG_NS, tag);
      Object.keys(attributes || {}).forEach(function (key) { node.setAttribute(key, attributes[key]); });
      if (content !== undefined) node.textContent = content;
      return node;
    }
    function renderChart() {
      var data = state.data, model = data ? buildChartModel(data, state.basis) : { points: [] };
      var hasPoints = model.points.length > 0;
      el("equity-chart").hidden = !hasPoints; el("empty-chart").hidden = hasPoints;
      document.querySelectorAll("[data-basis]").forEach(function (button) { button.disabled = !hasPoints; });
      if (!hasPoints) {
        text("chart-period", "Ensimmäistä vahvistettua päivää odotetaan.");
        text("empty-title", "Ei vielä julkaistuja tuloksia");
        text("empty-copy", "Käyrä ilmestyy, kun ensimmäinen kokonainen päivä on vahvistettu. Puuttuva aineisto ei ole nollatuotto.");
        return;
      }
      var unit = state.basis === "usd" ? "USD" : "R";
      var first = model.points[0], last = model.points[model.points.length - 1];
      text("chart-period", formatDate(first.date) + " – " + formatDate(last.date) + " · " + model.points.length + " vahvistettua päivää");
      text("svg-title", "Kumulatiivinen paperitulos, " + unit);
      text("svg-description", "Vahvistettujen päivien kumulatiivinen tulos " + formatDate(first.date) + "–" + formatDate(last.date) + ". Viimeisin arvo " + formatNumber(last.value, 2, true) + " " + unit + ". Tietoaukot katkaisevat viivan. Tarkat päiväarvot ovat alla olevassa taulukossa.");
      var grid = el("chart-grid"), series = el("chart-series"), labels = el("chart-labels");
      grid.replaceChildren(); series.replaceChildren(); labels.replaceChildren();
      var box = el("equity-chart").getBoundingClientRect();
      var width = Math.max(280, box.width || 960), height = Math.max(260, box.height || 340);
      el("equity-chart").setAttribute("viewBox", "0 0 " + width + " " + height);
      var left = width < 500 ? 58 : 72, right = width - 18, top = 25, bottom = height - 48;
      var total = data.daily.length;
      var x = function (index) { return total <= 1 ? (left + right) / 2 : left + index / (total - 1) * (right - left); };
      var y = function (value) { return bottom - (value - model.minimum) / (model.maximum - model.minimum) * (bottom - top); };
      for (var i = 0; i <= 4; i += 1) {
        var value = model.minimum + (model.maximum - model.minimum) * i / 4;
        grid.append(svg("line", { x1: left, x2: right, y1: y(value), y2: y(value), "class": "chart-grid-line" }));
        labels.append(svg("text", { x: left - 12, y: y(value) + 4, "text-anchor": "end", "class": "chart-axis-label" }, formatNumber(value, state.basis === "usd" ? 0 : 1)));
      }
      if (model.minimum < 0 && model.maximum > 0) grid.append(svg("line", { x1: left, x2: right, y1: y(0), y2: y(0), "class": "chart-grid-line chart-zero" }));
      var selected = Array.from(new Set([0, Math.floor((total - 1) / 2), total - 1]));
      selected.forEach(function (index) {
        labels.append(svg("text", { x: x(index), y: height - 14, "text-anchor": index === 0 ? "start" : index === total - 1 ? "end" : "middle", "class": "chart-axis-label" }, formatDate(data.daily[index].date, true)));
      });
      model.segments.forEach(function (segment) {
        var path = segment.map(function (point, index) { return (index ? "L" : "M") + x(point.index).toFixed(2) + " " + y(point.value).toFixed(2); }).join(" ");
        series.append(svg("path", { d: path, "class": "chart-series-line" }));
      });
      model.points.forEach(function (point, index) {
        if (model.points.length <= 30 || index === model.points.length - 1) series.append(svg("circle", { cx: x(point.index), cy: y(point.value), r: index === model.points.length - 1 ? 4.5 : 3.1, "class": "chart-point" }));
      });
      text("chart-readout", formatDate(last.date) + " · " + formatNumber(last.value, 2, true) + " " + unit);
      el("equity-chart").onpointermove = function (event) {
        var rect = el("equity-chart").getBoundingClientRect();
        var viewX = (event.clientX - rect.left) / rect.width * width;
        var nearest = model.points.reduce(function (a, b) { return Math.abs(x(a.index) - viewX) <= Math.abs(x(b.index) - viewX) ? a : b; });
        text("chart-readout", formatDate(nearest.date) + " · " + formatNumber(nearest.value, 2, true) + " " + unit);
      };
      el("equity-chart").onpointerleave = function () { text("chart-readout", formatDate(last.date) + " · " + formatNumber(last.value, 2, true) + " " + unit); };
    }

    function renderCoverage() {
      var days = state.data ? state.data.daily : [], counts = { certified: 0, incomplete: 0, missing: 0 };
      days.forEach(function (day) { counts[day.status] += 1; });
      el("coverage-summary").hidden = !days.length; el("coverage-empty").hidden = !!days.length;
      el("coverage-caption").hidden = !days.length; el("daily-table-wrap").hidden = !days.length;
      el("show-all").hidden = days.length <= 8;
      text("coverage-total", days.length ? days.length + " julkaistua sessiopäivää" : "Ei julkaistua päiväaineistoa");
      text("certified-count", String(counts.certified)); text("incomplete-count", String(counts.incomplete)); text("missing-count", String(counts.missing));
      el("coverage-cells").replaceChildren();
      days.slice(-60).forEach(function (day) {
        var cell = document.createElement("div"); cell.className = "coverage-cell " + day.status;
        cell.setAttribute("role", "img"); cell.setAttribute("aria-label", formatDate(day.date) + ": " + STATUS_LABELS[day.status]);
        var dateText = document.createElement("span"); dateText.className = "cell-date"; dateText.textContent = formatDate(day.date, true);
        var icon = document.createElement("span"); icon.className = "cell-icon"; icon.textContent = STATUS_ICONS[day.status]; icon.setAttribute("aria-hidden", "true");
        cell.append(dateText, icon); el("coverage-cells").append(cell);
      });
      el("daily-table").replaceChildren();
      var rows = state.expanded ? days.slice().reverse() : days.slice(-8).reverse();
      rows.forEach(function (day) {
        var row = document.createElement("tr"), dateCell = document.createElement("td"), statusCell = document.createElement("td");
        dateCell.textContent = formatDate(day.date);
        var statusSpan = document.createElement("span"); statusSpan.className = "table-status";
        var icon = document.createElement("span"); icon.className = "coverage-key " + day.status; icon.textContent = STATUS_ICONS[day.status]; icon.setAttribute("aria-hidden", "true");
        statusSpan.append(icon, document.createTextNode(STATUS_LABELS[day.status])); statusCell.append(statusSpan); row.append(dateCell, statusCell);
        ["net_r", "equity_r"].forEach(function (key) {
          var cell = document.createElement("td"); cell.className = "numeric"; cell.textContent = number(day[key]) ? formatNumber(day[key], 2, true) : "—";
          if (number(day[key]) && day[key] !== 0) cell.classList.add(day[key] > 0 ? "positive" : "negative");
          row.append(cell);
        });
        el("daily-table").append(row);
      });
      el("show-all").setAttribute("aria-expanded", String(state.expanded));
      text("show-all", state.expanded ? "Näytä viimeisimmät päivät" : "Näytä kaikki päivät");
    }

    function render(data) {
      state.data = data; state.lastGood = true;
      text("publication-date", formatDate(data.publication_date)); text("coverage-date", formatDate(data.coverage_through));
      var p = data.portfolio, hasCertified = p.certified_days > 0;
      metric("net-r", hasCertified ? p.net_r : null, " R", true);
      metric("win-rate", hasCertified && p.win_rate !== null ? p.win_rate * 100 : null, " %", false, 1);
      metric("profit-factor", hasCertified ? p.profit_factor_r : null, "", false);
      metric("drawdown-r", hasCertified ? p.max_drawdown_r : null, " R", false);
      text("summary-days", hasCertified ? p.certified_days.toLocaleString("fi-FI") : "—");
      text("summary-trades", hasCertified ? p.trades.toLocaleString("fi-FI") : "—");
      metric("average-trade", hasCertified ? p.average_trade_r : null, " R", true);
      metric("net-usd", hasCertified ? p.net_usd : null, " $", true);
      metric("drawdown-usd", hasCertified ? p.max_drawdown_usd : null, " $", false);
      status(hasCertified ? "Vahvistettu päiväkooste" : "Odottaa ensimmäistä vahvistettua päivää", hasCertified ? "current" : "");
      notice(""); renderChart(); renderCoverage();
    }

    async function refresh() {
      if (state.busy) return;
      if (!endpoint) {
        status("Odottaa ensimmäistä julkaisua", "");
        notice("Julkinen päiväkooste ei ole vielä käytössä. Tuloksia tai nollatuottoja ei ole oletettu.");
        return;
      }
      state.busy = true; el("refresh").disabled = true;
      var controller = new AbortController(), timeout = setTimeout(function () { controller.abort(); }, 15000);
      try {
        var response = await fetch(endpoint, { method: "GET", credentials: "omit", mode: "cors", cache: "no-store", referrerPolicy: "no-referrer", signal: controller.signal });
        if (!response.ok) throw new Error("Public feed unavailable");
        var body = await response.text();
        if (body.length > 2000000) throw new Error("Invalid public daily projection");
        var data = validateProjection(JSON.parse(body));
        render(data);
      } catch (error) {
        var invalid = error && error.message === "Invalid public daily projection";
        status(invalid ? "Aineiston tarkistus epäonnistui" : "Päiväsyöte ei ole juuri nyt saatavilla", "warning");
        notice(state.lastGood ? "Päivitys ei onnistunut. Näytössä säilyy viimeisin tarkistettu päiväkooste." : "Julkaistua päiväkoostetta ei saatu. Tuloksia tai nollatuottoja ei ole oletettu.");
      } finally { clearTimeout(timeout); state.busy = false; el("refresh").disabled = false; }
    }

    document.querySelectorAll("[data-basis]").forEach(function (button) {
      button.addEventListener("click", function () {
        state.basis = button.dataset.basis;
        document.querySelectorAll("[data-basis]").forEach(function (other) { var active = other === button; other.classList.toggle("active", active); other.setAttribute("aria-pressed", String(active)); });
        renderChart();
      });
    });
    el("refresh").addEventListener("click", refresh);
    el("show-all").addEventListener("click", function () { state.expanded = !state.expanded; renderCoverage(); });
    root.addEventListener("resize", function () { if (state.data) renderChart(); });
    refresh();
    root.setInterval(refresh, REFRESH_MS);
  }

  var api = Object.freeze({ validateProjection: validateProjection, buildChartModel: buildChartModel, publicEndpoint: publicEndpoint, formatDate: formatDate, refreshMilliseconds: REFRESH_MS });
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.PublicPortfolioCore = api;
  if (typeof document !== "undefined") document.addEventListener("DOMContentLoaded", function () { mount(document, root.PUBLIC_PORTFOLIO_CONFIG || {}); });
})(typeof globalThis !== "undefined" ? globalThis : this);

