  const FORECAST_MONTHS = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
  const FORECAST_PERIOD = 12;
  const FORECAST_MODEL_COLORS = ["#c9a227", "#7c3aed", "#0891b2", "#db2777", "#ea580c", "#16a34a", "#64748b", "#0ea5e9"];
  const forecastUi = { metric: "revenue", horizon: 12, series: "ensemble", mode: "monthly", hideZeroDays: false };
  const forecastZoom = { from: 0, to: -1 };
  const forecastZoomData = { labels: [], datasets: [], daily: false };
  let forecastChartSnap = null;


  function forecastAvg(values) {
    if (!values.length) return 0;
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i];
    return sum / values.length;
  }

  function forecastStdev(values) {
    if (values.length < 2) return 0;
    const mid = forecastAvg(values);
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += (values[i] - mid) * (values[i] - mid);
    return Math.sqrt(sum / (values.length - 1));
  }

  function forecastMedian(values) {
    const sorted = values.filter((v) => Number.isFinite(v)).slice().sort((a, b) => a - b);
    if (!sorted.length) return 0;
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  function forecastSmape(actual, pred) {
    const n = Math.min(actual.length, pred.length);
    if (!n) return 1;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const denom = Math.abs(actual[i]) + Math.abs(pred[i]);
      sum += denom < 1e-9 ? 0 : (2 * Math.abs(actual[i] - pred[i])) / denom;
    }
    return sum / n;
  }

  function forecastClip(values, allowNegative) {
    return values.map((v) => {
      if (!Number.isFinite(v)) return 0;
      return allowNegative ? v : Math.max(0, v);
    });
  }

  function forecastRound(values) {
    return values.map((v) => round2(v));
  }

  function forecastMonthShift(ym, delta) {
    const [year, month] = ym.split("-").map(Number);
    const date = new Date(year, month - 1 + delta, 1);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  }

  function forecastMonthLabel(ym) {
    const [year, month] = ym.split("-").map(Number);
    return (FORECAST_MONTHS[month - 1] || ym) + " " + year;
  }

  function forecastDayShift(iso, delta) {
    const [year, month, day] = iso.split("-").map(Number);
    const date = new Date(year, month - 1, day + delta);
    return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
  }

  function forecastDayLabel(iso) {
    const [year, month, day] = iso.split("-").map(Number);
    return day + " " + (FORECAST_MONTHS[month - 1] || "") + " " + year;
  }

  function forecastMetricValue(row, metric) {
    const net = row.revenue - row.cost;
    return round2(metric === "paid" ? row.paid : metric === "cost" ? row.cost : metric === "net" ? net : row.revenue);
  }

  function forecastDayProfile(history, metric) {
    const weights = Array(31).fill(0);
    const endMonth = history.months[history.months.length - 1];
    history.daily.forEach((row, day) => {
      if (day.slice(0, 7) > endMonth) return;
      const dayNumber = Number(day.slice(8, 10));
      if (dayNumber >= 1 && dayNumber <= 31) weights[dayNumber - 1] += Math.abs(forecastMetricValue(row, metric));
    });
    const total = weights.reduce((sum, value) => sum + value, 0);
    return total > 0.005
      ? { weights, fallback: false }
      : { weights: Array(31).fill(1), fallback: true };
  }

  function forecastDailyChartData(history, future, profile, metric) {
    const firstMonth = history.months[0];
    const lastMonth = history.months[history.months.length - 1];
    const lastMonthEnd = forecastDayShift(lastMonth + "-01", new Date(Number(lastMonth.slice(0, 4)), Number(lastMonth.slice(5, 7)), 0).getDate() - 1);
    const firstAvailable = firstMonth + "-01";
    const recentStart = forecastDayShift(lastMonthEnd, -364);
    const historyStart = recentStart > firstAvailable ? recentStart : firstAvailable;
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const historyDays = [];
    for (let day = historyStart; day <= todayKey; day = forecastDayShift(day, 1)) historyDays.push(day);

    const lastFutureMonth = future[future.length - 1];
    const futureEnd = forecastDayShift(forecastMonthShift(lastFutureMonth, 1) + "-01", -1);
    const futureDays = [];
    for (let day = forecastDayShift(todayKey, 1); day <= futureEnd; day = forecastDayShift(day, 1)) futureDays.push(day);

    const actualValues = historyDays.map((day) => forecastMetricValue(history.daily.get(day) || { revenue: 0, paid: 0, cost: 0 }, metric));
    const lead = actualValues.length ? actualValues[actualValues.length - 1] : 0;
    const prefix = actualValues.slice(0, -1).map(() => null);
    const fact = actualValues.concat(futureDays.map(() => null));
    const lineOf = (monthlyValues) => {
      const allocations = new Map();
      future.forEach((month, index) => {
        const [year, monthNumber] = month.split("-").map(Number);
        const daysInMonth = new Date(year, monthNumber, 0).getDate();
        const slots = new Map();
        if (profile.fallback) {
          for (let dayNumber = 1; dayNumber <= daysInMonth; dayNumber++) slots.set(dayNumber, 1);
        } else {
          profile.weights.forEach((weight, dayIndex) => {
            if (weight <= 0) return;
            const dayNumber = Math.min(dayIndex + 1, daysInMonth);
            slots.set(dayNumber, (slots.get(dayNumber) || 0) + weight);
          });
        }
        const weightTotal = [...slots.values()].reduce((sum, value) => sum + value, 0) || 1;
        slots.forEach((weight, dayNumber) => {
          const key = month + "-" + String(dayNumber).padStart(2, "0");
          allocations.set(key, (Number(monthlyValues[index]) || 0) * weight / weightTotal);
        });
      });
      const tail = futureDays.map((day) => allocations.get(day) || 0);
      return prefix.concat([lead], tail);
    };
    return {
      labels: historyDays.concat(futureDays).map(forecastDayLabel),
      days: historyDays.concat(futureDays),
      fact,
      lineOf,
      fallback: profile.fallback,
    };
  }


  function forecastDailyFit(dates, values, futureDays, allowNegative) {
    if (!values.length || !futureDays.length) return { point: [], low: [], high: [] };
    const recent = values.slice(-Math.min(56, values.length));
    const previous = values.slice(-Math.min(112, values.length), -Math.min(56, values.length));
    const level = forecastAvg(recent);
    const previousLevel = previous.length ? forecastAvg(previous) : level;
    const rawTrend = previous.length ? (level - previousLevel) / 56 : 0;
    const trendLimit = Math.max(Math.abs(level) * 0.003, 0.0001);
    const trend = Math.max(-trendLimit, Math.min(trendLimit, rawTrend));
    const sampleStart = Math.max(0, values.length - 730);
    const sampleDates = dates.slice(sampleStart);
    const sampleValues = values.slice(sampleStart);
    const weekdayBuckets = Array.from({ length: 7 }, () => []);
    sampleDates.forEach((day, index) => {
      const [year, month, date] = day.split("-").map(Number);
      weekdayBuckets[new Date(year, month - 1, date).getDay()].push(sampleValues[index]);
    });
    const globalLevel = forecastAvg(sampleValues);
    const weekdayFactors = weekdayBuckets.map((bucket) => {
      if (!bucket.length || Math.abs(globalLevel) < 1e-9) return 1;
      const weight = bucket.length / (bucket.length + 28);
      const raw = forecastAvg(bucket) / globalLevel;
      return Math.max(0.25, Math.min(2.5, 1 + (raw - 1) * weight));
    });
    const annualFactors = Array(366).fill(1);
    const annualOffsets = Array(366).fill(0);
    if (sampleValues.length >= 730) {
      const buckets = Array.from({ length: 366 }, () => []);
      sampleDates.forEach((day, index) => {
        const [year, month, date] = day.split("-").map(Number);
        const doy = Math.floor((Date.UTC(year, month - 1, date) - Date.UTC(year, 0, 0)) / 86400000) - 1;
        buckets[Math.max(0, Math.min(365, doy))].push(sampleValues[index]);
      });
      for (let day = 0; day < 366; day++) {
        const nearby = [];
        for (let offset = -15; offset <= 15; offset++) {
          const index = (day + offset + 366) % 366;
          nearby.push(...buckets[index]);
        }
        if (nearby.length < 30) continue;
        const local = forecastAvg(nearby);
        const weight = nearby.length / (nearby.length + 90);
        if (allowNegative) {
          annualOffsets[day] = (local - globalLevel) * weight;
        } else if (globalLevel > 0.005) {
          annualFactors[day] = Math.max(0.35, Math.min(2.5, 1 + (local / globalLevel - 1) * weight));
        }
      }
    }
    const residuals = [];
    const residualStart = Math.max(0, values.length - 90);
    for (let index = residualStart; index < values.length; index++) {
      const [year, month, date] = dates[index].split("-").map(Number);
      const weekday = new Date(year, month - 1, date).getDay();
      const doy = Math.floor((Date.UTC(year, month - 1, date) - Date.UTC(year, 0, 0)) / 86400000) - 1;
      const fitted = allowNegative
        ? globalLevel + (weekdayBuckets[weekday].length ? forecastAvg(weekdayBuckets[weekday]) - globalLevel : 0) + annualOffsets[doy]
        : globalLevel * weekdayFactors[weekday] * annualFactors[doy];
      residuals.push(values[index] - fitted);
    }
    const sigma = Math.max(forecastStdev(residuals), Math.abs(level) * 0.08, 0.01);
    const point = [];
    const low = [];
    const high = [];
    futureDays.forEach((day, index) => {
      const [year, month, date] = day.split("-").map(Number);
      const weekday = new Date(year, month - 1, date).getDay();
      const doy = Math.floor((Date.UTC(year, month - 1, date) - Date.UTC(year, 0, 0)) / 86400000) - 1;
      const dampedTrend = trend * (1 - Math.pow(0.985, index + 1)) / (1 - 0.985);
      const baseline = level + dampedTrend;
      const value = allowNegative
        ? baseline + (weekdayBuckets[weekday].length ? forecastAvg(weekdayBuckets[weekday]) - globalLevel : 0) + annualOffsets[doy]
        : baseline * weekdayFactors[weekday] * annualFactors[doy];
      const spread = sigma * 1.28155 * Math.sqrt(1 + (index + 1) / 30);
      const safe = allowNegative ? value : Math.max(0, value);
      point.push(round2(safe));
      low.push(round2(allowNegative ? value - spread : Math.max(0, value - spread)));
      high.push(round2(Math.max(allowNegative ? value - spread : 0, value + spread)));
    });
    return { point, low, high };
  }


  function forecastQuantile(values, probability) {
    const sorted = values.filter(Number.isFinite).slice().sort((a, b) => a - b);
    if (!sorted.length) return 0;
    const position = (sorted.length - 1) * probability;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
  }

  function forecastWape(actual, predicted) {
    const count = Math.min(actual.length, predicted.length);
    if (!count) return null;
    let error = 0;
    let volume = 0;
    for (let index = 0; index < count; index++) {
      error += Math.abs(actual[index] - predicted[index]);
      volume += Math.abs(actual[index]);
    }
    return volume > 0.005 ? error / volume : null;
  }

  function forecastIntermittentFit(values, horizon, method) {
    const first = values.findIndex((value) => value > 0.005);
    if (first < 0 || values.some((value) => value < -0.005)) return null;
    const alpha = 0.1;
    const beta = 0.1;
    let size = values[first];
    let interval = first + 1;
    let probability = 1 / interval;
    let lastDemand = first;
    const residuals = [];
    for (let index = first + 1; index < values.length; index++) {
      const expected = method === "tsb"
        ? probability * size
        : (1 - (method === "sba" ? alpha / 2 : 0)) * size / Math.max(interval, 1e-9);
      residuals.push(values[index] - expected);
      if (method === "tsb") {
        probability += beta * ((values[index] > 0.005 ? 1 : 0) - probability);
        if (values[index] > 0.005) size += alpha * (values[index] - size);
      } else if (values[index] > 0.005) {
        const gap = index - lastDemand;
        size += alpha * (values[index] - size);
        interval += beta * (gap - interval);
        lastDemand = index;
      }
    }
    const expected = method === "tsb"
      ? probability * size
      : (1 - (method === "sba" ? alpha / 2 : 0)) * size / Math.max(interval, 1e-9);
    const sigma = forecastStdev(residuals);
    const lowerError = residuals.length >= 12 ? forecastQuantile(residuals, 0.1) : -1.28155 * sigma;
    const upperError = residuals.length >= 12 ? forecastQuantile(residuals, 0.9) : 1.28155 * sigma;
    return {
      point: Array(horizon).fill(round2(Math.max(0, expected))),
      low: Array(horizon).fill(round2(Math.max(0, expected + lowerError))),
      high: Array(horizon).fill(round2(Math.max(0, expected + upperError))),
      errors: residuals,
    };
  }


  function forecastDailySeries(history, future, metric, allowNegative) {
    const firstMonth = history.months[0];
    const today = new Date();
    const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    const historyDays = [];
    for (let day = firstMonth + "-01"; day <= todayKey; day = forecastDayShift(day, 1)) historyDays.push(day);
    const actualValues = historyDays.map((day) => forecastMetricValue(history.daily.get(day) || { revenue: 0, paid: 0, cost: 0 }, metric));
    const futureEnd = forecastDayShift(forecastMonthShift(future[future.length - 1], 1) + "-01", -1);
    const futureDays = [];
    for (let day = forecastDayShift(todayKey, 1); day <= futureEnd; day = forecastDayShift(day, 1)) futureDays.push(day);

    const calendar = forecastDailyFit(historyDays, actualValues, futureDays, allowNegative);
    const models = [{
      id: "calendar",
      name: "Календарный профиль",
      point: calendar.point,
      low: calendar.low,
      high: calendar.high,
      score: null,
    }];
    const positiveCount = actualValues.filter((value) => value > 0.005).length;
    if (!allowNegative && positiveCount >= 2) {
      [
        { id: "croston", name: "Кростон", method: "croston" },
        { id: "sba", name: "Кростон — SBA", method: "sba" },
        { id: "tsb", name: "TSB", method: "tsb" },
      ].forEach((spec) => {
        const fitted = forecastIntermittentFit(actualValues, futureDays.length, spec.method);
        if (fitted) models.push({ id: spec.id, name: spec.name, point: fitted.point, low: fitted.low, high: fitted.high, score: null });
      });
    }

    const hold = actualValues.length >= 90 ? 28 : 0;
    if (hold) {
      const split = actualValues.length - hold;
      const train = actualValues.slice(0, split);
      const actual = actualValues.slice(split);
      if (train.filter((value) => value > 0.005).length >= 2) {
        const calendarCheck = forecastDailyFit(historyDays.slice(0, split), train, historyDays.slice(split), allowNegative);
        models[0].score = forecastWape(actual, calendarCheck.point);
        models.slice(1).forEach((model) => {
          const method = model.id === "sba" ? "sba" : model.id === "tsb" ? "tsb" : "croston";
          const check = forecastIntermittentFit(train, hold, method);
          model.score = check ? forecastWape(actual, check.point) : null;
        });
      }
    }

    const sumByMonth = (values) => {
      const totals = Array(future.length).fill(0);
      futureDays.forEach((day, index) => {
        const monthIndex = future.indexOf(day.slice(0, 7));
        if (monthIndex >= 0) totals[monthIndex] += values[index] || 0;
      });
      return forecastRound(totals);
    };
    models.forEach((model) => {
      model.monthlyPoint = sumByMonth(model.point);
      model.monthlyLow = sumByMonth(model.low);
      model.monthlyHigh = sumByMonth(model.high);
    });

    const visibleStart = Math.max(0, historyDays.length - 365);
    const visibleDays = historyDays.slice(visibleStart);
    const visibleValues = actualValues.slice(visibleStart);
    const lead = visibleValues.length ? visibleValues[visibleValues.length - 1] : 0;
    const lineOf = (tail) => Array(Math.max(0, visibleValues.length - 1)).fill(null).concat([lead], tail);
    return {
      labels: visibleDays.concat(futureDays).map(forecastDayLabel),
      days: visibleDays.concat(futureDays),
      fact: visibleValues.concat(futureDays.map(() => null)),
      lineOf,
      models,
      hold,
      fallback: historyDays.length < 730,
      positiveCount,
    };
  }

  function forecastModeDetails(mode) {
    if (mode === "dates") return {
      label: "По числам оплат",
      next: "Ежедневный прогноз",
      icon: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M7.5 3v4M16.5 3v4M4 9.5h16M8 13h2M14 13h2M8 16.5h2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    };
    if (mode === "daily") return {
      label: "Ежедневный прогноз",
      next: "По месяцам",
      icon: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 19V5M4 19h16M7 15l4-4 3 2 5-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="19" cy="6" r="1.3" fill="currentColor"/></svg>',
    };
    return {
      label: "По месяцам",
      next: "По числам оплат",
      icon: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2" stroke="currentColor" stroke-width="1.7"/><path d="M7.5 3v4M16.5 3v4M4 9.5h16M8 13h2M14 13h2M8 16.5h2M14 16.5h2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
    };
  }

  function forecastTodayMonth() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }

  function forecastMonthComplete(ym) {
    const now = new Date();
    const current = forecastTodayMonth();
    if (ym < current) return true;
    if (ym > current) return false;
    const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    return now.getDate() >= last;
  }

  function forecastSeasonalFactors(values, period) {
    const empty = Array(period).fill(0);
    if (values.length < period) return empty;
    const trend = Array(values.length).fill(null);
    if (period % 2 === 0 && values.length >= period + 2) {
      const half = period / 2;
      for (let t = half; t < values.length - half; t++) {
        let sum = 0;
        for (let i = t - half; i <= t + half; i++) {
          const weight = i === t - half || i === t + half ? 0.5 : 1;
          sum += weight * values[i];
        }
        trend[t] = sum / period;
      }
    }
    const buckets = Array.from({ length: period }, () => []);
    let used = 0;
    for (let t = 0; t < values.length; t++) {
      if (trend[t] == null) continue;
      buckets[t % period].push(values[t] - trend[t]);
      used += 1;
    }
    if (used < period) {
      const plain = Array.from({ length: period }, () => []);
      values.forEach((value, index) => plain[index % period].push(value));
      const grand = forecastAvg(values);
      return plain.map((bucket) => (bucket.length ? forecastAvg(bucket) - grand : 0));
    }
    const raw = buckets.map((bucket) => (bucket.length ? forecastAvg(bucket) : 0));
    const shift = forecastAvg(raw);
    return raw.map((value) => value - shift);
  }

  function forecastSes(values, alpha) {
    let level = values[0];
    let sse = 0;
    const errors = [];
    for (let t = 1; t < values.length; t++) {
      const err = values[t] - level;
      errors.push(err);
      sse += err * err;
      level = alpha * values[t] + (1 - alpha) * level;
    }
    return { level, sse, errors };
  }

  function forecastSesPoint(level, horizon) {
    return Array(horizon).fill(level);
  }

  function forecastHolt(values, alpha, beta, phi) {
    let level = values[0];
    let trend = values.length > 1 ? values[1] - values[0] : 0;
    let sse = 0;
    const errors = [];
    for (let t = 1; t < values.length; t++) {
      const pred = level + phi * trend;
      const err = values[t] - pred;
      errors.push(err);
      sse += err * err;
      const next = alpha * values[t] + (1 - alpha) * pred;
      trend = beta * (next - level) + (1 - beta) * phi * trend;
      level = next;
      if (!Number.isFinite(level) || !Number.isFinite(trend)) return null;
    }
    return { level, trend, sse, errors };
  }

  function forecastHoltPoint(state, horizon, phi) {
    const out = [];
    let grown = 0;
    for (let step = 1; step <= horizon; step++) {
      grown += Math.pow(phi, step);
      out.push(state.level + state.trend * grown);
    }
    return out;
  }

  function forecastBest(cands) {
    let best = null;
    cands.forEach((item) => {
      if (!item || !Number.isFinite(item.sse)) return;
      if (!best || item.sse < best.sse) best = item;
    });
    return best;
  }

  function forecastTheta(values, horizon) {
    const alphas = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8];
    const drift = values.length > 1 ? (values[values.length - 1] - values[0]) / (values.length - 1) : 0;
    const best = forecastBest(alphas.map((alpha) => forecastSes(values, alpha)));
    if (!best) return null;
    const point = [];
    for (let step = 1; step <= horizon; step++) point.push(best.level + (drift * step) / 2);
    return { point, errors: best.errors, sse: best.sse };
  }

  function forecastSeasonalTheta(values, period, horizon) {
    const factors = forecastSeasonalFactors(values, period);
    const flat = values.map((value, index) => value - factors[index % period]);
    const model = forecastTheta(flat, horizon);
    if (!model) return null;
    model.point = model.point.map((value, index) => value + factors[(values.length + index) % period]);
    return model;
  }

  function forecastNaive(values, horizon) {
    return Array(horizon).fill(values[values.length - 1]);
  }

  function forecastDrift(values, horizon) {
    const slope = values.length > 1 ? (values[values.length - 1] - values[0]) / (values.length - 1) : 0;
    return Array.from({ length: horizon }, (_, index) => values[values.length - 1] + slope * (index + 1));
  }

  function forecastSeasonalNaive(values, period, horizon) {
    const out = [];
    for (let step = 1; step <= horizon; step++) out.push(values[values.length - period + ((step - 1) % period)]);
    return out;
  }

  function forecastHoltWinters(values, period, horizon, multiplicative) {
    if (values.length < period * 2) return null;
    if (multiplicative && values.some((value) => value <= 0)) return null;
    const alphas = [0.2, 0.4, 0.6, 0.8];
    const betas = [0.05, 0.15, 0.3];
    const gammas = [0.05, 0.2, 0.4];
    let best = null;
    alphas.forEach((alpha) => {
      betas.forEach((beta) => {
        gammas.forEach((gamma) => {
          const fitted = forecastHwFit(values, period, alpha, beta, gamma, multiplicative);
          if (!fitted) return;
          if (!best || fitted.sse < best.sse) best = fitted;
        });
      });
    });
    if (!best) return null;
    const point = [];
    for (let step = 1; step <= horizon; step++) {
      const season = best.season[(values.length + step - 1) % period];
      const level = best.level + step * best.trend;
      point.push(multiplicative ? level * (season || 1) : level + season);
    }
    if (point.some((value) => !Number.isFinite(value))) return null;
    return { point, errors: best.errors, sse: best.sse };
  }

  function forecastHwFit(values, period, alpha, beta, gamma, multiplicative) {
    const avg = forecastAvg(values.slice(0, period));
    if (multiplicative && Math.abs(avg) < 1e-9) return null;
    const season = [];
    for (let i = 0; i < period; i++) season.push(multiplicative ? values[i] / avg : values[i] - avg);
    let level = avg;
    let trend = values.length >= period * 2 ? (forecastAvg(values.slice(period, period * 2)) - avg) / period : 0;
    let sse = 0;
    const errors = [];
    for (let t = period; t < values.length; t++) {
      const prev = season[t % period];
      const pred = multiplicative ? (level + trend) * (prev || 1) : level + trend + prev;
      if (!Number.isFinite(pred)) return null;
      const err = values[t] - pred;
      errors.push(err);
      sse += err * err;
      const next = multiplicative
        ? alpha * (values[t] / (prev || 1)) + (1 - alpha) * (level + trend)
        : alpha * (values[t] - prev) + (1 - alpha) * (level + trend);
      trend = beta * (next - level) + (1 - beta) * trend;
      season[t % period] = multiplicative
        ? gamma * (values[t] / (next || 1)) + (1 - gamma) * prev
        : gamma * (values[t] - next) + (1 - gamma) * prev;
      level = next;
      if (!Number.isFinite(level) || !Number.isFinite(trend)) return null;
    }
    return { level, trend, season, sse, errors };
  }

  function forecastDampedHolt(values, horizon) {
    const alphas = [0.2, 0.4, 0.6, 0.8];
    const betas = [0.05, 0.15, 0.3];
    const phis = [0.8, 0.9, 0.98];
    let best = null;
    let phi = 0.9;
    alphas.forEach((alpha) => {
      betas.forEach((beta) => {
        phis.forEach((nextPhi) => {
          const fitted = forecastHolt(values, alpha, beta, nextPhi);
          if (!fitted) return;
          if (!best || fitted.sse < best.sse) {
            best = fitted;
            phi = nextPhi;
          }
        });
      });
    });
    if (!best) return null;
    return { point: forecastHoltPoint(best, horizon, phi), errors: best.errors, sse: best.sse };
  }

  function forecastSesModel(values, horizon) {
    const best = forecastBest([0.1, 0.2, 0.3, 0.4, 0.6, 0.8].map((alpha) => forecastSes(values, alpha)));
    if (!best) return null;
    return { point: forecastSesPoint(best.level, horizon), errors: best.errors, sse: best.sse };
  }

  function forecastSane(point, values) {
    const cap = Math.max(1, ...values.map((value) => Math.abs(value))) * 8;
    return point.every((value) => Number.isFinite(value) && Math.abs(value) <= cap);
  }

  function forecastCandidates(values, period, horizon) {
    const models = [];
    const push = (id, name, model) => {
      if (!model || !model.point || !forecastSane(model.point, values)) return;
      models.push({ id, name, point: model.point.slice(), errors: model.errors || [], sse: model.sse });
    };
    push("naive", "Наивный", { point: forecastNaive(values, horizon), errors: [], sse: 0 });
    if (values.length > 2) push("drift", "Дрейф", { point: forecastDrift(values, horizon), errors: [], sse: 0 });
    push("ses", "Экспоненциальное сглаживание", forecastSesModel(values, horizon));
    push("holt", "Хольт, затухающий тренд", forecastDampedHolt(values, horizon));
    push("theta", "Тета", forecastTheta(values, horizon));
    if (values.length >= period) {
      push("snaive", "Сезонный наивный", { point: forecastSeasonalNaive(values, period, horizon), errors: [], sse: 0 });
    }
    if (values.length >= period * 2) {
      push("stheta", "Тета с сезоном", forecastSeasonalTheta(values, period, horizon));
      push("hw", "Хольт–Уинтерс", forecastHoltWinters(values, period, horizon, false));
      push("hwm", "Хольт–Уинтерс, доля сезона", forecastHoltWinters(values, period, horizon, true));
    }
    return models;
  }

  function forecastHoldout(length, period) {
    if (length < 8) return 0;
    const want = length >= period * 2 ? Math.min(period, 12) : Math.min(6, Math.floor(length / 3));
    return length - want >= 6 ? want : 0;
  }

  function forecastMedianPath(paths) {
    const horizon = paths[0]?.length || 0;
    const out = [];
    for (let index = 0; index < horizon; index++) out.push(forecastMedian(paths.map((path) => path[index])));
    return out;
  }

  function forecastSeries(values, horizon, period, allowNegative) {
    const hold = forecastHoldout(values.length, period);
    const scored = new Map();
    if (hold) {
      const train = values.slice(0, values.length - hold);
      const actual = values.slice(values.length - hold);
      forecastCandidates(train, period, hold).forEach((model) => {
        scored.set(model.id, forecastSmape(actual, forecastClip(model.point, allowNegative)));
      });
    }
    const fitted = forecastCandidates(values, period, horizon).map((model) => ({
      ...model,
      point: forecastRound(forecastClip(model.point, allowNegative)),
      smape: scored.has(model.id) ? scored.get(model.id) : null,
    }));
    const ranked = fitted
      .filter((model) => model.smape != null)
      .slice()
      .sort((a, b) => a.smape - b.smape);
    const bestScore = ranked.length ? ranked[0].smape : null;
    const pool = (ranked.length ? ranked.filter((model) => model.smape <= bestScore * 1.35 + 0.02) : fitted).slice(0, 5);
    const source = pool.length ? pool : fitted;
    const ensemble = forecastRound(forecastClip(forecastMedianPath(source.map((model) => model.point)), allowNegative));
    const best = ranked[0] || fitted[0];
    const sigma = best ? forecastStdev(best.errors || []) : 0;
    const low = [];
    const high = [];
    for (let index = 0; index < horizon; index++) {
      const spread = sigma * 1.28155 * Math.sqrt(index + 1);
      const peers = source.map((model) => model.point[index]);
      let lo = Math.min(ensemble[index] - spread, ...peers);
      let hi = Math.max(ensemble[index] + spread, ...peers);
      if (!allowNegative) lo = Math.max(0, lo);
      if (hi < lo) hi = lo;
      low.push(round2(lo));
      high.push(round2(hi));
    }
    const ensembleSmape = hold
      ? forecastSmape(
          values.slice(values.length - hold),
          forecastClip(forecastMedianPath(forecastCandidates(values.slice(0, values.length - hold), period, hold).filter((model) => source.some((item) => item.id === model.id)).map((model) => model.point)), allowNegative)
        )
      : null;
    return { models: fitted, ensemble, low, high, hold, ensembleSmape, picked: source.map((model) => model.name) };
  }

  function forecastLineDay(line, order) {
    if (!payFactOn("forecast")) return dateDay(line.order_date) || orderNewestStamp(order);
    if (isExpenseLine(line)) return dateDay(line.order_date) || "";
    return dateDay(line.payment_date) || "";
  }

  function forecastCollect() {
    const months = new Map();
    const daily = new Map();
    (state.doc?.orders || []).forEach((order) => {
      (order.lines || []).forEach((line) => {
        if (isFrozenLine(line)) return;
        const day = forecastLineDay(line, order);
        if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
        const key = day.slice(0, 7);
        const totals = lineTotals(line, order);
        const monthRow = months.get(key) || { revenue: 0, paid: 0, cost: 0 };
        const dayRow = daily.get(day) || { revenue: 0, paid: 0, cost: 0 };
        if (totals.expense) {
          monthRow.cost += totals.cost;
          dayRow.cost += totals.cost;
        } else {
          monthRow.revenue += totals.after;
          monthRow.paid += totals.paid;
          dayRow.revenue += totals.after;
          dayRow.paid += totals.paid;
        }
        months.set(key, monthRow);
        daily.set(day, dayRow);
      });
    });
    return { months, daily };
  }

  function forecastHistory(metric) {
    const collected = forecastCollect();
    const buckets = collected.months;
    const keys = [...buckets.keys()].sort();
    if (!keys.length) return { months: [], values: [], partial: false };
    let end = keys[keys.length - 1];
    const current = forecastTodayMonth();
    let partial = false;
    if (end >= current && !forecastMonthComplete(current)) {
      const previous = forecastMonthShift(current, -1);
      if (keys[0] <= previous) {
        end = previous;
        partial = true;
      }
    }
    const start = keys[0] > end ? end : keys[0];
    const months = [];
    const values = [];
    for (let key = start; key <= end; key = forecastMonthShift(key, 1)) {
      const row = buckets.get(key) || { revenue: 0, paid: 0, cost: 0 };
      months.push(key);
      const net = row.revenue - row.cost;
      values.push(round2(metric === "paid" ? row.paid : metric === "cost" ? row.cost : metric === "net" ? net : row.revenue));
      if (key === end) break;
    }
    return { months, values, partial, daily: collected.daily };
  }

  function forecastSum(values) {
    return round2(values.reduce((sum, value) => sum + (Number(value) || 0), 0));
  }

  function forecastMetricMeta(id) {
    if (id === "paid") return { label: "Оплаты", allowNegative: false };
    if (id === "cost") return { label: "Затраты", allowNegative: false };
    if (id === "net") return { label: "Чистыми", allowNegative: true };
    return { label: "Выручка", allowNegative: false };
  }

  function forecastEmpty(text) {
    $("forecast-kpi").innerHTML = `<div class="empty" style="grid-column:1/-1">${esc(text)}</div>`;
    $("forecast-years").innerHTML = "";
    $("forecast-models").innerHTML = "";
    $("forecast-legend").innerHTML = "";
    $("forecast-note").textContent = "";
    forecastZoomData.labels = [];
    forecastZoomData.datasets = [];
    forecastZoom.from = 0;
    forecastZoom.to = -1;
    $("forecast-chart-zoom").hidden = true;
    FinCharts.line($("chart-forecast"), { labels: [], datasets: [] });
  }

  function forecastYearRows(months, point, low, high) {
    const rows = new Map();
    months.forEach((month, index) => {
      const year = month.slice(0, 4);
      const row = rows.get(year) || { year, point: 0, low: 0, high: 0, count: 0 };
      row.point += point[index] || 0;
      row.low += low[index] || 0;
      row.high += high[index] || 0;
      row.count += 1;
      rows.set(year, row);
    });
    return [...rows.values()];
  }


  function renderForecast() {
    paintPayFact("forecast");
    const byPayment = payFactOn("forecast");
    const metric = forecastUi.metric;
    const horizon = forecastUi.horizon;
    const meta = forecastMetricMeta(metric);
    const metricBox = $("forecast-metric");
    const horizonBox = $("forecast-horizon");
    if (metricBox) metricBox.value = metric;
    if (horizonBox) horizonBox.value = String(horizon);
    const savedMode = state.doc?.ui?.forecast_mode;
    forecastUi.mode = ["monthly", "dates", "daily"].includes(savedMode) ? savedMode : "monthly";
    forecastUi.hideZeroDays = state.doc?.ui?.forecast_hide_zero_days !== false;
    const modeButton = $("forecast-mode-switch");
    if (modeButton) {
      const details = forecastModeDetails(forecastUi.mode);
      modeButton.hidden = !byPayment;
      modeButton.innerHTML = details.icon;
      modeButton.title = "Режим: " + details.label + " · Нажмите, чтобы включить: " + details.next;
      modeButton.setAttribute("aria-label", modeButton.title);
      modeButton.setAttribute("aria-pressed", String(byPayment));
    }
    const zeroToggle = $("forecast-zero-toggle");
    const dateChartMode = byPayment && forecastUi.mode !== "monthly";
    if (zeroToggle) {
      zeroToggle.hidden = !dateChartMode;
      zeroToggle.classList.toggle("on", forecastUi.hideZeroDays);
      zeroToggle.setAttribute("aria-pressed", String(forecastUi.hideZeroDays));
      zeroToggle.title = forecastUi.hideZeroDays ? "Показывать дни без поступлений" : "Скрыть дни без поступлений";
      zeroToggle.setAttribute("aria-label", zeroToggle.title);
      zeroToggle.innerHTML = forecastUi.hideZeroDays
        ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m3 3 18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c6.1 0 9.5 6 9.5 6a15 15 0 0 1-3.1 3.6M6.2 6.3C3.8 7.8 2.5 12 2.5 12s3.4 6 9.5 6c1 0 1.9-.2 2.7-.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>'
        : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="12" r="2.7" stroke="currentColor" stroke-width="1.7"/></svg>';
    }
    const history = forecastHistory(metric);
    if (history.values.length < 3) {
      forecastEmpty(
        byPayment
          ? "Нужно хотя бы три месяца с датой оплаты. Прогноз строится по фактическим оплатам в этом отчёте."
          : "Нужно хотя бы три месяца с заказами. Прогноз строится по датам позиций в этом отчёте."
      );
      return;
    }
    const future = [];
    for (let step = 1; step <= horizon; step++) future.push(forecastMonthShift(history.months[history.months.length - 1], step));
    const dailyMode = byPayment && forecastUi.mode === "daily";
    const datesMode = byPayment && forecastUi.mode === "dates";
    const result = dailyMode ? null : forecastSeries(history.values, horizon, FORECAST_PERIOD, meta.allowNegative);
    let labels;
    let fact;
    let lineOf;
    let dailyProfile = null;
    let dailyResult = null;
    let dailyChart = null;
    if (dailyMode) {
      dailyResult = forecastDailySeries(history, future, metric, meta.allowNegative);
      labels = dailyResult.labels;
      fact = dailyResult.fact;
      lineOf = dailyResult.lineOf;
    } else if (datesMode) {
      dailyProfile = forecastDayProfile(history, metric);
      dailyChart = forecastDailyChartData(history, future, dailyProfile, metric);
      labels = dailyChart.labels;
      fact = dailyChart.fact;
      lineOf = dailyChart.lineOf;
    } else {
      const shownHistory = history.months.slice(-36);
      const shownValues = history.values.slice(-36);
      labels = shownHistory.map(forecastMonthLabel).concat(future.map(forecastMonthLabel));
      fact = shownValues.concat(future.map(() => null));
      const lead = shownValues.length ? shownValues[shownValues.length - 1] : null;
      const pad = shownValues.slice(0, -1).map(() => null);
      lineOf = (tail) => pad.concat(lead == null ? tail : [lead].concat(tail));
    }
    let choices;
    if (dailyMode) {
      choices = dailyResult.models.map((model, index) => ({
        ...model,
        color: index === 0 ? "#2563eb" : FORECAST_MODEL_COLORS[(index - 1) % FORECAST_MODEL_COLORS.length],
        point: lineOf(model.point),
        low: lineOf(model.low),
        high: lineOf(model.high),
      }));
    } else {
      const rankedModels = result.models.slice().sort((a, b) => (a.smape ?? 9) - (b.smape ?? 9));
      choices = [{ id: "ensemble", name: "Ансамбль", color: "#2563eb", point: result.ensemble, monthlyPoint: result.ensemble }].concat(
        rankedModels.map((model, index) => ({
          id: model.id,
          name: model.name,
          color: FORECAST_MODEL_COLORS[index % FORECAST_MODEL_COLORS.length],
          point: model.point,
          monthlyPoint: model.point,
          smape: model.smape,
        }))
      );
    }
    if (!choices.some((item) => item.id === forecastUi.series)) forecastUi.series = choices[0].id;
    const selected = choices.find((item) => item.id === forecastUi.series) || choices[0];
    const showBand = dailyMode || selected.id === "ensemble";
    const datasets = [
      { values: fact, color: "#0f766e", label: "Факт", fill: true },
      { values: dailyMode ? selected.point : lineOf(selected.point), color: selected.color, label: selected.name, dashed: true, fill: false },
    ];
    if (showBand) {
      if (dailyMode) {
        datasets.push(
          { values: selected.low, color: "#94a3b8", label: "Нижняя граница", dashed: true, fill: false },
          { values: selected.high, color: "#94a3b8", label: "Верхняя граница", dashed: true, fill: false }
        );
      } else {
        datasets.push(
          { values: lineOf(result.low), color: "#94a3b8", label: "Нижняя граница", dashed: true, fill: false },
          { values: lineOf(result.high), color: "#94a3b8", label: "Верхняя граница", dashed: true, fill: false }
        );
      }
    }
    const hideZeroDays = forecastUi.hideZeroDays && byPayment && (dailyMode || datesMode);
    if (hideZeroDays) {
      const lastActualIndex = fact.findLastIndex((value) => value != null && Number.isFinite(Number(value)) && Math.abs(Number(value)) >= 0.005);
      if (lastActualIndex >= 0) {
        datasets.slice(1).forEach((dataset) => {
          dataset.values[lastActualIndex] = fact[lastActualIndex];
        });
      }
    }
    const visibleIndexes = hideZeroDays
      ? labels.map((_, index) => index).filter((index) => {
          const actual = fact[index];
          const forecast = datasets[1]?.values?.[index];
          const hasActual = actual != null && Number.isFinite(Number(actual)) && Math.abs(Number(actual)) >= 0.005;
          const hasForecast = forecast != null && Number.isFinite(Number(forecast)) && Math.abs(Number(forecast)) >= 0.005;
          return hasActual || hasForecast;
        })
      : labels.map((_, index) => index);
    const chartLabels = visibleIndexes.map((index) => labels[index]);
    const chartDatasets = datasets.map((dataset) => ({
      ...dataset,
      values: visibleIndexes.map((index) => dataset.values[index]),
    }));
    forecastChartSnap = {
      labels, chartLabels, visibleIndexes, chartDatasets, history, future, metric, meta,
      byPayment, dailyMode, datesMode, selected, result, dailyResult, dailyProfile,
      shownHistory: dailyMode || datesMode ? null : history.months.slice(-36),
      dayKeys: dailyMode ? dailyResult.days : datesMode ? dailyChart.days : null,
    };
    paintForecastZoom(chartLabels, chartDatasets, dailyMode || datesMode);
    $("forecast-legend").innerHTML = choices
      .map((item) => `<button type="button" class="chart-leg ${item.id === selected.id ? "on" : ""}" data-forecast-series="${esc(item.id)}" title="Показать на графике"><i style="background:${item.color}"></i>${esc(item.name)}</button>`)
      .join("");
    const activePoint = selected.monthlyPoint || selected.point;
    const lowPoint = dailyMode ? selected.monthlyLow : result?.low;
    const highPoint = dailyMode ? selected.monthlyHigh : result?.high;
    const next = activePoint[0] || 0;
    const yearSum = forecastSum(activePoint.slice(0, Math.min(12, activePoint.length)));
    const past = forecastSum(history.values.slice(-Math.min(12, history.values.length)));
    const growth = Math.abs(past) > 0.005 ? (yearSum - past) / Math.abs(past) : null;
    const horizonSum = forecastSum(activePoint);
    $("forecast-kpi").innerHTML = `
      <div class="kpi"><div class="label">Ближайший месяц</div><div class="value">${esc(money(next))}</div><div class="sub">${esc(forecastMonthLabel(future[0]))}</div></div>
      <div class="kpi"><div class="label">Ближайшие 12 месяцев</div><div class="value">${esc(money(yearSum))}</div><div class="sub">${growth == null ? "прошлого года для сравнения нет" : `${growth >= 0 ? "+" : ""}${Math.round(growth * 100)}% к прошлым ${Math.min(12, history.values.length)} мес.`}</div></div>
      <div class="kpi"><div class="label">Весь горизонт</div><div class="value">${esc(money(horizonSum))}</div><div class="sub">${horizon} мес.${showBand ? ` · коридор ${esc(money(forecastSum(lowPoint)))} … ${esc(money(forecastSum(highPoint))) }` : ""}</div></div>
      <div class="kpi"><div class="label">История</div><div class="value">${history.values.length}</div><div class="sub">${esc(forecastMonthLabel(history.months[0]))} — ${esc(forecastMonthLabel(history.months[history.months.length - 1]))}</div></div>`;
    const years = forecastYearRows(future, activePoint, showBand ? lowPoint : activePoint, showBand ? highPoint : activePoint);
    $("forecast-years").innerHTML = `<table class="data"><thead><tr><th>Год</th><th class="num">Прогноз</th><th class="num">Коридор</th><th class="num">Месяцев</th></tr></thead><tbody>${years.map((row) => `<tr><td>${esc(row.year)}</td><td class="num">${esc(money(row.point))}</td><td class="num">${showBand ? `${esc(money(row.low))} … ${esc(money(row.high))}` : "—"}</td><td class="num">${row.count}</td></tr>`).join("")}</tbody></table>`;
    const score = (value) => (value == null ? "—" : `${(value * 100).toFixed(1)}%`);
    const modelRow = (id, name, sum, metricScore) => `<tr class="${id === selected.id ? "is-on" : ""}" data-forecast-series="${esc(id)}"><td>${id === selected.id ? `<b>${esc(name)}</b>` : esc(name)}</td><td class="num">${esc(money(sum))}</td><td class="num">${esc(score(metricScore))}</td></tr>`;
    const body = dailyMode
      ? choices.map((model) => modelRow(model.id, model.name, forecastSum(model.monthlyPoint), model.score)).join("")
      : result.models.slice().sort((a, b) => (a.smape ?? 9) - (b.smape ?? 9)).map((model) => modelRow(model.id, model.name, forecastSum(model.point), model.smape)).join("");
    const ensembleRow = dailyMode ? "" : modelRow("ensemble", "Ансамбль", forecastSum(result.ensemble), result.ensembleSmape);
    $("forecast-models").innerHTML = `<table class="data"><thead><tr><th>Модель</th><th class="num">Сумма горизонта</th><th class="num">${dailyMode ? "WAPE" : "sMAPE"}</th></tr></thead><tbody>${ensembleRow}${body}</tbody></table>`;
    const checked = dailyMode
      ? dailyResult.hold && dailyResult.models.some((model) => model.score != null)
        ? "WAPE проверяет прогноз на последних 28 днях: модель обучается только на предыдущих днях, а затем прогноз сравнивается с фактом."
        : "Для WAPE нужны 90 дней истории и минимум два поступления до контрольных 28 дней; также на проверке должен быть ненулевой фактический объём."
      : result.hold ? `sMAPE проверяется на последних ${result.hold} месяцах. Модель обучается на более ранних месяцах, а затем её прогноз сравнивается с фактическими суммами.` : "Ряд короткий, проверка на хвосте недоступна.";
    const partial = history.partial ? " Текущий неполный месяц в обучение не входит: его сумма ещё может измениться." : "";
    const factNote = byPayment ? " Ряд по дате оплаты." : "";
    const dailyNote = dailyMode
      ? (dailyResult.fallback ? " Календарная модель учитывает недельный профиль; для годовой сезонности недостаточно двух лет истории." : " Календарная модель учитывает недельную и годовую сезонность.")
        + (dailyResult.positiveCount >= 2 && !meta.allowNegative ? " К ней добавлены методы для прерывистых поступлений: Кростон, SBA и TSB." : meta.allowNegative ? " Методы прерывистого спроса не применяются к отрицательным значениям чистого потока." : " Для методов прерывистого спроса пока недостаточно положительных наблюдений.")
      : datesMode
        ? dailyProfile.fallback ? " Исторического распределения по числам месяца нет — прогноз распределён равномерно." : " Месячная сумма распределена по фактическим числам оплат."
        : "";
    const note = checked + partial + factNote + dailyNote + (dailyMode ? "" : " Медиана моделей: " + result.picked.slice(0, 4).join(", ") + ".");
    const noteBox = $("forecast-note");
    if (noteBox) noteBox.textContent = note;
    const basis = dailyMode ? "ежедневные модели · " : datesMode ? "распределение по фактическим датам · " : byPayment ? "по дате оплаты · " : "";
    $("forecast-chart-sub").textContent = showBand
      ? `${basis}${meta.label.toLowerCase()} · прогноз и коридор неопределённости`
      : `${basis}${meta.label.toLowerCase()} · ${selected.name}`;
  }

  function enhanceInsightTables(root) {
    root.querySelectorAll(".insight-table table, table.data").forEach((table) => {
      if (table.dataset.modalSortReady) return;
      table.dataset.modalSortReady = "1";
      table.querySelectorAll("thead th").forEach((th, index) => {
        const label = th.textContent.trim();
        if (!label) return;
        th.dataset.sortColumn = String(index);
        th.setAttribute("aria-sort", "none");
        th.innerHTML = `<button type="button" class="insight-sort-button" data-insight-sort="${index}"><span>${label}</span><i aria-hidden="true">↕</i></button>`;
      });
      table.addEventListener("click", (event) => {
        const button = event.target.closest("[data-insight-sort]");
        if (!button) return;
        const column = Number(button.dataset.insightSort);
        const direction = table.dataset.sortColumn === String(column) && table.dataset.sortDirection === "asc" ? "desc" : "asc";
        table.dataset.sortColumn = String(column);
        table.dataset.sortDirection = direction;
        const rows = [...table.tBodies].flatMap((body) => [...body.rows]);
        const cellValue = (row) => row.cells[column]?.textContent.trim() || "";
        const numeric = table.tHead.rows[0]?.cells[column]?.classList.contains("num");
        const parseNumber = (value) => {
          const cleaned = value.replace(/[^0-9,.-]/g, "").replace(/\s/g, "").replace(",", ".");
          const number = Number(cleaned);
          return Number.isFinite(number) ? number : null;
        };
        rows.sort((a, b) => {
          const av = cellValue(a), bv = cellValue(b);
          const an = parseNumber(av), bn = parseNumber(bv);
          let result;
          if (numeric || (an !== null && bn !== null)) result = (an ?? Number.NEGATIVE_INFINITY) - (bn ?? Number.NEGATIVE_INFINITY);
          else result = av.localeCompare(bv, "ru", { numeric: true, sensitivity: "base" });
          return direction === "asc" ? result : -result;
        });
        rows.forEach((row) => row.parentElement.appendChild(row));
        table.querySelectorAll("thead th").forEach((th) => {
          const active = th.dataset.sortColumn === String(column);
          th.setAttribute("aria-sort", active ? (direction === "asc" ? "ascending" : "descending") : "none");
          const icon = th.querySelector(".insight-sort-button i");
          if (icon) icon.textContent = active ? (direction === "asc" ? "↑" : "↓") : "↕";
        });
      });
    });
  }

  function setInsightModalBody(html) {
    const body = $("insight-modal-body");
    body.innerHTML = html;
    enhanceInsightTables(body);
    const table = body.querySelector(".insight-table");
    if (table) {
      const filter = document.createElement("label");
      filter.className = "insight-table-filter";
      filter.innerHTML = `<span aria-hidden="true">⌕</span><input type="search" data-insight-filter placeholder="Поиск по таблице…" autocomplete="off"></label>`;
      table.before(filter);
    }
  }

  function openForecastChartPoint(chartIndex, seriesIndex) {
    const snap = forecastChartSnap;
    if (!snap || chartIndex < 0 || chartIndex >= snap.chartLabels.length) return;
    const rawIndex = snap.visibleIndexes[chartIndex];
    const label = snap.labels[rawIndex];
    const dataset = snap.chartDatasets[seriesIndex];
    const value = Number(dataset?.values?.[chartIndex]);
    const isActual = seriesIndex === 0;
    const isLow = seriesIndex === 2;
    const isHigh = seriesIndex === 3;
    const metricLabel = snap.meta.label;
    const isDaily = snap.dailyMode || snap.datesMode;
    let actualRows = [];
    let periodLabel = label;
    if (isActual) {
      const key = isDaily ? snap.dayKeys?.[rawIndex] : snap.shownHistory?.[rawIndex];
      if (key) {
        (state.doc?.orders || []).forEach((order) => {
          (order.lines || []).forEach((line) => {
            if (isFrozenLine(line)) return;
            const day = forecastLineDay(line, order);
            if (!day) return;
            const matches = isDaily ? day === key : day.slice(0, 7) === key;
            if (matches) actualRows.push({ order, line, totals: lineTotals(line, order) });
          });
        });
      }
    }
    const actualSum = actualRows.reduce((sum, row) => {
      const totals = row.totals;
      return sum + (snap.metric === "paid" ? totals.paid : snap.metric === "cost" ? (totals.expense ? totals.cost : 0) : snap.metric === "net" ? (totals.expense ? -totals.cost : totals.after) : (totals.expense ? 0 : totals.after));
    }, 0);
    const bandLow = snap.chartDatasets[2]?.values?.[chartIndex];
    const bandHigh = snap.chartDatasets[3]?.values?.[chartIndex];
    let heading = isActual ? "Фактические данные" : isLow ? "Нижняя граница коридора" : isHigh ? "Верхняя граница коридора" : "Прогноз модели";
    const seriesName = dataset?.label || heading;
    let lead = isActual
      ? `${actualRows.length} позиций · ${money(actualSum)}`
      : `${seriesName}: ${money(Number.isFinite(value) ? value : 0)}`;
    if (!isActual && bandLow != null && bandHigh != null && !isLow && !isHigh) {
      lead += ` · коридор ${money(bandLow)} — ${money(bandHigh)}`;
    }
    let body;
    if (isActual) {
      body = actualRows.length
        ? `<div class="table-wrap insight-table"><table><thead><tr><th>Заказ</th><th>Позиция</th><th>Дата</th><th class="num">Выручка</th><th class="num">Оплачено</th><th class="num">Расход</th></tr></thead><tbody>${actualRows.map((row) => `<tr><td>${esc(row.order.number || row.order.name || "—")}</td><td>${esc(row.line.product || row.line.name || "—")}</td><td>${esc(forecastLineDay(row.line, row.order) || "—")}</td><td class="num">${esc(money(row.totals.expense ? 0 : row.totals.after))}</td><td class="num">${esc(money(row.totals.paid))}</td><td class="num">${esc(money(row.totals.expense ? row.totals.cost : 0))}</td></tr>`).join("")}</tbody></table></div>`
        : `<p class="insight-empty">За этот период фактических строк нет.</p>`;
    } else {
      const algorithm = snap.selected?.name || "выбранная модель";
      const detailRows = [
        ["Показатель", metricLabel],
        ["Алгоритм", algorithm],
        ["Значение точки", money(Number.isFinite(value) ? value : 0)],
        ...(bandLow != null && bandHigh != null ? [["Нижняя граница", money(bandLow)], ["Верхняя граница", money(bandHigh)]] : []),
        ["Режим графика", snap.dailyMode ? "Ежедневные модели" : snap.datesMode ? "Распределение по фактическим числам месяца" : "Помесячный прогноз"],
        ["Основа", snap.byPayment ? "По дате оплаты" : "По дате заказа"],
      ];
      body = `<div class="insight-stats">${detailRows.map(([name, val]) => `<div class="insight-stat"><span>${esc(name)}</span><b>${esc(val)}</b></div>`).join("")}</div>`;
    }
    const modal = insightModal();
    modal.querySelector(".modal-card").style.setProperty("--tint", isActual ? "#0f766e" : "#2563eb");
    $("insight-modal-title").textContent = `${heading} · ${periodLabel}`;
    $("insight-modal-scope").textContent = `${metricLabel} · ${snap.dailyMode ? "ежедневная детализация" : snap.datesMode ? "дневное распределение прогноза" : "помесячный график"}`;
    $("insight-modal-lead").textContent = lead;
    setInsightModalBody(body);
    modal.classList.add("open");
  }

  function forecastZoomRange(length) {
    if (!length) return { from: 0, to: -1 };
    const from = Math.max(0, Math.min(forecastZoom.from, length - 1));
    const to = forecastZoom.to < 0 ? length - 1 : Math.max(from, Math.min(forecastZoom.to, length - 1));
    return { from, to };
  }

  function setForecastZoomPreset(value) {
    const length = forecastZoomData.labels.length;
    if (!length) return;
    if (value === "all") {
      forecastZoom.from = 0;
      forecastZoom.to = length - 1;
      return;
    }
    const amount = Math.max(3, Number(value) || length);
    forecastZoom.to = length - 1;
    forecastZoom.from = Math.max(0, length - amount);
  }

  function renderForecastZoomBar(labels, range, daily) {
    const el = $("forecast-chart-zoom");
    if (!el) return;
    const length = labels.length;
    el.hidden = length < 4;
    if (length < 4) return;
    const presets = daily
      ? [["all", "Всё"], ["365", "Год"], ["180", "6 мес"], ["90", "3 мес"], ["30", "Месяц"]]
      : [["all", "Всё"], ["12", "Год"], ["6", "6 мес"], ["3", "3 мес"]];
    el.innerHTML = `<div class="chart-zoom-presets">${presets.map(([value, title]) =>
      `<button type="button" class="chart-leg zoom-preset ${value === "all" && range.from === 0 && range.to === length - 1 ? "on" : value !== "all" && range.to === length - 1 && range.from === Math.max(0, length - Number(value)) ? "on" : ""}" data-forecast-zoom="${value}">${title}</button>`
    ).join("")}</div>
    <span class="chart-zoom-range">${esc(labels[range.from])} — ${esc(labels[range.to])} · ${range.to - range.from + 1} из ${length}</span>
    <button type="button" class="info-btn chart-zoom-hint" title="Колесо — масштаб. Перетаскивание — сдвиг. Двойной щелчок — весь график." aria-label="Как управлять графиком">i</button>`;
  }

  function paintForecastZoom(labels, datasets, daily) {
    forecastZoomData.labels = labels;
    forecastZoomData.datasets = datasets;
    forecastZoomData.daily = daily;
    const length = labels.length;
    if (forecastZoom.to < 0 || forecastZoom.to >= length || forecastZoom.from >= length) {
      forecastZoom.from = 0;
      forecastZoom.to = length - 1;
    }
    paintForecastZoomRange();
    bindForecastZoom($("chart-forecast"));
  }

  function paintForecastZoomRange() {
    const canvas = $("chart-forecast");
    if (!canvas) return;
    const { labels, datasets, daily } = forecastZoomData;
    const range = forecastZoomRange(labels.length);
    canvas.dataset.forecastLength = String(labels.length);
    FinCharts.line(canvas, {
      labels: labels.slice(range.from, range.to + 1),
      datasets: datasets.map((dataset) => ({ ...dataset, values: dataset.values.slice(range.from, range.to + 1) })),
      onPick: (index, label, seriesIndex) => openForecastChartPoint(range.from + index, seriesIndex),
    });
    renderForecastZoomBar(labels, range, daily);
  }

  function bindForecastZoom(canvas) {
    if (!canvas || canvas.dataset.forecastZoomBound) return;
    canvas.dataset.forecastZoomBound = "1";
    const PAD_L = 58;
    const PAD_R = 18;
    let drag = null;
    canvas.addEventListener("wheel", (event) => {
      const length = forecastZoomData.labels.length;
      if (length < 4) return;
      event.preventDefault();
      const range = forecastZoomRange(length);
      const span = range.to - range.from;
      const rect = canvas.getBoundingClientRect();
      const anchor = Math.min(1, Math.max(0, (event.clientX - rect.left - PAD_L) / Math.max(1, rect.width - PAD_L - PAD_R)));
      const nextSpan = Math.min(length - 1, Math.max(2, Math.round(span * (event.deltaY > 0 ? 1.25 : 0.8))));
      if (nextSpan === span) return;
      let from = Math.round(range.from + anchor * span - anchor * nextSpan);
      from = Math.max(0, Math.min(from, length - 1 - nextSpan));
      forecastZoom.from = from;
      forecastZoom.to = from + nextSpan;
      paintForecastZoomRange();
    }, { passive: false });
    canvas.addEventListener("pointerdown", (event) => {
      const length = forecastZoomData.labels.length;
      if (event.button !== 0 || length < 4) return;
      const range = forecastZoomRange(length);
      if (range.from === 0 && range.to === length - 1) return;
      drag = { x: event.clientX, from: range.from, to: range.to };
      canvas.setPointerCapture?.(event.pointerId);
      canvas.classList.add("is-panning");
    });
    canvas.addEventListener("pointermove", (event) => {
      if (!drag) return;
      const length = forecastZoomData.labels.length;
      const rect = canvas.getBoundingClientRect();
      const span = drag.to - drag.from;
      const perPoint = Math.max(1, rect.width - PAD_L - PAD_R) / Math.max(1, span);
      const from = Math.max(0, Math.min(drag.from + Math.round((drag.x - event.clientX) / perPoint), length - 1 - span));
      if (from === forecastZoom.from) return;
      forecastZoom.from = from;
      forecastZoom.to = from + span;
      paintForecastZoomRange();
    });
    const stop = () => {
      drag = null;
      canvas.classList.remove("is-panning");
    };
    canvas.addEventListener("pointerup", stop);
    canvas.addEventListener("pointercancel", stop);
    canvas.addEventListener("dblclick", () => {
      forecastZoom.from = 0;
      forecastZoom.to = forecastZoomData.labels.length - 1;
      paintForecastZoomRange();
    });
  }

  function bindForecast() {
    $("forecast-metric")?.addEventListener("change", (event) => {
      forecastUi.metric = event.target.value || "revenue";
      if (state.view === "forecast") renderForecast();
    });
    $("forecast-horizon")?.addEventListener("change", (event) => {
      const next = Number(event.target.value);
      forecastUi.horizon = [6, 12, 24, 36, 60].includes(next) ? next : 12;
      if (state.view === "forecast") renderForecast();
    });
    $("view-forecast")?.addEventListener("click", (event) => {
      const toggle = event.target.closest("[data-forecast-mode-toggle]");
      if (toggle && state.doc && payFactOn("forecast")) {
        const modes = ["monthly", "dates", "daily"];
        const current = modes.includes(forecastUi.mode) ? forecastUi.mode : "monthly";
        const next = modes[(modes.indexOf(current) + 1) % modes.length];
        const ui = state.doc.ui && typeof state.doc.ui === "object" ? state.doc.ui : (state.doc.ui = {});
        if (ui.forecast_mode !== next) {
          ui.forecast_mode = next;
          markDirty("Режим прогноза");
        }
        forecastUi.mode = next;
        renderForecast();
        return;
      }
      const zeroToggle = event.target.closest("#forecast-zero-toggle");
      if (zeroToggle && payFactOn("forecast") && forecastUi.mode !== "monthly") {
        forecastUi.hideZeroDays = !forecastUi.hideZeroDays;
        const ui = state.doc.ui && typeof state.doc.ui === "object" ? state.doc.ui : (state.doc.ui = {});
        ui.forecast_hide_zero_days = forecastUi.hideZeroDays;
        markDirty("Отображение нулевых дней прогноза");
        renderForecast();
        return;
      }
      const zoomButton = event.target.closest("[data-forecast-zoom]");
      if (zoomButton) {
        setForecastZoomPreset(zoomButton.dataset.forecastZoom);
        paintForecastZoomRange();
        return;
      }
      const pick = event.target.closest("[data-forecast-series]");
      if (!pick) return;
      forecastUi.series = pick.dataset.forecastSeries || "ensemble";
      renderForecast();
    });
  }

  if (typeof document !== "undefined") bindForecast();
