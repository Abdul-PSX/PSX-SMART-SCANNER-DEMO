const chartGroups = {
    RSI: ["RSI14"], MACD: ["MACD", "MACD signal", "MACD histogram"],
    Volume: ["Volume"], "Volume SMA20": ["Volume SMA20"],
};
const overlayColors = {
    RSI14: "#8968d3", MACD: "#427cc9", "MACD signal": "#c77514",
};
const terminalInstances = new WeakMap();

function prepareSymbols(terminal, symbols, selected, choose) {
    const form = terminal.querySelector("form");
    const input = form.querySelector("input");
    const list = form.querySelector("datalist");
    const choices = new Map(Object.entries(symbols));
    const label = (symbol, name) => name && name !== symbol ? symbol + " | " + name : symbol;
    list.id = "psx-symbols-" + crypto.randomUUID();
    input.setAttribute("list", list.id);
    input.value = selected;
    list.replaceChildren(...[...choices].map(([symbol, name]) => new Option(label(symbol, name), symbol)));
    input.onfocus = () => input.select();
    form.onsubmit = event => {
        event.preventDefault();
        const symbol = input.value.split("|", 1)[0].trim().toUpperCase();
        if (choices.has(symbol)) {
            input.setCustomValidity("");
            if (symbol !== selected) choose(symbol);
        } else {
            input.setCustomValidity("Select a symbol from the scanner universe.");
            input.reportValidity();
        }
    };
    input.oninput = () => input.setCustomValidity("");
    input.onchange = () => {
        if (input.value.includes("|")) form.requestSubmit();
    };
    return () => {
        form.onsubmit = input.onfocus = input.oninput = input.onchange = null;
    };
}

