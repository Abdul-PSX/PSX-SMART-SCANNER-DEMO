from base64 import b64encode
from html import escape
from pathlib import Path
from urllib.parse import urlencode

import pandas as pd
import plotly.graph_objects as go
from plotly.subplots import make_subplots
import streamlit as st

from native_terminal import native_terminal
from synthetic_data import (
    CATEGORIES, MA_PERIODS, PRICE_COLUMNS, REFERENCE_DATE,
    moving_average_options, moving_average_status, synthetic_session,
)

BASE = Path(__file__).resolve().parent
MA_STATUS_COLUMNS = tuple(f"MA{period} Status" for period in MA_PERIODS)
TABLE_COLUMNS = ("Stock", "Category", "LD", "Sector", "Indices", "Current Price",
                 "Daily Change (%)", "RSI", "MACD", "MACD Cross Status", "ADX",
                 "Volume Ratio", "Today Volume", "Score", *MA_STATUS_COLUMNS)
RSI_RANGES = {"RSI Above 50": (50, 100), "RSI Above 60": (60, 100),
              "RSI Above 70": (70, 100), "RSI Below 30": (0, 30), "RSI 30-70": (30, 70)}


def responsive_columns(key, widths):
    with st.container(key=key):
        return st.columns(widths)


def number(value, fmt, suffix=""):
    return "—" if pd.isna(value) else f"{value:{fmt}}{suffix}"


def sparkline(symbol, bars, dark):
    closes = [bar[4] for bar in bars[-16:]]
    if len(closes) < 2:
        return '<div class="elite-sparkline"><small>History unavailable</small></div>'
    low, high = min(closes), max(closes)
    spread = high - low
    points = " ".join(
        f"{2 + 116 * i / (len(closes) - 1):.2f},{14 - 10 * (price-low)/spread if spread else 9:.2f}"
        for i, price in enumerate(closes)
    )
    up = closes[-1] >= closes[0]
    stroke = ("#67e2b0" if up else "#ff9cae") if dark else ("#047857" if up else "#b91c1c")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 18" preserveAspectRatio="none">'
           f'<polyline points="{points}" fill="none" stroke="{stroke}" stroke-width="1.7" '
           'stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>')
    image = b64encode(svg.encode("ascii")).decode("ascii")
    return (f'<div class="elite-sparkline"><img src="data:image/svg+xml;base64,{image}" '
            f'alt="{symbol} last {len(closes)} closes"><small>{len(closes)} closes</small></div>')


def stock_card(row, histories, dark):
    ticker = row["Stock"]
    symbol = escape(ticker, quote=True)
    chart_url = "?" + urlencode({"chart": ticker})
    price = number(row["Current Price"], ",.2f")
    change = number(row["Daily Change (%)"], "+.2f", "%")
    trend = "positive" if change.startswith("+") else "negative" if change.startswith("-") else "neutral"
    ld = escape(str(row["LD"]), quote=True)
    badge = f'<span class="category-history" data-ld="{ld}">LD: {ld}</span>'
    stats = (("Volume", "Today Volume", ",.0f", ""), ("Vol spike", "Volume Ratio", ".2f", "x"),
             ("RSI", "RSI", ".2f", ""), ("Tech score", "Score", ".0f", ""))
    items = "".join(f"<div><dt>{label}</dt><dd>{number(row[key], fmt, suffix)}</dd></div>"
                    for label, key, fmt, suffix in stats)
    return (f'<article class="stock-card"><div class="stock-heading"><span class="stock-symbol">{symbol}</span>'
            f'<span class="stock-chart-actions">{badge}<a class="native-chart-button" href="{chart_url}" target="_self" '
            f'data-demo-chart="{symbol}" aria-haspopup="dialog" title="Native Chart Terminal" '
            f'aria-label="Open Native Chart Terminal for {symbol}">📈</a></span></div>'
            f'<div class="stock-price"><strong><span class="stock-currency">PKR</span> {price}</strong>'
            f'<span class="stock-change {trend}">{change}</span></div>'
            f'{sparkline(symbol, histories.get(ticker, ()), dark)}<dl class="stock-stats">{items}</dl></article>')


