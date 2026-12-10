import argparse
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import time
from pathlib import Path
from urllib.parse import quote

import boto3
import requests
from botocore.exceptions import ClientError

R2_ACCOUNT_ID = os.environ["R2_ACCOUNT_ID"]
R2_ACCESS_KEY = os.environ["R2_ACCESS_KEY_ID"]
R2_SECRET_KEY = os.environ["R2_SECRET_ACCESS_KEY"]
R2_BUCKET = os.environ["R2_BUCKET_NAME"]
R2_PUBLIC = os.environ["R2_PUBLIC_BASE_URL"].rstrip("/")

WAVE_1 = [
    {"slug": "bahar-e-shariat-en", "ia_id": "bahar-e-shariat-english", "lang": "en", "title": "Bahar-e-Shariat (English)"},
    {"slug": "qanoon-e-shariat-en", "ia_id": "Misbahi_Library_Book_No_389__", "lang": "en", "title": "Qanoon-e-Shariat (English)"},
    {"slug": "bahar-e-shariat-ur", "ia_id": "BaharEShariatAll", "lang": "ur", "title": "Bahar-e-Shariat (Urdu 3 Vols)"},
    {"slug": "qanoon-e-shariat-ur", "ia_id": "qanoon-e-shariat", "lang": "ur", "title": "Qanoon-e-Shariat (Urdu)"},
    {"slug": "fatawa-amjadiyya-ur", "ia_id": "fatawa-amjadia-complete", "lang": "ur", "title": "Fatawa Amjadiyya (4 Vols)"},
    {"slug": "fatawa-sharh-e-bukhari-ur", "ia_id": "FatawaSharheBukhari_Complete", "lang": "ur", "title": "Fatawa Sharh-e-Bukhari (3 Vols)"},
    {"slug": "fatawa-faiz-ur-rasool-ur", "ia_id": "FatawaFaizUlRasool", "lang": "ur", "title": "Fatawa Faiz-ur-Rasool (3 Vols)"},
    {"slug": "fatawa-faqeeh-e-millat-ur", "ia_id": "FatawaFaqihEMillat_Complete", "lang": "ur", "title": "Fatawa Faqeeh-e-Millat (2 Vols)"},
    {"slug": "waqar-ul-fatawa-ur", "ia_id": "2_20221002_20221002", "lang": "ur", "title": "Waqar-ul-Fatawa (3 Vols)"},
    {"slug": "fatawa-mustafawiyya-ur", "ia_id": "fatawa_mustafawiyyah", "lang": "ur", "title": "Fatawa Mustafawiyya"},
    {"slug": "ahkam-e-shariat-ur", "ia_id": "ahkam-e-shariat_202301", "lang": "ur", "title": "Ahkam-e-Shariat"},
    {"slug": "zia-us-salat-ur", "ia_id": "ZiaUsSalaatNamazKeAhkamOMasail", "lang": "ur", "title": "Zia-us-Salat"},
]

WAVE_2 = [
    {"slug": "fatawa-razawiyya-ur", "ia_id": "FatawaRazawiyya", "lang": "ur", "title": "Fatawa Razawiyya (30 Vols)"},
    {"slug": "fatawa-alamgiri-ur", "ia_id": "fatawa-alamgiri-vol-1-10", "lang": "ur", "title": "Fatawa Alamgiri (Urdu 10 Vols)"},
    {"slug": "mukhtasar-fatawa-ahlesunnat-ur", "ia_id": "mukhtasar-fatawa-ahlesunnat-vol-01", "lang": "ur", "title": "Mukhtasar Fatawa Ahle Sunnat"},
]

TMP_DIR = Path("/tmp/masail_sync")
HEADERS = {"User-Agent": "LawaihTadabburPipeline/1.0"}

s3 = boto3.client(
    "s3",
    endpoint_url=f"https://{R2_ACCOUNT_ID}.r2.cloudflarestorage.com",
    aws_access_key_id=R2_ACCESS_KEY,
    aws_secret_access_key=R2_SECRET_KEY,
    region_name="auto",
)

