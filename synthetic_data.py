from datetime import date
from random import Random

import pandas as pd

REFERENCE_DATE = date(2026, 12, 10)
CATEGORIES = {"A+": "#20a57e", "A": "#20a57e", "B+": "#389bdf",
              "B": "#389bdf", "C": "#ebc52b", "D": "#e36b78"}
PRICE_COLUMNS = ["Date", "Open", "High", "Low", "Close", "Volume"]
SECTORS = ("Automobile", "Cement", "Chemicals", "Energy", "Engineering",
           "Financials", "Food", "Pharmaceuticals", "Technology", "Textiles")
INDICES = ("Demo Broad Market", "Demo Liquid", "Demo Select", "Demo All Shares")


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
        histories[symbol] = bars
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
