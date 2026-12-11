const terminalStorage = "psx.scanner.chart.v2";
const legacyStorage = "psx.scanner.chart.v1";

function readChartStorage(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; }
    catch { return fallback; }
}

function writeChartStorage(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch { return false; }
}

const drawingTools = [
    ["crosshair", "Crosshair and pan", "M12 3V9M12 15V21M3 12H9M15 12H21M12 12h.01"],
    ["trend", "Trendline", "M5 19L19 5M3 19a2 2 0 1 0 4 0a2 2 0 1 0-4 0M17 5a2 2 0 1 0 4 0a2 2 0 1 0-4 0"],
    ["horizontal", "Horizontal line", "M3 12H21M12 10v4"],
    ["vertical", "Vertical line", "M12 3V21M10 12h4"],
    ["fibonacci", "Fibonacci retracement", "M4 5H20M4 9H20M4 14H20M4 19H20M5 19L19 5"],
    ["rectangle", "Rectangle", "M4 5H20V19H4Z"],
    ["brush", "Brush", "M5 17l2-5l9-8l4 4l-8 9l-5 2M5 17l-2 4l4-2"],
    ["text", "Text annotation", "M5 5H19M12 5V19M8 19H16"],
    ["measure", "Price and distance measurement", "M3 15L15 3L21 9L9 21ZM7 11l3 3M10 8l3 3M13 5l3 3"],
    ["remove", "Remove last drawing", "M4 7H20M9 4H15M6 7L7 20H17L18 7M10 10V17M14 10V17"],
];

function drawToolIcon(path) {
    const canvas = document.createElement("canvas");
    const density = Math.max(1, window.devicePixelRatio || 1);
    canvas.width = canvas.height = 20 * density;
    canvas.setAttribute("aria-hidden", "true");
    const context = canvas.getContext("2d");
    context.scale(canvas.width / 24, canvas.height / 24);
    context.strokeStyle = "currentColor";
    context.lineWidth = 1.4;
    context.lineCap = context.lineJoin = "round";
    return {canvas, context, path: new Path2D(path)};
}

function migrateDrawings(items) {
    if (!Array.isArray(items)) return [];
    const point = (day, price) => [String(day).slice(0, 10), Number(price)];
    return items.flatMap(item => {
        const shapes = (item?.shapes ?? []).flatMap(shape => {
            if (shape.type === "path") {
                const points = [...shape.path.matchAll(/[ML](d{4}-d{2}-d{2})[^,]*,(-?[d.]+(?:e[+-]?d+)?)/gi)]
                    .map(match => point(match[1], match[2]));
                return points.length > 1 ? [{kind: "brush", points}] : [];
            }
            if (shape.xref === "x domain") return [{kind: "horizontal", points: [point(item.date, shape.y0)]}];
            if (shape.yref === "y domain") return [{kind: "vertical", points: [point(shape.x0, 0)]}];
            if (shape.type === "line" || shape.type === "rect") {
                return [{kind: shape.type === "line" ? "trend" : "rectangle",
                    points: [point(shape.x0, shape.y0), point(shape.x1, shape.y1)]}];
            }
            return [];
        });
        const labels = (item?.labels ?? []).map(label => ({
            kind: "text", points: [point(label.x, label.y)],
            text: String(label.text ?? "").replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"),
        }));
        return [...shapes, ...labels];
    });
}