def render_board(frame, histories, dark):
    board = ['<div class="category-board">']
    for category, color in CATEGORIES.items():
        group = frame[frame["Category"].eq(category)]
        board.append(
            f'<section class="category-lane" aria-label="Category {category}" style="--category-accent:{color}">'
            f'<div class="category-heading" data-category="{category}"><span>{category}</span>'
            f'<span class="category-count">({len(group)})</span></div><div class="category-stocks">'
        )
        board.extend(stock_card(row, histories, dark) for row in group.to_dict("records"))
        if group.empty:
            board.append('<div class="stock-empty">No stocks</div>')
        board.append("</div></section>")
    st.html("".join(board) + "</div>")


def show_chart(histories, symbol, dark, key):
    periods = {"1M": 22, "3M": 66, "6M": 130, "All": None}
    period = st.segmented_control("Chart range", list(periods), default="3M", key=f"{key}_range") or "3M"
    prices = pd.DataFrame(histories[symbol], columns=PRICE_COLUMNS)
    if periods[period]:
        prices = prices.tail(periods[period])
    fig = make_subplots(rows=2, cols=1, shared_xaxes=True, row_heights=[.78, .22], vertical_spacing=.04)
    fig.add_trace(go.Candlestick(
        x=prices["Date"], open=prices["Open"], high=prices["High"], low=prices["Low"], close=prices["Close"],
        name=symbol, increasing_line_color="#159b76", decreasing_line_color="#d85a6b",
    ), row=1, col=1)
    fig.add_trace(go.Bar(x=prices["Date"], y=prices["Volume"], name="Volume", marker_color="#528caa"), row=2, col=1)
    fig.update_layout(template="plotly_dark" if dark else "plotly_white", height=500,
                      showlegend=False, dragmode="pan", xaxis_rangeslider_visible=False,
                      margin=dict(l=12, r=15, b=15, t=35), title=f"{symbol} · Daily candles")
    fig.update_yaxes(title_text="PKR", row=1, col=1)
    fig.update_yaxes(title_text="Volume", row=2, col=1)
    st.plotly_chart(fig, width="stretch", config={"displaylogo": False, "scrollZoom": True}, key=key)


