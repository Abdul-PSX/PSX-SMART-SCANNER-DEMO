from pathlib import Path

import pandas as pd
import streamlit as st

from synthetic_data import PRICE_COLUMNS, REFERENCE_DATE

BASE = Path(__file__).resolve().parent


def chart_indicators(bars):
    prices = pd.DataFrame(bars, columns=PRICE_COLUMNS)
    close = prices["Close"]
    change = close.diff()
    gains = change.clip(lower=0).ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    losses = (-change.clip(upper=0)).ewm(alpha=1 / 14, min_periods=14, adjust=False).mean()
    rsi = 100 - 100 / (1 + gains / losses)
    macd = close.ewm(span=12, adjust=False).mean() - close.ewm(span=26, adjust=False).mean()
    signal = macd.ewm(span=9, adjust=False).mean()
    return {
        name: [(day, float(value) if pd.notna(value) else None)
               for day, value in zip(prices["Date"], values)]
        for name, values in {
            "RSI14": rsi, "MACD": macd, "MACD signal": signal,
            "MACD histogram": macd - signal, "Volume SMA20": prices["Volume"].rolling(20).mean(),
        }.items()
    }


def native_terminal(histories, names, dark):
    if "demo_terminal_component" not in st.session_state:
        sources = ("chart_vendor/lightweight-charts-5.3.0.js", "chart_drawings.js", "chart_terminal.js")
        st.session_state.demo_terminal_component = st.components.v2.component(
            "psx_demo_native_terminal",
            html=(BASE / "chart_terminal.html").read_text(encoding="utf-8"),
            js="\n".join((BASE / name).read_text(encoding="utf-8") for name in sources),
            isolate_styles=False,
        )

    symbol = st.session_state.demo_terminal_symbol
    key = f"demo_terminal_{symbol}"

    def change_symbol():
        event = st.session_state.get(key, {})
        candidate = event.get("symbol")
        if candidate in histories:
            st.session_state.demo_terminal_symbol = candidate

    bars = histories[symbol]
    st.session_state.demo_terminal_component(
        key=key, on_symbol_change=change_symbol,
        data={"bars": bars, "indicators": chart_indicators(bars), "symbol": symbol,
              "symbols": names, "cutoff": REFERENCE_DATE.isoformat(), "dark": dark},
    )