def r2_exists(key: str) -> bool:
    try:
        s3.head_object(Bucket=R2_BUCKET, Key=key)
        return True
    except ClientError:
        return False

def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def download_file(ia_id: str, remote_name: str, dest: Path, retries: int = 3) -> bool:
    url = f"https://archive.org/download/{ia_id}/{quote(remote_name)}"
    for attempt in range(1, retries + 1):
        try:
            with requests.get(url, headers=HEADERS, stream=True, timeout=240) as r:
                r.raise_for_status()
                with dest.open("wb") as f:
                    for chunk in r.iter_content(chunk_size=1024 * 512):
                        if chunk:
                            f.write(chunk)
            return True
        except Exception as e:
            print(f"  [retry {attempt}/{retries}] {remote_name}: {e}")
            time.sleep(attempt * 3)
    return False

def optimize_and_linearize(raw_pdf: Path, out_pdf: Path) -> tuple[Path, bool]:
    work_pdf = raw_pdf
    raw_mb = raw_pdf.stat().st_size / (1024 * 1024)

    if raw_mb > 25:
        comp_pdf = raw_pdf.with_name("compressed.pdf")
        res = subprocess.run([
            "gs", "-sDEVICE=pdfwrite", "-dCompatibilityLevel=1.5",
            "-dPDFSETTINGS=/ebook", "-dColorImageResolution=150",
            "-dGrayImageResolution=150", "-dMonoImageResolution=300",
            "-dNOPAUSE", "-dQUIET", "-dBATCH",
            f"-sOutputFile={comp_pdf}", str(raw_pdf),
        ], capture_output=True)
        if res.returncode == 0 and comp_pdf.exists() and comp_pdf.stat().st_size < raw_pdf.stat().st_size:
            work_pdf = comp_pdf
            print(f"  Compressed: {raw_mb:.1f} MB -> {comp_pdf.stat().st_size / (1024*1024):.1f} MB")

    qpdf_res = subprocess.run(["qpdf", "--linearize", str(work_pdf), str(out_pdf)], capture_output=True)
    if qpdf_res.returncode == 0 and out_pdf.exists():
        return out_pdf, True
    print("  [warn] qpdf linearize skipped; uploading standard PDF")
    return work_pdf, False

def get_pdf_pages(pdf_path: Path) -> int:
    res = subprocess.run(["qpdf", "--show-npages", str(pdf_path)], capture_output=True, text=True)
    return int(res.stdout.strip()) if res.returncode == 0 and res.stdout.strip().isdigit() else 0

def load_manifest() -> dict:
    try:
        obj = s3.get_object(Bucket=R2_BUCKET, Key="tadabbur/books/r2_books_manifest.json")
        return json.loads(obj["Body"].read().decode("utf-8"))
    except Exception:
        return {"updated_at": 0, "books": {}}

def save_manifest(manifest: dict):
    manifest["updated_at"] = int(time.time())
    s3.put_object(
        Bucket=R2_BUCKET,
        Key="tadabbur/books/r2_books_manifest.json",
        Body=json.dumps(manifest, ensure_ascii=False, indent=2).encode("utf-8"),
        ContentType="application/json",
    )

