#!/usr/bin/env python3
"""Extrait la piste audio d'une vidéo et la convertit en MP3.

Outil indépendant de l'appli, pour tes propres vidéos et les contenus libres ou autorisés.
Prérequis : pip install -U yt-dlp, et ffmpeg.
Usage : python tools/audio_mp3.py URL [-o DOSSIER] [-q 192]
"""
import argparse
import shutil
import sys
from pathlib import Path

import yt_dlp


def extraire_mp3(url: str, dossier: Path, qualite: str) -> Path:
    dossier.mkdir(parents=True, exist_ok=True)
    options = {
        "format": "bestaudio/best",
        "outtmpl": str(dossier / "%(title).150B [%(id)s].%(ext)s"),
        "noplaylist": True,          # une seule vidéo, même si l'URL contient une playlist
        "windowsfilenames": True,    # noms de fichiers valides partout
        "postprocessors": [
            {"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": qualite},
            {"key": "FFmpegMetadata"},   # titre, auteur, etc.
        ],
    }
    with yt_dlp.YoutubeDL(options) as ydl:
        info = ydl.extract_info(url, download=True)
        return Path(ydl.prepare_filename(info)).with_suffix(".mp3")


def main() -> int:
    p = argparse.ArgumentParser(description="Extrait l'audio d'une vidéo en MP3.")
    p.add_argument("url", help="adresse de la vidéo")
    p.add_argument("-o", "--dossier", type=Path, default=Path("audio"))
    p.add_argument("-q", "--qualite", default="192", choices=["128", "192", "256", "320"], help="débit en kbit/s")
    args = p.parse_args()

    if not (shutil.which("ffmpeg") and shutil.which("ffprobe")):
        print("ffmpeg et ffprobe sont introuvables : installe ffmpeg.", file=sys.stderr)
        return 1
    try:
        fichier = extraire_mp3(args.url, args.dossier, args.qualite)
    except yt_dlp.utils.DownloadError as e:
        print(f"Échec : {e}", file=sys.stderr)
        return 1
    print(f"MP3 enregistré : {fichier}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