function mountDrawings({terminal, chart, pane, activeSeries, dates, symbol, cutoff, dark, status}) {
    const graph = terminal.querySelector(".psx-terminal-graph");
    const tools = terminal.querySelector(".psx-terminal-draw");
    const note = terminal.querySelector(".psx-terminal-note");
    const undoButton = terminal.querySelector('[data-action="undo"]');
    const redoButton = terminal.querySelector('[data-action="redo"]');
    const storageKey = terminalStorage + ".drawings." + symbol;
    const saved = readChartStorage(storageKey, null);
    const all = Array.isArray(saved) ? saved : migrateDrawings(readChartStorage(legacyStorage + ".drawings." + symbol, []));
    const valid = all.filter(item => Array.isArray(item?.points) && item.points.length &&
        item.points.every(point => /^d{4}-d{2}-d{2}$/.test(point[0]) && Number.isFinite(point[1])));
    const future = valid.filter(item => item.points.some(point => point[0] > cutoff));
    const undo = [], redo = [];
    const dateIndex = new Map(dates.map((date, index) => [date, index]));
    const color = dark ? "#8bcaff" : "#195a9c";
    let drawings = valid.filter(item => item.points.every(point => point[0] <= cutoff));
    let tool = "crosshair", pending = [], preview, brushPointer, requestUpdate = () => {};
    const events = new AbortController();

    function save() {
        return writeChartStorage(storageKey, [...drawings, ...future]);
    }

    function updateDrawingState() {
        undoButton.disabled = !undo.length;
        redoButton.disabled = !redo.length;
        save();
        requestUpdate();
    }

    function updateDrawings(next) {
        undo.push(drawings);
        if (undo.length > 100) undo.shift();
        redo.length = 0;
        drawings = next;
        updateDrawingState();
    }

    function history(action) {
        const from = action === "undo" ? undo : redo;
        const to = action === "undo" ? redo : undo;
        if (!from.length) return;
        to.push(drawings);
        drawings = from.pop();
        updateDrawingState();
    }

    const dateAt = date => {
        if (dateIndex.has(date)) return date;
        let low = 0, high = dates.length - 1;
        while (low < high) {
            const middle = Math.floor((low + high) / 2);
            if (dates[middle] < date) low = middle + 1;
            else high = middle;
        }
        return dates[low];
    };

    function renderDrawing(context, width, drawing) {
        const points = drawing.points.map(([day, price]) => [
            chart.timeScale().timeToCoordinate(dateAt(day)), activeSeries().priceToCoordinate(price),
        ]);
        const [a, b] = points;
        const leg = (x1, y1, x2, y2) => {
            context.beginPath();
            context.moveTo(x1, y1);
            context.lineTo(x2, y2);
            context.stroke();
        };
        if (drawing.kind === "vertical") {
            if (a[0] != null) leg(a[0], 0, a[0], pane.getHeight());
        } else if (drawing.kind === "horizontal") {
            if (a[1] != null) leg(0, a[1], width, a[1]);
        } else if (points.every(pair => pair.every(coordinate => coordinate != null))) {
            if (drawing.kind === "text") {
                context.fillText(drawing.text, a[0] + 4, a[1] - 4);
            } else if (drawing.kind === "rectangle" && b) {
                context.save();
                context.globalAlpha = .12;
                context.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
                context.restore();
                context.strokeRect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
            } else if (drawing.kind === "fibonacci" && b) {
                const [left, right] = [a[0], b[0]].sort((first, second) => first - second);
                const [firstPrice, lastPrice] = drawing.points.map(point => point[1]);
                for (const level of [0, .236, .382, .5, .618, .786, 1]) {
                    const y = activeSeries().priceToCoordinate(lastPrice + (firstPrice - lastPrice) * level);
                    if (y == null) continue;
                    leg(left, y, right, y);
                    context.fillText((level * 100).toFixed(1) + "%", left + 4, y - 3);
                }
            } else if (drawing.kind === "measure" && b) {
                const [[day, price], [lastDay, lastPrice]] = drawing.points;
                const delta = lastPrice - price;
                const days = Math.round(Math.abs(Date.parse(lastDay) - Date.parse(day)) / 86400000);
                const percent = price ? (100 * delta / price).toFixed(2) + "%" : "";
                leg(a[0], a[1], b[0], b[1]);
                context.fillText(delta.toFixed(2) + " PKR  " + percent + "  " + days + "d", b[0] + 5, b[1] - 6);
            } else if (b) {
                context.beginPath();
                context.moveTo(a[0], a[1]);
                points.slice(1).forEach(([x, y]) => context.lineTo(x, y));
                context.stroke();
            }
        }
    }

    const renderer = {
        draw(target) {
            target.useMediaCoordinateSpace(({context, mediaSize}) => {
                context.save();
                context.strokeStyle = context.fillStyle = color;
                context.lineWidth = 1.4;
                context.font = "12px Inter, sans-serif";
                drawings.forEach(drawing => renderDrawing(context, mediaSize.width, drawing));
                if (pending.length && preview) {
                    context.globalAlpha = .65;
                    renderDrawing(context, mediaSize.width, {kind: tool, points: [...pending, preview]});
                }
                context.restore();
            });
        },
    };
    pane.attachPrimitive({
        attached: parameters => { requestUpdate = parameters.requestUpdate; },
        paneViews: () => [{zOrder: () => "top", renderer: () => renderer}],
    });

    function select(next) {
        tool = next;
        pending = [];
        preview = undefined;
        graph.dataset.drawing = String(tool !== "crosshair");
        for (const button of tools.querySelectorAll("button[aria-pressed]")) {
            button.setAttribute("aria-pressed", String(button.dataset.tool === tool));
        }
        note.hidden = tool !== "text";
        if (tool === "text") note.focus();
        status.textContent = ({
            crosshair: "", horizontal: "Select a price level.", vertical: "Select a date.",
            text: "Type an annotation and select a point.", brush: "Drag to draw freehand.",
        })[tool] ?? "Select two points.";
        requestUpdate();
    }

    tools.replaceChildren();
    for (const [kind, label, path] of drawingTools) {
        const button = document.createElement("button");
        button.type = "button";
        button.title = label;
        button.setAttribute("aria-label", label);
        button.dataset.tool = kind;
        if (kind !== "remove") button.setAttribute("aria-pressed", String(kind === tool));
        const icon = drawToolIcon(path);
        button.append(icon.canvas);
        tools.append(button);
        icon.context.strokeStyle = getComputedStyle(button).color;
        icon.context.stroke(icon.path);
        button.onclick = () => kind === "remove"
            ? (drawings.length && updateDrawings(drawings.slice(0, -1))) : select(kind);
    }

    function chartPoint(event) {
        const box = graph.getBoundingClientRect();
        const x = event.clientX - box.left;
        const y = event.clientY - box.top;
        if (x < 0 || x >= chart.timeScale().width() || y < 0 || y >= pane.getHeight()) return;
        const index = chart.timeScale().coordinateToLogical(x);
        const price = activeSeries().coordinateToPrice(y);
        if (index != null && Number.isFinite(price)) {
            return [dates[Math.max(0, Math.min(dates.length - 1, Math.round(index)))], price];
        }
    }

    function intercept(event) {
        event.preventDefault();
        event.stopPropagation();
    }

    const listen = (type, handler) => graph.addEventListener(type, handler, {capture: true, signal: events.signal});
    listen("pointerdown", event => {
        if (tool === "crosshair" || event.button !== 0) return;
        const point = chartPoint(event);
        if (!point) return;
        intercept(event);
        if (tool === "brush") {
            brushPointer = event.pointerId;
            pending = [point];
            graph.setPointerCapture(event.pointerId);
        } else if (["horizontal", "vertical", "text"].includes(tool)) {
            const text = note.value.trim();
            if (tool === "text" && !text) return;
            updateDrawings([...drawings, {kind: tool, points: [point], text}]);
            select("crosshair");
        } else if (pending.length) {
            updateDrawings([...drawings, {kind: tool, points: [pending[0], point]}]);
            select("crosshair");
        } else {
            pending = [point];
            status.textContent = "Select the second point.";
        }
    });
    listen("pointermove", event => {
        if (!pending.length) return;
        const point = chartPoint(event);
        if (!point) return;
        preview = point;
        if (tool === "brush" && brushPointer === event.pointerId && pending.length < 500) pending.push(point);
        requestUpdate();
    });
    listen("pointerup", event => {
        if (brushPointer !== event.pointerId) return;
        intercept(event);
        brushPointer = undefined;
        if (pending.length > 1) updateDrawings([...drawings, {kind: "brush", points: pending}]);
        pending = [];
        preview = undefined;
        requestUpdate();
    });
    listen("pointercancel", () => {
        brushPointer = undefined;
        pending = [];
        preview = undefined;
        requestUpdate();
    });

    undoButton.disabled = redoButton.disabled = true;
    return {history, save, dispose: () => events.abort()};
}
