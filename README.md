# PSX SMART SCANNER — DEMO EDITION

This directory is the deployment bundle. The parent staging checkout contains legacy scanner code and must be kept out of the future Demo repository.

## Run locally

From this directory, in an environment with the pinned packages in `requirements.txt`, run:

```powershell
python -m streamlit run streamlit_app.py --server.address 127.0.0.1 --server.port 8502 --server.headless true
```

Open http://127.0.0.1:8502. Use the header's **Dark mode** toggle. The reference date is December 10, 2026. All 808 instruments, the 279 categorized results, chart histories, indicator values and scores are synthetic.

## Future private deployment

After explicit owner visual approval and separate deployment authorization, copy only `streamlit_app.py`, `synthetic_data.py`, `native_terminal.py`, `dashboard.css`, `chart_terminal.html`, `chart_terminal.js`, `chart_drawings.js`, `chart_vendor/`, `requirements.txt`, `.streamlit/config.toml`, `static/inter-variable.woff2`, `static/inter-license.txt`, and this README into a fresh private repository. Start with clean Git history. Set the Streamlit entry point to `streamlit_app.py`. The app requires no secrets.

Use the approved sharing setting on the separate Demo application. Verify access in a signed-out browser and record the deployed commit. Keep the staging parent, local preview entry point, and owner screenshots outside the deployment repository.
