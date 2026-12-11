from datetime import date
from math import fsum, isfinite
from random import Random

import pandas as pd

REFERENCE_DATE = date(2026, 12, 10)
CATEGORIES = {"A+": "#20a57e", "A": "#20a57e", "B+": "#389bdf",
              "B": "#389bdf", "C": "#ebc52b", "D": "#e36b78"}
PRICE_COLUMNS = ["Date", "Open", "High", "Low", "Close", "Volume"]
SECTORS = ("Automobile", "Cement", "Chemicals", "Energy", "Engineering",
           "Financials", "Food", "Pharmaceuticals", "Technology", "Textiles")
INDICES = ("Demo Broad Market", "Demo Liquid", "Demo Select", "Demo All Shares")

MA_PERIODS = (50, 200)


def moving_average_options(period):
    label = f"MA{period}"
    return [f"Above {label}", f"Below {label}", f"{label} Breakout", f"{label} Breakdown"]


def moving_average_status(bars, period):
    closes = [bar[4] for bar in bars[-(period + 1):]]
    recent = closes[-period:]
    if len(recent) < period or not all(
        close is not None and isfinite(close) and close > 0 for close in recent
    ):
        return "Unavailable"

    above, below, breakout, breakdown = moving_average_options(period)
    change = recent[-1] - fsum(recent) / period
    if len(closes) > period and closes[0] is not None and isfinite(closes[0]) and closes[0] > 0:
        previous = closes[-2] - fsum(closes[:-1]) / period
        if change > 0 and previous <= 0:
            return breakout
        if change < 0 and previous >= 0:
            return breakdown
    if change > 0:
        return above
    if change < 0:
        return below
    return f"At MA{period}"


def earlier_bars(first_open, first_day, seed):
    """Extend the series backwards without changing the established Demo candles."""
    rng = Random(10_000 + seed)
    days = pd.bdate_range(end=first_day, periods=101).date[:-1]
    close = first_open
    history = []
    for day in reversed(days):
        opening = close * rng.uniform(.97, 1.03)
        high = max(opening, close) * rng.uniform(1, 1.03)
        low = min(opening, close) * rng.uniform(.97, 1)
        history.append((day.isoformat(), opening, high, low, close, rng.randrange(4000, 3500000)))
        close = opening
    return history[::-1]


def synthetic_session():
    rows, histories, coverage = [], {}, []
    category_names = tuple(CATEGORIES)
    days = pd.bdate_range(end=REFERENCE_DATE, periods=125).date
    for i in range(1, 809):
        symbol = f"DEMO{i:03}"
        company = f"Illustrative Company {i:03}"
        available = (i * 137) % 808 < 279
        coverage.append({"Stock": symbol, "Company Name": company, "Sector": SECTORS[i % len(SECTORS)],
                         "Selected Date": "Available" if available else "Unavailable"})
        if not available:
            continue
        rng = Random(i)
        price = rng.uniform(15, 420)
        bars = []
        for day in days:
            opening = price * rng.uniform(.986, 1.014)
            price = opening * rng.uniform(.97, 1.03)
            bars.append((day.isoformat(), opening, max(opening, price) * rng.uniform(1, 1.03),
                         min(opening, price) * rng.uniform(.97, 1), price, rng.randrange(4000, 3500000)))
        if i % 12 == 0:
            histories[symbol] = bars[-42:]
        elif i % 12 == 1:
            histories[symbol] = bars
        else:
            histories[symbol] = earlier_bars(bars[0][1], days[0], i) + bars
        category = category_names[(i * 7) % 6]
        rows.append({
            "Stock": symbol, "Company Name": company, "Sector": SECTORS[i % len(SECTORS)],
            "Indices": f"{INDICES[i % 3]}, {INDICES[-1]}", "Category": category,
            "LD": category_names[(i + i // 7) % 6],
            "Current Price": price, "Daily Change (%)": (price / bars[-2][4] - 1) * 100,
            "RSI": rng.uniform(20, 84), "MACD": rng.uniform(-3, 3),
            "MACD Cross Status": ("Bullish", "Bearish", "No Cross")[i % 3],
            "ADX": rng.uniform(10, 60), "Today Volume": bars[-1][5],
            "Volume Ratio": min(40, rng.lognormvariate(0, .83)),
            "Score": rng.randint(30, 99),
        })
    return rows, histories, coverage
