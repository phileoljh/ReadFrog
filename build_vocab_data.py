# -*- coding: utf-8 -*-
"""
ReadFrog 字典 CSV 批次轉換與部署打包腳本
結構分工：
  - csv/        ：存放原始字典 *.csv 來源檔（不上傳）
  - site/       ：純靜態網站部署資料夾（整包直接上傳至網站空間）
  - site/decks/ ：由本腳本自動產出的解耦字典 *.js 與 manifest.js
"""

import csv
import glob
import json
import os
import shutil
import sys

# 設定 Windows 終端機 UTF-8 輸出編碼
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8")
if hasattr(sys.stderr, "reconfigure"):
    sys.stderr.reconfigure(encoding="utf-8")

CSV_DIR_NAME = "csv"
SITE_DIR_NAME = "site"
DECKS_SUBDIR_NAME = "decks"
MANIFEST_FILENAME = "manifest.js"
WEB_ASSETS = ("index.html", "style.css", "app.js")


def parse_sentence_forms(raw_forms: str) -> list:
    """解析 CSV 中的「句中詞形」JSON 字串，供前端精準加粗高亮目標單字。"""
    if not raw_forms or not raw_forms.strip():
        return []
    try:
        parsed = json.loads(raw_forms)
        if isinstance(parsed, list):
            forms = []
            for entry in parsed:
                if isinstance(entry, dict) and entry.get("text"):
                    forms.append(str(entry["text"]))
                elif isinstance(entry, str) and entry.strip():
                    forms.append(entry.strip())
            return forms
    except json.JSONDecodeError:
        pass
    return []


def parse_memory_tips(raw_tips: str) -> list:
    """將多行的「記憶技巧」欄位拆解為結構化陣列：[{ "label": "...", "content": "..." }]"""
    if not raw_tips or not raw_tips.strip():
        return []
    tips = []
    for line in raw_tips.splitlines():
        cleaned = line.strip()
        if not cleaned:
            continue
        if "：" in cleaned:
            label, content = cleaned.split("：", 1)
            tips.append({"label": label.strip(), "content": content.strip()})
        elif ":" in cleaned:
            label, content = cleaned.split(":", 1)
            tips.append({"label": label.strip(), "content": content.strip()})
        else:
            tips.append({"label": "補充", "content": cleaned})
    return tips


def normalize_phonetic(raw_phonetic: str) -> str:
    """統一音標顯示格式，移除頭尾多餘斜線與空白。"""
    if not raw_phonetic:
        return ""
    text = raw_phonetic.strip()
    if text.startswith("/") and text.endswith("/") and len(text) > 2:
        text = text[1:-1].strip()
    return text