function createTerminal(terminal, data, setTriggerValue) {
    const {
        createChart, CandlestickSeries, LineSeries, HistogramSeries, CrosshairMode,
        PriceScaleMode, LineStyle, LastPriceAnimationMode,
    } = window.LightweightCharts;
    const {bars, indicators, cutoff, dark, symbol, symbols} = data;
    const find = selector => terminal.querySelector(selector);
    const graph = find(".psx-terminal-graph");
    const panel = find(".psx-terminal-panel");
    const chartType = find("select");
    const status = find(".psx-terminal-status");
    const indicatorMenu = find(".psx-terminal-indicators");
    const mainReadout = find(".psx-terminal-summary");
    const prefs = readChartStorage(terminalStorage, {});
    const active = new Map();
    const chartUp = dark ? "#36bc9e" : "#008b73";
    const chartDown = dark ? "#f47b8e" : "#d14459";
    const muted = dark ? "#93a9bf" : "#56687d";
    const background = dark ? "#101d2b" : "#ffffff";
    const ink = dark ? "#dbe6f1" : "#28394c";
    const grid = dark ? "#243447" : "#eef2f6";
    const priceFormat = new Intl.NumberFormat("en-PK", {maximumFractionDigits: 2});
    const volumeFormat = new Intl.NumberFormat("en", {notation: "compact", maximumFractionDigits: 2});
    const money = value => value == null ? "—" : priceFormat.format(value);
    const volumeText = value => value == null ? "—" : volumeFormat.format(value);
    const dates = bars.map(bar => bar[0]);
    const byDate = new Map(bars.map(bar => [bar[0], bar]));
    const hasCandles = bars.some(bar => bar[1] != null);
    const resizeEvents = new AbortController();
    terminal.dataset.theme = dark ? "dark" : "light";
    find(".psx-terminal-symbol").textContent = symbol + " · 1D";
    chartType.options[0].disabled = !hasCandles;
    chartType.value = hasCandles && prefs.type !== "line" ? "candles" : "line";
    const clearSymbolSearch = prepareSymbols(terminal, symbols, symbol, candidate => {
        status.textContent = "Loading " + candidate + "…";
        setTriggerValue("symbol", candidate);
    });

    const chart = createChart(graph, {
        autoSize: true,
        layout: {
            background: {color: background}, textColor: ink, fontFamily: "Inter, system-ui, sans-serif",
            fontSize: 11, attributionLogo: true,
            panes: {separatorColor: grid, separatorHoverColor: dark ? "#3c5875" : "#b9cbdc", enableResize: true},
        },
        grid: {vertLines: {color: grid}, horzLines: {color: grid}},
        crosshair: {
            mode: CrosshairMode.Normal, vertLine: {color: muted}, horzLine: {color: muted},
        },
        rightPriceScale: {borderColor: grid, scaleMargins: {top: .12, bottom: .07}},
        timeScale: {borderColor: grid, timeVisible: false, rightOffset: 3},
    });

    const withoutMarker = {lastValueVisible: false, priceLineVisible: false};
    const candle = chart.addSeries(CandlestickSeries, {
        ...withoutMarker, upColor: chartUp, downColor: chartDown,
        borderUpColor: chartUp, borderDownColor: chartDown, wickUpColor: chartUp, wickDownColor: chartDown,
    }, 0);
    const close = chart.addSeries(LineSeries, {
        ...withoutMarker, color: dark ? "#86b7fd" : "#235c9a", lineWidth: 2,
        lastPriceAnimation: LastPriceAnimationMode.Disabled,
    }, 0);
    const unavailableCandle = chart.addSeries(LineSeries, {
        ...withoutMarker, color: muted, lineVisible: false, pointMarkersVisible: true, pointMarkersRadius: 2,
    }, 0);
    candle.setData(bars.map(([time, open, high, low, value]) =>
        open == null ? {time} : {time, open, high, low, close: value}));
    close.setData(bars.map(([time, , , , value]) => ({time, value})));
    unavailableCandle.setData(bars.map(([time, open, , , value]) => open == null ? {time, value} : {time}));
    const activeSeries = () => chartType.value === "candles" ? candle : close;
    let marker, markerSeries;

    function selectChartType() {
        const candles = chartType.value === "candles";
        candle.applyOptions({visible: candles});
        unavailableCandle.applyOptions({visible: candles});
        close.applyOptions({visible: !candles});
        if (marker) markerSeries.removePriceLine(marker);
        markerSeries = activeSeries();
        const [, open, , , value] = bars.at(-1);
        const comparison = open ?? bars.at(-2)?.[4] ?? value;
        marker = markerSeries.createPriceLine({
            price: value, color: value >= comparison ? chartUp : chartDown,
            lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true,
        });
    }
    selectChartType();

    const volume = chart.addSeries(HistogramSeries, {
        ...withoutMarker, priceFormat: {type: "volume"},
    }, 1);
    const volumeAverage = chart.addSeries(LineSeries, {
        ...withoutMarker, color: dark ? "#dfbd79" : "#6c5537", lineWidth: 2,
        priceFormat: {type: "volume"},
    }, 1);
    volume.setData(bars.map(([time, open, , , value, vol], index) => {
        const previous = open ?? bars[index - 1]?.[4];
        const color = previous == null ? muted : value >= previous ? chartUp : chartDown;
        return vol == null ? {time} : {time, value: vol, color};
    }));
    const points = name => (indicators[name] ?? []).map(([time, value]) => value == null ? {time} : {time, value});
    volumeAverage.setData(points("Volume SMA20"));
    const volumeByDate = new Map(indicators["Volume SMA20"] ?? []);
    const volumeReadout = document.createElement("span");
    volumeReadout.className = "psx-volume-readout";
    panel.append(volumeReadout);

    function showBar(bar) {
        const [date, open, high, low, value, vol] = bar;
        mainReadout.textContent = [date, "O " + money(open), "H " + money(high), "L " + money(low),
            "C " + money(value), "V " + volumeText(vol)].join("  ·  ");
        volumeReadout.textContent = "Volume " + volumeText(vol) + "  ·  SMA20 " + volumeText(volumeByDate.get(date));
    }
    showBar(bars.at(-1));
    chart.subscribeCrosshairMove(event => showBar(byDate.get(event.time) ?? bars.at(-1)));

    function adjustPanes() {
        const panes = chart.panes();
        panes[0].setStretchFactor(4);
        panes[1].setStretchFactor(1.05);
        panes.slice(2).forEach(pane => pane.setStretchFactor(.85));
        volumeReadout.style.top = (panes[0].getHeight() + 4) + "px";
    }

    const syncVolumePosition = () => {
        if (graph.clientHeight > 0) volumeReadout.style.top = (chart.panes()[0].getHeight() + 4) + "px";
    };
    chart.subscribeCrosshairMove(syncVolumePosition);
    const observer = new ResizeObserver(syncVolumePosition);
    observer.observe(graph);
    graph.addEventListener("pointerup", () => requestAnimationFrame(syncVolumePosition), {signal: resizeEvents.signal});
    chart.panes()[1].priceScale("right").applyOptions({scaleMargins: {top: .17, bottom: .02}});

    function toggleIndicator(name, visible) {
        if (name === "Volume" || name === "Volume SMA20") {
            (name === "Volume" ? volume : volumeAverage).applyOptions({visible});
            return;
        }
        if (visible && !active.has(name)) {
            const inPane = name === "RSI" || name === "MACD";
            const paneIndex = inPane ? chart.panes().length : 0;
            const created = chartGroups[name].map(trace => {
                const histogram = trace === "MACD histogram";
                const series = chart.addSeries(histogram ? HistogramSeries : LineSeries, {
                    ...withoutMarker, ...(histogram ? {} : {color: overlayColors[trace], lineWidth: 1}),
                }, paneIndex);
                const values = points(trace);
                series.setData(histogram ? values.map(point => point.value == null ? point :
                    {...point, color: point.value >= 0 ? chartUp : chartDown}) : values);
                return series;
            });
            if (name === "RSI") {
                for (const level of [30, 70]) {
                    created[0].createPriceLine({price: level, color: muted, lineStyle: LineStyle.Dotted,
                        axisLabelVisible: false, lineWidth: 1});
                }
            }
            active.set(name, created);
        } else if (!visible && active.has(name)) {
            active.get(name).forEach(series => chart.removeSeries(series));
            active.delete(name);
        }
        adjustPanes();
    }

    indicatorMenu.replaceChildren();
    for (const name of Object.keys(chartGroups)) {
        const row = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = prefs.indicators?.[name] ?? (name === "Volume" || name === "Volume SMA20");
        input.dataset.indicator = name;
        row.append(input, name);
        indicatorMenu.append(row);
        toggleIndicator(name, input.checked);
    }
    adjustPanes();

    const drawing = mountDrawings({
        terminal, chart, pane: chart.panes()[0], activeSeries, dates, symbol, cutoff, dark, status,
    });

    function savePreferences() {
        if (hasCandles) prefs.type = chartType.value;
        prefs.indicators = Object.fromEntries([...indicatorMenu.querySelectorAll("input")]
            .map(input => [input.dataset.indicator, input.checked]));
        return writeChartStorage(terminalStorage, prefs);
    }

    function dateRange(months) {
        const end = new Date(cutoff + "T00:00:00Z");
        const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months, 1));
        const maxDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
        start.setUTCDate(Math.min(maxDay, end.getUTCDate()));
        const target = start.toISOString().slice(0, 10);
        const first = months ? dates.findIndex(date => date >= target) : 0;
        const left = first < 0 ? 0 : first;
        chart.timeScale().setVisibleLogicalRange({from: Math.min(left, dates.length - 2) - .5, to: dates.length + 2});
        for (const button of terminal.querySelectorAll("[data-range]")) {
            button.setAttribute("aria-pressed", String(Number(button.dataset.range) === months));
        }
    }

    dateRange(6);
    let logarithmic = false;
    terminal.onchange = event => {
        if (event.target === chartType) {
            selectChartType();
            savePreferences();
        } else if (event.target.matches("[data-indicator]")) {
            toggleIndicator(event.target.dataset.indicator, event.target.checked);
            savePreferences();
        }
    };
    terminal.onclick = async event => {
        const button = event.target.closest("button");
        if (!button) return;
        if (button.dataset.range) dateRange(Number(button.dataset.range));
        switch (button.dataset.action) {
            case "undo":
            case "redo":
                drawing.history(button.dataset.action);
                break;
            case "save": {
                const savedDrawings = drawing.save();
                const savedPreferences = savePreferences();
                status.textContent = savedDrawings && savedPreferences ? "Saved in this browser." :
                    "Browser storage is unavailable.";
                break;
            }
            case "fullscreen":
                try {
                    if (document.fullscreenElement === terminal) await document.exitFullscreen();
                    else await terminal.requestFullscreen();
                } catch { status.textContent = "Fullscreen is unavailable in this browser."; }
                break;
            case "auto":
                chart.priceScale("right", 0).applyOptions({autoScale: true});
                break;
            case "log":
                logarithmic = !logarithmic;
                chart.priceScale("right", 0).applyOptions({
                    autoScale: true, mode: logarithmic ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
                });
                button.setAttribute("aria-pressed", String(logarithmic));
                break;
        }
    };

    terminal.dataset.state = "ready";
    requestAnimationFrame(syncVolumePosition);
    return () => {
        resizeEvents.abort();
        observer.disconnect();
        drawing.dispose();
        clearSymbolSearch();
        volumeReadout.remove();
        terminal.onclick = terminal.onchange = null;
        chart.remove();
    };
}

export default function ({parentElement, data, setTriggerValue}) {
    const terminal = parentElement.querySelector(".psx-terminal");
    const instance = Symbol();
    terminalInstances.get(terminal)?.dispose();
    terminal.dataset.state = "loading";
    try {
        const dispose = createTerminal(terminal, data, setTriggerValue);
        terminalInstances.set(terminal, {instance, dispose});
    } catch (error) {
        terminal.dataset.state = "error";
        console.error("PSX Scanner Chart could not initialize.", error);
    }
    return () => {
        const mounted = terminalInstances.get(terminal);
        if (mounted?.instance === instance) {
            mounted.dispose();
            terminalInstances.delete(terminal);
        }
    };
}