def sync_book(book: dict, manifest: dict):
    slug, ia_id = book["slug"], book["ia_id"]
    print(f"\n=== Syncing {slug} ({ia_id}) ===")
    meta = requests.get(f"https://archive.org/metadata/{ia_id}", headers=HEADERS, timeout=60).json()
    files = meta.get("files", [])
    file_names = {f["name"] for f in files}

    pdfs = sorted([
        f["name"] for f in files
        if f["name"].lower().endswith(".pdf") and f.get("source") == "original"
    ])
    if not pdfs:
        pdfs = sorted([f["name"] for f in files if f["name"].lower().endswith(".pdf")])

    existing_by_vol = {v["volume"]: v for v in manifest["books"].get(slug, {}).get("volumes", [])}

    for idx, pdf_name in enumerate(pdfs, start=1):
        stem = pdf_name[:-4]
        pdf_r2_key = f"tadabbur/books/{slug}/vol_{idx:02d}.pdf"

        if r2_exists(pdf_r2_key) and idx in existing_by_vol:
            print(f"  [skip] vol_{idx:02d} already on R2")
            continue

        shutil.rmtree(TMP_DIR, ignore_errors=True)
        TMP_DIR.mkdir(parents=True, exist_ok=True)

        print(f"  [vol {idx}/{len(pdfs)}] Downloading {pdf_name} ...")
        raw_pdf = TMP_DIR / "raw.pdf"
        if not download_file(ia_id, pdf_name, raw_pdf):
            print(f"  [fail] Skipping {pdf_name}")
            continue

        final_pdf, linearized = optimize_and_linearize(raw_pdf, TMP_DIR / "final.pdf")
        digest = sha256_file(final_pdf)
        size_bytes = final_pdf.stat().st_size
        page_count = get_pdf_pages(final_pdf)

        print(f"  Uploading -> {pdf_r2_key} ({size_bytes / (1024*1024):.1f} MB, {page_count} pages)")
        s3.upload_file(
            str(final_pdf), R2_BUCKET, pdf_r2_key,
            ExtraArgs={"ContentType": "application/pdf", "CacheControl": "public, max-age=31536000, immutable"},
        )

        meta_keys = {}
        for tag, suffix, ctype in [
            ("page_numbers", "_page_numbers.json", "application/json"),
            ("djvu_txt", "_djvu.txt", "text/plain; charset=utf-8"),
            ("hocr_html", "_hocr.html", "text/html; charset=utf-8"),
            ("chocr_gz", "_chocr.html.gz", "application/gzip"),
        ]:
            cand = f"{stem}{suffix}"
            if cand in file_names:
                local_meta = TMP_DIR / f"meta_{tag}"
                if download_file(ia_id, cand, local_meta):
                    r2_meta_key = f"tadabbur/books_meta/{slug}/vol_{idx:02d}_{tag}"
                    if tag == "hocr_html":
                        gz_path = TMP_DIR / "hocr.html.gz"
                        with local_meta.open("rb") as src, gzip.open(gz_path, "wb") as dst:
                            shutil.copyfileobj(src, dst)
                        r2_meta_key += ".gz"
                        s3.upload_file(str(gz_path), R2_BUCKET, r2_meta_key, ExtraArgs={"ContentType": "application/gzip"})
                    else:
                        s3.upload_file(str(local_meta), R2_BUCKET, r2_meta_key, ExtraArgs={"ContentType": ctype})
                    meta_keys[tag] = r2_meta_key

        existing_by_vol[idx] = {
            "volume": idx,
            "original_filename": pdf_name,
            "r2_key": pdf_r2_key,
            "r2_pdf_url": f"{R2_PUBLIC}/{pdf_r2_key}",
            "sha256": digest,
            "bytes": size_bytes,
            "total_pdf_pages": page_count,
            "linearized": linearized,
            "meta_keys": meta_keys,
        }

        manifest["books"][slug] = {
            "slug": slug,
            "title": book["title"],
            "lang": book["lang"],
            "archive_identifier": ia_id,
            "volumes": [existing_by_vol[k] for k in sorted(existing_by_vol)],
        }
        save_manifest(manifest)
        shutil.rmtree(TMP_DIR, ignore_errors=True)
        time.sleep(1)

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--wave", choices=["wave1", "wave2", "all"], default="wave1")
    args = parser.parse_args()

    books = WAVE_1 if args.wave == "wave1" else (WAVE_2 if args.wave == "wave2" else WAVE_1 + WAVE_2)
    manifest = load_manifest()
    for b in books:
        try:
            sync_book(b, manifest)
        except Exception as exc:
            print(f"[ERROR] {b['slug']}: {exc}")
    print("\nALL DONE! Manifest live at tadabbur/books/r2_books_manifest.json")