def parse_csv_to_records(csv_path: str) -> list:
    """讀取單一 CSV 字典檔並回傳標準化詞條陣列。"""
    records = []
    with open(csv_path, "r", encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        for idx, row in enumerate(reader, start=1):
            word = (row.get("詞條") or "").strip()
            if not word:
                continue

            raw_forms = row.get("句中詞形") or ""
            raw_tips = row.get("記憶技巧") or ""

            records.append({
                "id": idx,
                "word": word,
                "phonetic": normalize_phonetic(row.get("音標") or ""),
                "pos": (row.get("詞性") or "").strip(),
                "definition": (row.get("定義") or "").strip(),
                "sentence": (row.get("句子") or "").strip(),
                "forms": parse_sentence_forms(raw_forms),
                "sentenceTrans": (row.get("句子翻譯") or "").strip(),
                "tips": parse_memory_tips(raw_tips),
                "tipsRaw": raw_tips.strip(),
                "level": (row.get("難度") or "").strip().upper(),
            })
    return records


def build_deck_js(csv_path: str, site_decks_dir: str) -> dict:
    """將單一 CSV 轉換並輸出至 site/decks/<字典名稱>.js，回傳 manifest 摘要資訊。"""
    os.makedirs(site_decks_dir, exist_ok=True)
    base_name = os.path.splitext(os.path.basename(csv_path))[0]
    js_filename = f"{base_name}.js"
    js_path = os.path.join(site_decks_dir, js_filename)

    records = parse_csv_to_records(csv_path)
    meta = {
        "id": base_name,
        "name": base_name,
        "sourceFile": os.path.basename(csv_path),
        "totalCount": len(records),
    }

    js_content = (
        "// 此檔案由 build_vocab_data.py 自動從字典 CSV 產生，請勿手動編輯。\n"
        f"window.registerVocabDeck(\n"
        f"  {json.dumps(base_name, ensure_ascii=False)},\n"
        f"  {json.dumps(meta, ensure_ascii=False, indent=2)},\n"
        f"  {json.dumps(records, ensure_ascii=False, indent=2)}\n"
        f");\n"
    )

    with open(js_path, "w", encoding="utf-8") as out:
        out.write(js_content)

    print(f"已轉換：{os.path.basename(csv_path)} -> {SITE_DIR_NAME}/{DECKS_SUBDIR_NAME}/{js_filename}（共 {len(records)} 筆）")
    return {
        "id": base_name,
        "name": base_name,
        "file": f"{DECKS_SUBDIR_NAME}/{js_filename}",
        "sourceFile": os.path.basename(csv_path),
        "totalCount": len(records),
    }


def write_manifest(site_decks_dir: str, deck_entries: list) -> None:
    """寫入 site/decks/manifest.js 總目錄清單。"""
    manifest_path = os.path.join(site_decks_dir, MANIFEST_FILENAME)
    js_content = (
        "// 此檔案由 build_vocab_data.py 自動產生，記錄 decks/ 目錄下所有可用的字典。\n"
        f"window.vocabManifest = {json.dumps(deck_entries, ensure_ascii=False, indent=2)};\n"
    )
    with open(manifest_path, "w", encoding="utf-8") as out:
        out.write(js_content)
    print(f"已更新總清單：{SITE_DIR_NAME}/{DECKS_SUBDIR_NAME}/{MANIFEST_FILENAME}（共 {len(deck_entries)} 本字典）")


def get_unique_path(dest_path: str) -> str:
    """若目標路徑已存在同名檔案，自動加上 _2、_3... 序號避免誤覆蓋原檔。"""
    if not os.path.exists(dest_path):
        return dest_path
    folder = os.path.dirname(dest_path)
    stem, ext = os.path.splitext(os.path.basename(dest_path))
    counter = 2
    while True:
        candidate = os.path.join(folder, f"{stem}_{counter}{ext}")
        if not os.path.exists(candidate):
            return candidate
        counter += 1


def organize_workspace(base_dir: str, csv_dir: str, site_dir: str) -> None:
    """
    自動整理目錄結構：
    1. 將根目錄或舊 decks/ 內的 *.csv 統一歸檔移入 csv/（同名時自動加序號，絕不覆蓋原檔）
    2. 將根目錄的 index.html / style.css / app.js 移入 site/
    3. 清理根目錄舊版 decks/ 與 vocab_data.js
    """
    os.makedirs(csv_dir, exist_ok=True)
    os.makedirs(site_dir, exist_ok=True)

    # 1. 歸檔根目錄與舊 decks/ 內的 CSV（防止同名誤蓋）
    legacy_decks_dir = os.path.join(base_dir, DECKS_SUBDIR_NAME)
    for folder in (base_dir, legacy_decks_dir):
        if not os.path.isdir(folder):
            continue
        for csv_file in sorted(glob.glob(os.path.join(folder, "*.csv"))):
            intended_dest = os.path.join(csv_dir, os.path.basename(csv_file))
            if os.path.abspath(csv_file) != os.path.abspath(intended_dest):
                safe_dest = get_unique_path(intended_dest)
                shutil.move(csv_file, safe_dest)
                if safe_dest != intended_dest:
                    print(f"偵測到同名檔案，已自動更名歸檔 -> {CSV_DIR_NAME}/{os.path.basename(safe_dest)}")
                else:
                    print(f"已歸檔 CSV -> {CSV_DIR_NAME}/{os.path.basename(safe_dest)}")

    # 2. 將前端靜態檔案移入 site/
    for asset in WEB_ASSETS:
        src = os.path.join(base_dir, asset)
        dest = os.path.join(site_dir, asset)
        if os.path.exists(src):
            shutil.move(src, dest)
            print(f"已移入部署目錄 -> {SITE_DIR_NAME}/{asset}")

    # 3. 清理根目錄舊版 vocab_data.js 與舊 decks/
    legacy_js = os.path.join(base_dir, "vocab_data.js")
    if os.path.exists(legacy_js):
        os.remove(legacy_js)
        print("已清除根目錄舊版 vocab_data.js")

    if os.path.isdir(legacy_decks_dir):
        shutil.rmtree(legacy_decks_dir)
        print("已清除根目錄舊版 decks/ 資料夾")


def build_all(base_dir: str, target_csvs=None) -> None:
    """執行完整整理與批次建置。"""
    csv_dir = os.path.join(base_dir, CSV_DIR_NAME)
    site_dir = os.path.join(base_dir, SITE_DIR_NAME)
    site_decks_dir = os.path.join(site_dir, DECKS_SUBDIR_NAME)

    if not target_csvs:
        organize_workspace(base_dir, csv_dir, site_dir)

    if target_csvs:
        csv_files = [os.path.abspath(p) for p in target_csvs if os.path.exists(p)]
    else:
        csv_files = sorted(glob.glob(os.path.join(csv_dir, "*.csv")))

    if not csv_files:
        print(f"找不到任何 .csv 字典檔案（請將 CSV 放入 {CSV_DIR_NAME}/ 目錄）。")
        return

    entries = []
    for csv_path in csv_files:
        entries.append(build_deck_js(csv_path, site_decks_dir))

    write_manifest(site_decks_dir, entries)
    print(f"\n完成！請直接將 {SITE_DIR_NAME}/ 資料夾整包上傳部署，或雙擊 {SITE_DIR_NAME}/index.html 離線複習。")


if __name__ == "__main__":
    script_dir = os.path.dirname(os.path.abspath(__file__))
    if len(sys.argv) > 1:
        build_all(script_dir, sys.argv[1:])
    else:
        build_all(script_dir)