def render(rows, histories, coverage, disclosure):
    st.set_page_config(page_title="PSX SMART SCANNER — DEMO EDITION", page_icon="📈", layout="wide")
    st.html(BASE / "dashboard.css")
    frame = pd.DataFrame(rows)
    for period, column in zip(MA_PERIODS, MA_STATUS_COLUMNS):
        frame[column] = frame["Stock"].map(
            lambda symbol: moving_average_status(histories.get(symbol, ()), period)
        )
    dark = st.session_state.get("elite_dark", False)
    scheme = "dark" if dark else "light"
    brand, trading, quick, theme = responsive_columns("scanner_header", [3.4, 1.35, 1.6, .8])
    with brand:
        st.html(f"""<div class="elite-brand" data-theme="{scheme}">
            <span class="elite-logo" aria-hidden="true"><i></i></span>
            <div><h1>PSX SMART SCANNER</h1><div class="elite-edition">Demo Edition</div></div></div>""")
        st.caption(disclosure)
        st.caption(
            "[PSX Lens (psxlens.com)](https://psxlens.com) — Market Data Provider for the Elite Edition. "
            "This Demo uses synthetic demonstration data. Technical indicators calculated by this scanner."
        )
    with trading:
        st.date_input("📅 Trading Date", REFERENCE_DATE, format="DD/MM/YYYY", disabled=True)
        st.caption(f"Reference session: {REFERENCE_DATE}")
    with quick:
        query = st.text_input("Search Stock", placeholder="Stock symbol or company").strip().casefold()
    with theme:
        st.toggle("Dark mode", key="elite_dark")

    st.caption(f"Session coverage | {len(coverage)} symbols | Available {len(frame)} | "
               f"Unavailable {len(coverage) - len(frame)}")
    st.html('<div class="elite-hero"><span>Pakistan Stock Exchange</span><h2>Technical scanner</h2>'
            '<p>Session overview and stock signals</p></div>')
    sectors = sorted({row["Sector"] for row in coverage if row["Sector"]})
    indices = sorted({item.strip() for value in frame["Indices"] for item in value.split(",") if item.strip()})
    for column, label, value, icon in zip(
        responsive_columns("scanner_metrics", 4),
        ("Stocks Analyzed", "Total Sectors", "Available Indices", "Symbol Universe"),
        (len(frame), len([sector for sector in sectors if sector]), len(indices), len(coverage)),
        ("candlestick_chart", "apartment", "monitoring", "public"),
    ):
        column.metric(label, value, icon=f":material/{icon}:")
    counts = frame["Category"].value_counts()
    distribution = "".join(
        f'<span data-category="{category}" style="--category-accent:{color};flex:{max(1, counts.get(category, 0))}">'
        f'{category} · {counts.get(category, 0)}</span>' for category, color in CATEGORIES.items()
    )
    st.html('<section class="elite-sentiment" aria-label="Market sentiment"><h2>Market sentiment</h2>'
            f'<div class="elite-distribution">{distribution}</div></section>')

    with st.container(key="filters_panel"), st.expander("Advanced filters"):
        sector_col, index_col, search_col = responsive_columns("market_filters", 3)
        sector = sector_col.selectbox("Sector", ["All Sectors", *filter(None, sectors)])
        index = index_col.selectbox("Index", ["All Indices", *indices])
        advanced_query = search_col.text_input("Search Stock", key="advanced_search").strip().casefold()
        grade_col, macd_col, ma50_col, ma200_col = responsive_columns("indicator_filters", 4)
        grade = grade_col.selectbox("Technical Category", ["All", *CATEGORIES])
        macd = macd_col.selectbox("MACD Cross Status", ["All", *sorted(frame["MACD Cross Status"].dropna().unique())])
        ma_filters = {
            column: control.selectbox(
                column, ["All", *moving_average_options(period)],
                help=f"Uses the latest {period} valid closes. A breakout or breakdown also needs the preceding average.",
            )
            for period, column, control in zip(MA_PERIODS, MA_STATUS_COLUMNS, (ma50_col, ma200_col))
        }
        rsi_col, spike_col, price_col, volume_col = responsive_columns("range_filters", 4)
        rsi = rsi_col.selectbox("RSI Range", ["All", *RSI_RANGES])
        spike = spike_col.selectbox("Minimum Volume Spike (x)", ["All", "2x+", "3x+", "5x+", "10x+", "20x+", "30x+", "50x+", "100x+"])
        direction = price_col.selectbox("Price Change (%)", ["All Stocks", "Highest Gain", "Highest Loss"])
        volume = volume_col.checkbox("Volume 2x+")

    filtered = frame
    for term in (query, advanced_query):
        if term:
            searchable = filtered["Stock"] + " " + filtered["Company Name"]
            filtered = filtered[searchable.str.casefold().str.contains(term, regex=False)]
    if sector != "All Sectors":
        filtered = filtered[filtered["Sector"].eq(sector)]
    if index != "All Indices":
        filtered = filtered[filtered["Indices"].map(lambda value: index in map(str.strip, value.split(",")))]
    if grade != "All":
        filtered = filtered[filtered["Category"].eq(grade)]
    if macd != "All":
        filtered = filtered[filtered["MACD Cross Status"].eq(macd)]
    for column, status in ma_filters.items():
        if status != "All":
            filtered = filtered[filtered[column].eq(status)]
    if rsi != "All":
        low, high = RSI_RANGES[rsi]
        filtered = filtered[filtered["RSI"].between(low, high, inclusive="both" if rsi == "RSI 30-70" else "neither")]
    if spike != "All" or volume:
        threshold = 2 if spike == "All" else int(spike[:-2])
        filtered = filtered[filtered["Volume Ratio"].ge(threshold)]
    if direction == "All Stocks":
        filtered = filtered.sort_values(["Score", "Stock"], ascending=[False, True])
    else:
        gain = direction == "Highest Gain"
        change = filtered["Daily Change (%)"]
        filtered = filtered[change.gt(0) if gain else change.lt(0)].sort_values("Daily Change (%)", ascending=not gain)

    title, controls = responsive_columns("results_header", [2, 1])
    title.subheader("Scanner Results")
    title.caption(f"{len(filtered)} of {len(frame)} stocks · {REFERENCE_DATE}")
    view = controls.radio("Results View", ["Category View", "Table View"], horizontal=True)

    def open_table_chart():
        click = st.session_state.get("demo_table_chart")
        symbols = filtered["Stock"].tolist()
        if click is not None and 0 <= click.row < len(symbols):
            st.session_state["demo_selected_chart"] = symbols[click.row]

    if view == "Category View":
        st.caption("LD: previous session category")
        render_board(filtered, histories, dark)
    elif not filtered.empty:
        table = filtered[list(TABLE_COLUMNS)].copy().reset_index(drop=True)
        table.insert(1, "Native Chart", ":material/show_chart:")
        st.dataframe(table, width="stretch", hide_index=True, column_config={
            "Native Chart": st.column_config.ButtonColumn("Chart", type="tertiary", key="demo_table_chart",
                                                          on_click=open_table_chart),
            "Current Price": st.column_config.NumberColumn("Price (PKR)", format="%.2f"),
            "Daily Change (%)": st.column_config.NumberColumn("Price Change (%)", format="%+.2f%%"),
            "Volume Ratio": st.column_config.NumberColumn("Volume Spike (x)", format="%.2fx"),
            "Today Volume": st.column_config.NumberColumn(format="localized"),
            **{key: st.column_config.NumberColumn(format="%.2f") for key in ("RSI", "MACD", "ADX")},
        })
    if filtered.empty:
        st.info("No stocks match the selected filters.")

    with st.expander(f"Symbol Coverage ({len(coverage)})"):
        coverage_frame = pd.DataFrame(coverage)
        if query or advanced_query:
            text = (coverage_frame["Stock"] + " " + coverage_frame["Company Name"]).str.casefold()
            for term in (query, advanced_query):
                coverage_frame = coverage_frame[text.loc[coverage_frame.index].str.contains(term, regex=False)]
        st.dataframe(coverage_frame[["Stock", "Company Name", "Selected Date"]], hide_index=True)

    symbols = sorted(histories)
    requested = st.query_params.get("chart")
    if requested is not None:
        del st.query_params["chart"]
    selected = st.session_state.pop("demo_selected_chart", None) or requested

    @st.dialog("Individual Stock Chart", width="large")
    def chart_dialog():
        st.html('<span class="elite-chart-dialog" hidden></span>')
        (scanner,) = st.tabs(["Scanner Chart"])
        with scanner:
            native_terminal(histories, dict(zip(frame["Stock"], frame["Company Name"])), dark)

    if selected in histories:
        st.session_state.demo_terminal_symbol = selected
        chart_dialog()
    with st.expander("Individual Stock Chart"):
        if st.checkbox("Show chart"):
            symbol = st.selectbox("Stock", symbols)
            show_chart(histories, symbol, dark, "inline_chart")


if __name__ == "__main__":
    render(*synthetic_session(),
           "Demonstration Edition — Illustrative synthetic data. Not live market data or investment advice.")
